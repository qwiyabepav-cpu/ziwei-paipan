import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import type { PairingUrlItem } from '@/lib/sync/types';
import { getMeta, setMeta } from './db';

export type RequestLike = Request | { headers: Headers; ip?: string; url?: string };

export type AuthVerifyResult =
  | { ok: true; source: 'loopback' | 'token' }
  | { ok: false; status: 401; error: string };

const LOOPBACK_HOST_PATTERNS = [
  /^localhost(?::\d{1,5})?$/,
  /^127\.0\.0\.1(?::\d{1,5})?$/,
  /^\[::1\](?::\d{1,5})?$/,
  /^::1$/,
];

function isLoopbackIp(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]' ||
    normalized === '::ffff:127.0.0.1' ||
    /^127\.0\.0\.1:\d{1,5}$/.test(normalized) ||
    /^\[::1\]:\d{1,5}$/.test(normalized)
  );
}

function isLoopbackHostHeader(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return false;
  return LOOPBACK_HOST_PATTERNS.some(pattern => pattern.test(normalized));
}

function parseForwardedHeaderInvalid(forwarded: string): boolean {
  // 检查 RFC 7239 Forwarded: for=...;host=...
  const entries = forwarded.split(',');
  for (const entry of entries) {
    const parts = entry.split(';');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim().toLowerCase();
      const val = part.slice(idx + 1).trim().replace(/^"|"$/g, '');
      if (key === 'for' && !isLoopbackIp(val)) {
        return true;
      }
      if (key === 'host' && !isLoopbackHostHeader(val)) {
        return true;
      }
    }
  }
  return false;
}

function timingSafeTokenMatch(incoming: string, expected: string): boolean {
  if (!incoming || !expected) return false;
  const a = crypto.createHash('sha256').update(incoming).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/** 获取或自动生成服务端配对令牌（优先使用非空环境变量 ZIWEI_SYNC_TOKEN） */
export function getOrCreateSyncToken(): string {
  const envToken = process.env.ZIWEI_SYNC_TOKEN?.trim();
  if (envToken) {
    return envToken;
  }

  const existing = getMeta('sync_token')?.trim();
  if (existing) {
    return existing;
  }

  const generated = crypto.randomBytes(32).toString('hex');
  setMeta('sync_token', generated);
  return generated;
}

/** 轮换并持久化新的 32 字节随机十六进制配对令牌 */
export function rotateSyncToken(): string {
  const nextToken = crypto.randomBytes(32).toString('hex');
  setMeta('sync_token', nextToken);
  return nextToken;
}

/** 严格判断请求是否来自本机回环（防 X-Forwarded-For / 非本机 Host 绕过） */
export function isLoopbackRequest(req: RequestLike): boolean {
  const reqIp = 'ip' in req && typeof req.ip === 'string' ? req.ip.trim() : '';
  if (reqIp && !isLoopbackIp(reqIp)) {
    return false;
  }

  const xff = req.headers.get('x-forwarded-for');
  if (xff !== null && xff.trim() !== '') {
    const ips = xff.split(',').map(item => item.trim()).filter(Boolean);
    if (ips.length === 0 || ips.some(ip => !isLoopbackIp(ip))) {
      return false;
    }
  }

  const xRealIp = req.headers.get('x-real-ip');
  if (xRealIp !== null && xRealIp.trim() !== '' && !isLoopbackIp(xRealIp)) {
    return false;
  }

  const xForwardedHost = req.headers.get('x-forwarded-host');
  if (xForwardedHost !== null && xForwardedHost.trim() !== '') {
    const hosts = xForwardedHost.split(',').map(item => item.trim()).filter(Boolean);
    if (hosts.length === 0 || hosts.some(h => !isLoopbackHostHeader(h))) {
      return false;
    }
  }

  const forwarded = req.headers.get('forwarded');
  if (forwarded !== null && forwarded.trim() !== '' && parseForwardedHeaderInvalid(forwarded)) {
    return false;
  }

  const hostHeader = req.headers.get('host')?.trim();
  if (hostHeader) {
    return isLoopbackHostHeader(hostHeader);
  }

  if ('url' in req && typeof req.url === 'string' && req.url.trim()) {
    try {
      const parsed = new URL(req.url);
      return isLoopbackHostHeader(parsed.hostname);
    } catch {
      return false;
    }
  }

  return Boolean(reqIp && isLoopbackIp(reqIp));
}

/** 验证 API 请求身份：支持 Bearer 令牌、可选 URL 查询令牌与本机回环直通 */
export function verifyRequestAuth(
  req: RequestLike,
  opts?: { allowQueryToken?: boolean },
): AuthVerifyResult {
  const expectedToken = getOrCreateSyncToken();

  const authHeader = req.headers.get('authorization');
  if (authHeader !== null && authHeader.trim() !== '') {
    const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
    if (match && timingSafeTokenMatch(match[1], expectedToken)) {
      return { ok: true, source: 'token' };
    }
    return { ok: false, status: 401, error: '无效的同步令牌' };
  }

  if (opts?.allowQueryToken && 'url' in req && typeof req.url === 'string' && req.url) {
    try {
      const parsed = new URL(req.url, 'http://127.0.0.1');
      const queryToken = parsed.searchParams.get('token');
      if (queryToken !== null && queryToken !== '') {
        if (timingSafeTokenMatch(queryToken, expectedToken)) {
          return { ok: true, source: 'token' };
        }
        return { ok: false, status: 401, error: '无效的同步令牌' };
      }
    } catch {
      // 忽略无效 URL 查询解析
    }
  }

  if (isLoopbackRequest(req)) {
    return { ok: true, source: 'loopback' };
  }

  return { ok: false, status: 401, error: '未授权访问，请先完成设备配对' };
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map(part => {
    if (!/^\d{1,3}$/.test(part)) return -1;
    return Number(part);
  });
  if (nums.some(n => n < 0 || n > 255)) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isTailscaleIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
}

function isPrivateLanIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  if (octets[0] === 192 && octets[1] === 168) return true;
  if (octets[0] === 10) return true;
  if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
  return false;
}

function lanPriority(ip: string): number {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('172.')) return 1;
  return 2;
}

function readTailscaleSelfInfo(): { dnsName: string | null; ips: string[] } {
  try {
    const raw = execFileSync('tailscale', ['status', '--json'], {
      timeout: 1000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const parsed = JSON.parse(raw) as {
      Self?: { DNSName?: unknown; TailscaleIPs?: unknown };
    };
    const rawDns = typeof parsed.Self?.DNSName === 'string' ? parsed.Self.DNSName.trim() : '';
    const dnsName = rawDns.replace(/\.+$/, '') || null;
    const ips = Array.isArray(parsed.Self?.TailscaleIPs)
      ? parsed.Self.TailscaleIPs.filter((ip): ip is string => typeof ip === 'string' && isTailscaleIpv4(ip))
      : [];
    return { dnsName, ips };
  } catch {
    return { dnsName: null, ips: [] };
  }
}

/** 探测本机所有可用于跨设备同步的连接地址（Tailscale / 局域网 / 回环） */
export function getServerUrls(): PairingUrlItem[] {
  const rawPort = process.env.PORT?.trim();
  const port = rawPort && /^\d+$/.test(rawPort) ? rawPort : '3002';

  const tailscaleIps: Array<{ ip: string; iface: string }> = [];
  const lanIps: Array<{ ip: string; iface: string }> = [];

  const interfaces = os.networkInterfaces();
  for (const [iface, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.internal || info.family !== 'IPv4') continue;
      if (isTailscaleIpv4(info.address)) {
        tailscaleIps.push({ ip: info.address, iface });
      } else if (isPrivateLanIpv4(info.address)) {
        lanIps.push({ ip: info.address, iface });
      }
    }
  }

  lanIps.sort((a, b) => lanPriority(a.ip) - lanPriority(b.ip));

  const tsSelf = readTailscaleSelfInfo();
  for (const ip of tsSelf.ips) {
    if (!tailscaleIps.some(item => item.ip === ip)) {
      tailscaleIps.push({ ip, iface: 'tailscale' });
    }
  }

  const seen = new Set<string>();
  const result: PairingUrlItem[] = [];
  const pushUnique = (item: PairingUrlItem) => {
    if (seen.has(item.url)) return;
    seen.add(item.url);
    result.push(item);
  };

  for (const item of tailscaleIps) {
    pushUnique({
      label: 'Tailscale 内网',
      url: `http://${item.ip}:${port}`,
      kind: 'tailscale',
    });
  }

  if (tsSelf.dnsName) {
    pushUnique({
      label: 'Tailscale MagicDNS',
      url: `http://${tsSelf.dnsName}:${port}`,
      kind: 'tailscale',
    });
  }

  for (const item of lanIps) {
    pushUnique({
      label: `局域网 (${item.iface})`,
      url: `http://${item.ip}:${port}`,
      kind: 'lan',
    });
  }

  pushUnique({
    label: '本机回环',
    url: `http://127.0.0.1:${port}`,
    kind: 'local',
  });

  return result;
}
