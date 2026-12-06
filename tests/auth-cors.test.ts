import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  getOrCreateSyncToken,
  getServerUrls,
  isLoopbackRequest,
  rotateSyncToken,
  verifyRequestAuth,
} from '../lib/server/auth';
import { closeDbForTesting } from '../lib/server/db';
import { GET as pairingGet, POST as pairingPost } from '../app/api/auth/pairing/route';
import { GET as verifyGet } from '../app/api/auth/verify/route';
import { GET as sseGet } from '../app/api/sync/events/route';
import { config as middlewareConfig, middleware } from '../middleware';

function makeTempDb(): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-auth-test-'));
  return { dir, dbPath: path.join(dir, 'ziwei.db') };
}

test('令牌生成、环境变量覆盖与轮换持久化', () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const prevToken = process.env.ZIWEI_SYNC_TOKEN;
  const { dir, dbPath } = makeTempDb();

  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    delete process.env.ZIWEI_SYNC_TOKEN;
    closeDbForTesting();

    const first = getOrCreateSyncToken();
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.equal(getOrCreateSyncToken(), first);

    const rotated = rotateSyncToken();
    assert.match(rotated, /^[0-9a-f]{64}$/);
    assert.notEqual(rotated, first);
    assert.equal(getOrCreateSyncToken(), rotated);

    process.env.ZIWEI_SYNC_TOKEN = 'env-fixed-secret-token';
    assert.equal(getOrCreateSyncToken(), 'env-fixed-secret-token');
  } finally {
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    if (prevToken === undefined) delete process.env.ZIWEI_SYNC_TOKEN;
    else process.env.ZIWEI_SYNC_TOKEN = prevToken;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('isLoopbackRequest：放行真回环并拦截 Tailscale / 局域网 / 伪造 X-Forwarded-For / 恶意 Host', () => {
  // 允许的本机回环请求
  assert.equal(
    isLoopbackRequest(new Request('http://127.0.0.1:3002/api/auth/pairing', { headers: { host: '127.0.0.1:3002' } })),
    true,
  );
  assert.equal(
    isLoopbackRequest(new Request('http://localhost:3002/api/auth/pairing', { headers: { host: 'localhost:3002' } })),
    true,
  );
  assert.equal(
    isLoopbackRequest({ headers: new Headers({ host: '[::1]:3002' }), ip: '::ffff:127.0.0.1' }),
    true,
  );
  assert.equal(
    isLoopbackRequest({
      headers: new Headers({ host: '127.0.0.1:3002', 'x-forwarded-for': '::ffff:127.0.0.1' }),
    }),
    true,
  );

  // 必须拒绝的远端 / 伪造请求
  assert.equal(
    isLoopbackRequest(new Request('http://100.95.246.48:3002/api/auth/pairing', { headers: { host: '100.95.246.48:3002' } })),
    false,
  );
  assert.equal(
    isLoopbackRequest(new Request('http://192.168.1.2:3002/api/auth/pairing', { headers: { host: '192.168.1.2:3002' } })),
    false,
  );
  assert.equal(
    isLoopbackRequest(
      new Request('http://127.0.0.1:3002/api/auth/pairing', {
        headers: { host: '111222-workstation.tailc6f718.ts.net:3002' },
      }),
    ),
    false,
  );
  assert.equal(
    isLoopbackRequest(
      new Request('http://127.0.0.1:3002/api/auth/pairing', {
        headers: { host: 'localhost.evil.com:3002' },
      }),
    ),
    false,
  );
  assert.equal(
    isLoopbackRequest({
      headers: new Headers({ host: '127.0.0.1:3002', 'x-forwarded-for': '100.95.246.12' }),
    }),
    false,
  );
  assert.equal(
    isLoopbackRequest({
      headers: new Headers({ host: '127.0.0.1:3002', 'x-forwarded-for': '127.0.0.1, 192.168.1.88' }),
    }),
    false,
  );
  assert.equal(
    isLoopbackRequest({
      headers: new Headers({ host: '127.0.0.1:3002', 'x-real-ip': '10.0.0.8' }),
    }),
    false,
  );
  assert.equal(
    isLoopbackRequest({
      headers: new Headers({ host: '127.0.0.1:3002', 'x-forwarded-host': '100.95.246.48:3002' }),
    }),
    false,
  );
  assert.equal(
    isLoopbackRequest({
      headers: new Headers({ host: 'localhost:3002' }),
      ip: '192.168.1.50',
    }),
    false,
  );
  assert.equal(isLoopbackRequest({ headers: new Headers() }), false);
});

test('verifyRequestAuth 与 /api/auth/pairing + /api/auth/verify 鉴权行为', async () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const prevToken = process.env.ZIWEI_SYNC_TOKEN;
  const { dir, dbPath } = makeTempDb();

  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    delete process.env.ZIWEI_SYNC_TOKEN;
    closeDbForTesting();

    // 远端禁止访问配对信息（返回 403）
    const remotePairingGet = await pairingGet(
      new Request('http://100.95.246.48:3002/api/auth/pairing', {
        headers: { host: '100.95.246.48:3002' },
      }),
    );
    assert.equal(remotePairingGet.status, 403);

    const remotePairingPost = await pairingPost(
      new Request('http://192.168.1.2:3002/api/auth/pairing', {
        method: 'POST',
        headers: { host: '192.168.1.2:3002', 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'rotate' }),
      }),
    );
    assert.equal(remotePairingPost.status, 403);

    // 本机回环可读配对信息
    const localPairingGet = await pairingGet(
      new Request('http://127.0.0.1:3002/api/auth/pairing', {
        headers: { host: '127.0.0.1:3002' },
      }),
    );
    assert.equal(localPairingGet.status, 200);
    const pairingInfo = await localPairingGet.json();
    assert.match(pairingInfo.token, /^[0-9a-f]{64}$/);
    assert.ok(Array.isArray(pairingInfo.urls));
    assert.ok(pairingInfo.urls.some((u: { kind: string; url: string }) => u.kind === 'local' && u.url.includes('127.0.0.1')));

    // 远端无令牌调用 verify 返回 401
    const unauthVerify = await verifyGet(
      new Request('http://100.95.246.48:3002/api/auth/verify', {
        headers: { host: '100.95.246.48:3002' },
      }),
    );
    assert.equal(unauthVerify.status, 401);

    // 远端持 Bearer token 调用 verify 成功
    const okVerify = await verifyGet(
      new Request('http://100.95.246.48:3002/api/auth/verify', {
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${pairingInfo.token}`,
        },
      }),
    );
    assert.equal(okVerify.status, 200);
    const verifyJson = await okVerify.json();
    assert.equal(verifyJson.ok, true);
    assert.equal(verifyJson.libraryVersion, 0);
    assert.deepEqual(verifyJson.counts, { charts: 0, libraryText: 0, libraryAttachments: 0 });

    // ?token= 仅在 allowQueryToken: true 时放行
    const queryDenied = verifyRequestAuth(
      new Request(`http://100.95.246.48:3002/api/auth/verify?token=${pairingInfo.token}`, {
        headers: { host: '100.95.246.48:3002' },
      }),
    );
    assert.equal(queryDenied.ok, false);

    const queryAllowed = verifyRequestAuth(
      new Request(`http://100.95.246.48:3002/api/sync/events?token=${pairingInfo.token}`, {
        headers: { host: '100.95.246.48:3002' },
      }),
      { allowQueryToken: true },
    );
    assert.deepEqual(queryAllowed, { ok: true, source: 'token' });

    // 错误 query token 命中 /api/sync/events 返回 401
    const badSse = await sseGet(
      new Request('http://100.95.246.48:3002/api/sync/events?token=invalid-token', {
        headers: { host: '100.95.246.48:3002' },
      }),
    );
    assert.equal(badSse.status, 401);

    // 本机回环轮换令牌后，旧令牌失效、新令牌生效
    const rotateRes = await pairingPost(
      new Request('http://127.0.0.1:3002/api/auth/pairing', {
        method: 'POST',
        headers: { host: '127.0.0.1:3002', 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'rotate' }),
      }),
    );
    assert.equal(rotateRes.status, 200);
    const rotatedInfo = await rotateRes.json();
    assert.notEqual(rotatedInfo.token, pairingInfo.token);

    const oldTokenVerify = await verifyGet(
      new Request('http://100.95.246.48:3002/api/auth/verify', {
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${pairingInfo.token}`,
        },
      }),
    );
    assert.equal(oldTokenVerify.status, 401);

    const newTokenVerify = await verifyGet(
      new Request('http://100.95.246.48:3002/api/auth/verify', {
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${rotatedInfo.token}`,
        },
      }),
    );
    assert.equal(newTokenVerify.status, 200);
  } finally {
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    if (prevToken === undefined) delete process.env.ZIWEI_SYNC_TOKEN;
    else process.env.ZIWEI_SYNC_TOKEN = prevToken;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('getServerUrls：按 PORT 生成地址并包含本机回环', () => {
  const prevPort = process.env.PORT;
  try {
    process.env.PORT = '4321';
    const urls = getServerUrls();
    assert.ok(urls.length >= 1);
    const localItem = urls.find(u => u.kind === 'local');
    assert.ok(localItem);
    assert.equal(localItem.url, 'http://127.0.0.1:4321');
    for (const item of urls) {
      assert.match(item.url, /:4321$/);
    }
  } finally {
    if (prevPort === undefined) delete process.env.PORT;
    else process.env.PORT = prevPort;
  }
});

test('middleware CORS：匹配 /api/:path*、放行 Tauri/Tailscale/局域网并拒绝外部恶意 Origin', () => {
  assert.equal(middlewareConfig.matcher, '/api/:path*');

  const allowedOrigins = [
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost',
    'http://localhost:3000',
    'http://127.0.0.1:1420',
    'http://100.95.246.48:3002',
    'http://192.168.1.25:3002',
    'http://10.42.0.55:3002',
    'http://172.16.8.9:3002',
    'https://111222-workstation.tailc6f718.ts.net:3002',
  ];

  for (const origin of allowedOrigins) {
    const preflight = middleware(
      new NextRequest('http://127.0.0.1:3002/api/sync/push', {
        method: 'OPTIONS',
        headers: { origin },
      }),
    );
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /Authorization/);
    assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /POST/);

    const normal = middleware(
      new NextRequest('http://127.0.0.1:3002/api/health', {
        method: 'GET',
        headers: { origin },
      }),
    );
    assert.equal(normal.status, 200);
    assert.equal(normal.headers.get('access-control-allow-origin'), origin);
  }

  const disallowedOrigins = [
    'https://evil.com',
    'http://localhost.evil.com',
    'http://192.168.1.1.evil.com',
    'http://100.evil.com',
    'http://172.32.0.1:3002',
  ];

  for (const origin of disallowedOrigins) {
    const preflight = middleware(
      new NextRequest('http://127.0.0.1:3002/api/sync/pull', {
        method: 'OPTIONS',
        headers: { origin },
      }),
    );
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), null, `不应放行 ${origin}`);

    const normal = middleware(
      new NextRequest('http://127.0.0.1:3002/api/health', {
        method: 'GET',
        headers: { origin },
      }),
    );
    assert.equal(normal.headers.get('access-control-allow-origin'), null, `不应放行 ${origin}`);
  }
});
