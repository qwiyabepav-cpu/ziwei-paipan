import type { PairingUrlItem } from '@/lib/sync/types';

export const SYNC_CONFIG_STORAGE_KEY = 'ziwei_sync_config_v1';

export interface ClientSyncConfig {
  urls: string[];
  token: string;
  activeUrl?: string;
}

export interface PlatformInfo {
  platform: 'windows' | 'android' | 'linux' | 'macos' | 'web';
  cacheDir: string | null;
}

export interface CachedFileInfo {
  docId: string;
  fileName: string;
  localPath: string;
  sizeBytes: number;
  updatedAt?: number;
}

/** 是否运行在原生桌面/移动壳内（当前架构仅保留 Web / MCP / CLI，固定返回 false）。 */
export function isTauriRuntime(): boolean {
  return false;
}

/** 检测当前浏览器是否直接访问本机回环服务。 */
export function isLocalLoopbackOrigin(): boolean {
  if (typeof window === 'undefined' || isTauriRuntime()) return false;
  const host = window.location.hostname.toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1';
}

/** 规范化服务端地址，仅允许 http/https。 */
export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z]+:\/\//i.test(trimmed)
      ? null
      : `http://${trimmed}`;
  if (!withScheme) return null;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function dedupeNormalizedUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of urls) {
    const norm = normalizeServerUrl(item);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

/** 从 localStorage 读取客户端连接配置。 */
export function getClientSyncConfig(): ClientSyncConfig {
  if (typeof window === 'undefined') {
    return { urls: [], token: '' };
  }
  try {
    const raw = window.localStorage.getItem(SYNC_CONFIG_STORAGE_KEY);
    if (!raw) return { urls: [], token: '' };
    const parsed = JSON.parse(raw) as Partial<ClientSyncConfig>;
    const urls = Array.isArray(parsed.urls) ? dedupeNormalizedUrls(parsed.urls.map(String)) : [];
    const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
    const activeNorm = typeof parsed.activeUrl === 'string' ? normalizeServerUrl(parsed.activeUrl) : null;
    const activeUrl = activeNorm && (!urls.length || urls.includes(activeNorm)) ? activeNorm : urls[0];
    return { urls, token, ...(activeUrl ? { activeUrl } : {}) };
  } catch {
    return { urls: [], token: '' };
  }
}

/** 保存客户端连接配置到 localStorage。 */
export function saveClientSyncConfig(next: ClientSyncConfig): ClientSyncConfig {
  const urls = dedupeNormalizedUrls(next.urls);
  const token = (next.token ?? '').trim();
  const activeNorm = next.activeUrl ? normalizeServerUrl(next.activeUrl) : null;
  const activeUrl = activeNorm && (!urls.length || urls.includes(activeNorm)) ? activeNorm : urls[0];
  const cleaned: ClientSyncConfig = {
    urls,
    token,
    ...(activeUrl ? { activeUrl } : {}),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // ignore quota/restricted storage errors
    }
  }
  return cleaned;
}

function decodeBase64Utf8(b64: string): string {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

/** 解析 `ziwei-pair:<base64>`、JSON 配对串或单条服务器 URL。 */
export function parsePairingPayload(
  rawInput: string,
  fallbackToken?: string,
): { urls: string[]; token: string } | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  let jsonCandidate: string | null = null;
  if (raw.startsWith('ziwei-pair:')) {
    const encoded = raw.slice('ziwei-pair:'.length).trim();
    if (!encoded) return null;
    try {
      jsonCandidate = decodeBase64Utf8(encoded);
    } catch {
      return null;
    }
  } else if (raw.startsWith('{')) {
    jsonCandidate = raw;
  }

  if (jsonCandidate) {
    try {
      const parsed = JSON.parse(jsonCandidate) as {
        urls?: Array<string | PairingUrlItem>;
        token?: unknown;
      };
      const rawUrls = Array.isArray(parsed.urls)
        ? parsed.urls.map(u => (typeof u === 'string' ? u : u?.url ?? ''))
        : [];
      const urls = dedupeNormalizedUrls(rawUrls);
      const token =
        typeof parsed.token === 'string' && parsed.token.trim()
          ? parsed.token.trim()
          : (fallbackToken ?? '').trim();
      if (!urls.length && !token) return null;
      return { urls, token };
    } catch {
      return null;
    }
  }

  const singleUrl = normalizeServerUrl(raw);
  if (singleUrl) {
    return {
      urls: [singleUrl],
      token: (fallbackToken ?? '').trim(),
    };
  }
  return null;
}

/** 解析当前请求使用的基础 URL（Web 模式默认同源相对路径 `''`）。 */
export function resolveActiveBaseUrl(config = getClientSyncConfig()): string {
  if (isTauriRuntime()) {
    if (config.activeUrl && config.urls.includes(config.activeUrl)) {
      return config.activeUrl;
    }
    return config.urls[0] ?? '';
  }
  if (config.activeUrl) return config.activeUrl;
  return config.urls[0] ?? '';
}

async function jsProbeSingleUrl(baseUrl: string, timeoutMs = 2000): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean };
    return data?.ok === true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 并发测速候选服务端地址，按优先级返回首个健康可用的 URL。 */
export async function probeBestServerUrl(urls?: string[]): Promise<string | null> {
  const cleanUrls = dedupeNormalizedUrls(urls ?? getClientSyncConfig().urls);

  if (cleanUrls.length === 0) {
    const ok = await jsProbeSingleUrl('', 2000);
    return ok ? '' : null;
  }

  const results = await Promise.all(
    cleanUrls.map(async url => ({
      url,
      ok: await jsProbeSingleUrl(url, 2000),
    })),
  );
  return results.find(item => item.ok)?.url ?? null;
}

function normalizeApiPath(path: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}

function buildHeadersWithAuth(initHeaders: HeadersInit | undefined, token: string): Headers {
  const headers = new Headers(initHeaders);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

function isCallerAbortedError(err: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  return err instanceof DOMException && err.name === 'AbortError';
}

/** 统一客户端 API 请求封装：自动注入 Bearer 令牌并在多地址模式下容错切换。 */
export async function clientApiFetch(path: string, init?: RequestInit): Promise<Response> {
  const normPath = normalizeApiPath(path);
  const config = getClientSyncConfig();
  const baseUrl = resolveActiveBaseUrl(config);

  if (isTauriRuntime() && !baseUrl) {
    throw new Error('尚未配置主机地址，请在同步设置中扫码或粘贴配对码');
  }

  const headers = buildHeadersWithAuth(init?.headers, config.token);

  try {
    return await fetch(`${baseUrl}${normPath}`, {
      ...init,
      headers,
    });
  } catch (err) {
    if (isCallerAbortedError(err, init?.signal)) {
      throw err;
    }

    const alternateUrls = config.urls.filter(u => u !== baseUrl);
    if (alternateUrls.length > 0 && (isTauriRuntime() || config.urls.length > 1)) {
      const nextUrl = await probeBestServerUrl(alternateUrls);
      if (nextUrl && nextUrl !== baseUrl) {
        saveClientSyncConfig({ ...config, activeUrl: nextUrl });
        return await fetch(`${nextUrl}${normPath}`, {
          ...init,
          headers,
        });
      }
    }
    throw err;
  }
}

/** 构造带鉴权查询参数的原始典籍附件 URL（用于在线预览或下载）。 */
export function buildAuthorizedFileUrl(docId: string): string {
  const config = getClientSyncConfig();
  const baseUrl = resolveActiveBaseUrl(config);
  const basePath = `${baseUrl}/api/library/file/${encodeURIComponent(docId)}`;
  if (!config.token) return basePath;
  return `${basePath}?token=${encodeURIComponent(config.token)}`;
}

/** 构造带鉴权查询参数的 SSE 事件流 URL。 */
export function buildAuthorizedEventsUrl(): string {
  const config = getClientSyncConfig();
  const baseUrl = resolveActiveBaseUrl(config);
  const basePath = `${baseUrl}/api/sync/events`;
  if (!config.token) return basePath;
  return `${basePath}?token=${encodeURIComponent(config.token)}`;
}

/** 获取当前运行平台（纯 Web 模式返回 `{ platform: 'web', cacheDir: null }`）。 */
export async function getPlatformInfo(): Promise<PlatformInfo> {
  return { platform: 'web', cacheDir: null };
}

/** 浏览器模式下不写原生磁盘附件缓存，返回 null。 */
export async function cacheLibraryFile(
  _docId: string,
  _fileName: string,
): Promise<CachedFileInfo | null> {
  return null;
}

/** 浏览器模式下返回空原生缓存列表。 */
export async function listCachedFiles(): Promise<CachedFileInfo[]> {
  return [];
}

/** 浏览器模式下由前端新标签页处理附件预览。 */
export async function openCachedFile(_localPath: string): Promise<boolean> {
  return false;
}

/** 浏览器模式下无原生本地缓存目录。 */
export async function removeCachedFile(_localPath: string): Promise<boolean> {
  return false;
}
