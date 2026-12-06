import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthorizedEventsUrl,
  buildAuthorizedFileUrl,
  cacheLibraryFile,
  clientApiFetch,
  getClientSyncConfig,
  getPlatformInfo,
  isTauriRuntime,
  listCachedFiles,
  normalizeServerUrl,
  openCachedFile,
  parsePairingPayload,
  probeBestServerUrl,
  removeCachedFile,
  saveClientSyncConfig,
  SYNC_CONFIG_STORAGE_KEY,
} from '../lib/client/api';
import { encodePairingCode, generatePairingQrSvg } from '../lib/client/qrcode';
import {
  applySyncPullToLocal,
  buildPushPayloadFromOutbox,
  clearChatThreadRecord,
  getChatThreadRecord,
  getPreferenceRecord,
  getSancaiRecord,
  listCharts,
  listLocalLibraryDocs,
  listOutbox,
  mergeLibraryBundle,
  migrateLegacyLocalStorageIfNeeded,
  resetLocalStorageMemoryForTesting,
  saveChartRecord,
  saveChatThreadRecord,
  saveSancaiRecord,
  searchLibraryDocs,
  searchLocalLibrary,
  softDeleteChart,
} from '../lib/client/storage';
import type { BirthFormState } from '../components/BirthForm';
import type { LibraryDocFull } from '../lib/sync/types';

class MemoryLocalStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function withMockBrowserEnv(
  opts: { tauri?: boolean; hostname?: string; fetchImpl?: typeof fetch },
  fn: (ls: MemoryLocalStorage) => Promise<void>,
): Promise<void> {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  const prevFetch = globalThis.fetch;

  const ls = new MemoryLocalStorage();
  const mockWindow: Record<string, unknown> = {
    localStorage: ls,
    location: { hostname: opts.hostname ?? '127.0.0.1' },
  };
  if (opts.tauri) {
    mockWindow.__TAURI_INTERNALS__ = {};
  }

  (globalThis as Record<string, unknown>).window = mockWindow;
  (globalThis as Record<string, unknown>).localStorage = ls;
  if (opts.fetchImpl) {
    globalThis.fetch = opts.fetchImpl;
  }

  return fn(ls).finally(() => {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
    if (prevLocalStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      (globalThis as Record<string, unknown>).localStorage = prevLocalStorage;
    }
    globalThis.fetch = prevFetch;
  });
}

function makeForm(day: number, name = ''): BirthFormState {
  return {
    name,
    year: '1990',
    month: '5',
    day: String(day),
    clockHour: '8',
    clockMinute: '0',
    unknownTime: false,
    province: '四川省',
    city: '成都市',
    longitude: 104.07,
    trueSolar: false,
    gender: day % 2 === 0 ? 'male' : 'female',
  };
}

test('client/api：URL 规范化、配对码编码/解码、离线 QR SVG 生成', async () => {
  assert.equal(normalizeServerUrl('http://100.95.246.48:3002/'), 'http://100.95.246.48:3002');
  assert.equal(normalizeServerUrl('192.168.1.5:3002'), 'http://192.168.1.5:3002');
  assert.equal(normalizeServerUrl('javascript:alert(1)'), null);

  const code = encodePairingCode({
    v: 1,
    urls: ['http://100.95.246.48:3002', 'http://192.168.1.8:3002'],
    token: 'abc123token',
  });
  assert.ok(code.startsWith('ziwei-pair:'));

  const parsedCode = parsePairingPayload(code);
  assert.deepEqual(parsedCode, {
    urls: ['http://100.95.246.48:3002', 'http://192.168.1.8:3002'],
    token: 'abc123token',
  });

  const parsedJson = parsePairingPayload(
    JSON.stringify({ v: 1, urls: [{ label: 'Tailscale', url: 'http://100.1.2.3:3002/' }], token: 't99' }),
  );
  assert.deepEqual(parsedJson, {
    urls: ['http://100.1.2.3:3002'],
    token: 't99',
  });

  const svg = await generatePairingQrSvg(JSON.stringify({ v: 1, urls: ['http://127.0.0.1:3002'], token: 'tok' }));
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('</svg>'));
});

test('client/api：Bearer 注入、多 URL 网络失败自动切换与 Web 安全降级', async () => {
  assert.equal(isTauriRuntime(), false);
  assert.deepEqual(await getPlatformInfo(), { platform: 'web', cacheDir: null });
  assert.equal(await cacheLibraryFile('doc1', 'a.pdf'), null);
  assert.deepEqual(await listCachedFiles(), []);
  assert.equal(await openCachedFile('/tmp/x'), false);
  assert.equal(await removeCachedFile('/tmp/x'), false);

  const calls: Array<{ url: string; auth: string | null }> = [];
  await withMockBrowserEnv(
    {
      hostname: 'app.local',
      fetchImpl: async (input, init) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        calls.push({ url, auth: headers.get('Authorization') });

        // 主地址 Tailscale 模拟断网超时
        if (url.startsWith('http://100.95.0.1:3002')) {
          throw new TypeError('Failed to fetch');
        }
        // 备用局域网地址健康
        if (url === 'http://192.168.1.20:3002/api/health') {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === 'http://192.168.1.20:3002/api/sync/pull') {
          return new Response(JSON.stringify({ serverTime: 1000, libraryVersion: 1, charts: [], sancai: [], chats: [], preferences: [] }), {
            status: 200,
          });
        }
        return new Response('not found', { status: 404 });
      },
    },
    async ls => {
      assert.equal(isTauriRuntime(), false);
      saveClientSyncConfig({
        urls: ['http://100.95.0.1:3002', 'http://192.168.1.20:3002'],
        token: 'secret-tok',
        activeUrl: 'http://100.95.0.1:3002',
      });
      assert.ok(ls.getItem(SYNC_CONFIG_STORAGE_KEY));

      const res = await clientApiFetch('/api/sync/pull');
      assert.equal(res.status, 200);
      assert.equal(getClientSyncConfig().activeUrl, 'http://192.168.1.20:3002');
      assert.equal(calls[0].url, 'http://100.95.0.1:3002/api/sync/pull');
      assert.equal(calls[0].auth, 'Bearer secret-tok');
      assert.equal(calls[calls.length - 1].url, 'http://192.168.1.20:3002/api/sync/pull');
      assert.equal(calls[calls.length - 1].auth, 'Bearer secret-tok');

      assert.equal(
        buildAuthorizedFileUrl('abc'),
        'http://192.168.1.20:3002/api/library/file/abc?token=secret-tok',
      );
      assert.equal(
        buildAuthorizedEventsUrl(),
        'http://192.168.1.20:3002/api/sync/events?token=secret-tok',
      );

      // 无 Tauri invoke 命令实现时 probeBestServerUrl 自动降级至 JS fetch 测速
      const best = await probeBestServerUrl(['http://100.95.0.1:3002', 'http://192.168.1.20:3002']);
      assert.equal(best, 'http://192.168.1.20:3002');
    },
  );
});

test('client/storage：旧 localStorage 一次性无损迁移 + 无 10 条上限 + 墓碑 + 离线全文检索', async () => {
  resetLocalStorageMemoryForTesting();

  await withMockBrowserEnv({}, async ls => {
    // 构造旧版 12 条命盘历史 + 三才档案 + 主题
    const legacyHistory = Array.from({ length: 12 }, (_, i) => ({
      id: `legacy-${i + 1}`,
      label: `命主${i + 1}`,
      form: makeForm(i + 1, `命主${i + 1}`),
      savedAt: 1000 + i,
    }));
    ls.setItem('ziwei_history', JSON.stringify(legacyHistory));
    ls.setItem(
      'ziwei-sancai:1990-5-1-8-0-female-命主1',
      JSON.stringify({ human: { occupation: '医护医疗' }, geo: { bedroomDir: 'SE' } }),
    );
    ls.setItem('ziwei-theme', 'dark');

    await migrateLegacyLocalStorageIfNeeded();
    // 二次调用保持幂等
    await migrateLegacyLocalStorageIfNeeded();

    const charts = await listCharts();
    assert.equal(charts.length, 12);
    assert.equal(charts[0].label, '命主12');

    // 新增 3 条验证超越 10 条上限
    await saveChartRecord(makeForm(13, '命主13'), { now: 2000 });
    await saveChartRecord(makeForm(14, '命主14'), { now: 2001 });
    await saveChartRecord(makeForm(15, '命主15'), { now: 2002 });
    assert.equal((await listCharts()).length, 15);

    const sancai = await getSancaiRecord('1990-5-1-8-0-female-命主1');
    assert.equal(sancai?.data.human?.occupation, '医护医疗');

    const themePref = await getPreferenceRecord('theme');
    assert.equal(themePref?.value, 'dark');

    // 验证 outbox 已入队
    const outbox = await listOutbox();
    assert.ok(outbox.length >= 17);
    const pushPayload = await buildPushPayloadFromOutbox(outbox);
    assert.equal(pushPayload.charts?.length, 15);

    // 验证软删除与对话持久化
    await softDeleteChart('legacy-1', { now: 3000 });
    assert.equal((await listCharts()).length, 14);

    await saveChatThreadRecord('key-a', [
      { role: 'user', content: '测试提问', hidden: false },
      { role: 'assistant', content: '紫微在子庙旺' },
    ], { now: 4000 });
    assert.equal((await getChatThreadRecord('key-a'))?.messages.length, 2);

    // 远程增量拉取 LWW 合并与未推送 outbox 保护
    await saveSancaiRecord('key-local-newer', { human: { occupation: '研发' } }, { now: 9000 });
    const futureTs = Date.now() + 60_000;
    const mergeRes = await applySyncPullToLocal({
      serverTime: futureTs,
      libraryVersion: 2,
      charts: [],
      sancai: [
        { chartKey: 'key-local-newer', data: { human: { occupation: '旧值' } }, updatedAt: 5000, deletedAt: null },
        { chartKey: 'key-remote', data: { geo: { kitchenDir: 'NW' } }, updatedAt: 6000, deletedAt: null },
      ],
      chats: [],
      preferences: [{ key: 'theme', value: 'light', updatedAt: futureTs }],
    });
    assert.equal(mergeRes.themeUpdated, 'light');
    assert.equal(ls.getItem('ziwei-theme'), 'light');
    assert.equal((await getSancaiRecord('key-local-newer'))?.data.human?.occupation, '研发');
    assert.equal((await getSancaiRecord('key-remote'))?.data.geo?.kitchenDir, 'NW');

    await clearChatThreadRecord('key-a', { now: 9600 });
    assert.equal(await getChatThreadRecord('key-a'), null);

    // 验证典籍库合并与 100% 离线全文检索
    const docs: LibraryDocFull[] = [
      {
        docId: 'd1',
        relPath: '01_你提供的教材/天机道终稿.md',
        category: '教材与笔记',
        title: '天机道终稿',
        ext: '.md',
        sizeBytes: 1200,
        mtimeMs: 1000,
        sha256: 'sha1',
        isText: true,
        excerpt: '紫微天府同宫论',
        contentMd: '# 天机道\n\n安斗君诀需以命宫顺逆排流月，太阴太阳夹命主贵。',
        updatedAt: 100,
        deletedAt: null,
      },
      {
        docId: 'd2',
        relPath: '01_你提供的教材/教材扫描.pdf',
        category: '教材与笔记',
        title: '教材原版PDF',
        ext: '.pdf',
        sizeBytes: 500000,
        mtimeMs: 1000,
        sha256: 'sha2',
        isText: false,
        excerpt: '',
        contentMd: '',
        updatedAt: 100,
        deletedAt: null,
      },
    ];
    await mergeLibraryBundle([docs[0]], [], docs);
    const localDocs = await listLocalLibraryDocs();
    assert.equal(localDocs.length, 2);

    const hits = searchLocalLibrary('安斗君诀', '教材与笔记');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].doc.docId, 'd1');
    assert.ok(hits[0].snippet.includes('安斗君诀'));

    const allHits = searchLibraryDocs(localDocs, 'PDF', '全部');
    assert.equal(allHits[0].doc.docId, 'd2');
  });
});
