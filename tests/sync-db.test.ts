import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  bumpLibraryVersion,
  closeDbForTesting,
  getDb,
  getDbCounts,
  getLibraryDocById,
  getLibraryVersion,
  getMeta,
  listLibraryDocs,
  markLibraryDocsDeleted,
  pullChanges,
  pushChanges,
  setMeta,
  upsertLibraryDocs,
} from '../lib/server/db';
import { getOrCreateSyncToken } from '../lib/server/auth';
import { emitSyncEvent } from '../lib/server/events';
import { GET as healthGet } from '../app/api/health/route';
import { GET as syncPullGet } from '../app/api/sync/pull/route';
import { POST as syncPushPost } from '../app/api/sync/push/route';
import { GET as syncEventsGet } from '../app/api/sync/events/route';
import type { BirthFormState } from '../components/BirthForm';
import type { LibraryDocFull } from '../lib/sync/types';

function makeForm(name: string): BirthFormState {
  return {
    name,
    year: '1995',
    month: '6',
    day: '15',
    clockHour: '10',
    clockMinute: '30',
    unknownTime: false,
    province: '北京',
    city: '北京',
    longitude: 116.4,
    trueSolar: false,
    gender: 'male',
  };
}

function makeTempDbEnv(): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-sync-db-'));
  const dbPath = path.join(dir, 'nested', 'ziwei.db');
  return { dir, dbPath };
}

test('SQLite 初始化：自动建目录、启用 WAL/FK 并建齐 6 张表', () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const { dir, dbPath } = makeTempDbEnv();
  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    closeDbForTesting();

    const db = getDb();
    assert.equal(fs.existsSync(dbPath), true);

    const journalRow = db.prepare('PRAGMA journal_mode').get<{ journal_mode: string }>();
    assert.equal(journalRow?.journal_mode?.toLowerCase(), 'wal');

    const fkRow = db.prepare('PRAGMA foreign_keys').get<{ foreign_keys: number }>();
    assert.equal(Number(fkRow?.foreign_keys), 1);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name ASC")
      .all<{ name: string }>()
      .map(r => r.name);

    for (const expected of [
      'app_meta',
      'charts',
      'chat_threads',
      'library_docs',
      'preferences',
      'sancai_profiles',
    ]) {
      assert.equal(tables.includes(expected), true, `缺少表 ${expected}`);
    }
  } finally {
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('app_meta 与 library_version 原子递增', () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const { dir, dbPath } = makeTempDbEnv();
  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    closeDbForTesting();

    assert.equal(getMeta('missing_key'), null);
    setMeta('custom_key', 'alpha');
    assert.equal(getMeta('custom_key'), 'alpha');
    setMeta('custom_key', 'beta');
    assert.equal(getMeta('custom_key'), 'beta');

    assert.equal(getLibraryVersion(), 0);
    assert.equal(bumpLibraryVersion(), 1);
    assert.equal(bumpLibraryVersion(), 2);
    assert.equal(bumpLibraryVersion(), 3);
    assert.equal(getLibraryVersion(), 3);
  } finally {
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pushChanges / pullChanges：LWW 合并、等时间戳覆盖与软删除墓碑保护', () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const { dir, dbPath } = makeTempDbEnv();
  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    closeDbForTesting();

    const firstPush = pushChanges({
      charts: [
        {
          chartKey: 'chart-a',
          id: 'id-a',
          label: '张三 · 1995年6月15日 · 男',
          form: makeForm('张三'),
          createdAt: 100,
          updatedAt: 200,
          deletedAt: null,
        },
      ],
      sancai: [
        {
          chartKey: 'chart-a',
          data: { human: { occupation: '工程师' } },
          updatedAt: 200,
          deletedAt: null,
        },
      ],
      chats: [
        {
          chartKey: 'chart-a',
          messages: [{ role: 'user', content: '看事业', createdAt: 200 }],
          updatedAt: 200,
          deletedAt: null,
        },
      ],
      preferences: [
        {
          key: 'theme',
          value: 'dark',
          updatedAt: 200,
        },
        {
          key: 'nullable_pref',
          value: undefined,
          updatedAt: 205,
        },
      ],
    });

    assert.deepEqual(firstPush.accepted, {
      charts: 1,
      sancai: 1,
      chats: 1,
      preferences: 2,
    });
    assert.equal(getDbCounts().charts, 1);

    // 旧时间戳推送不得覆盖现有数据
    const stalePush = pushChanges({
      charts: [
        {
          chartKey: 'chart-a',
          id: 'id-a',
          label: '旧名字',
          form: makeForm('旧名字'),
          createdAt: 100,
          updatedAt: 150,
          deletedAt: null,
        },
      ],
      preferences: [{ key: 'theme', value: 'light', updatedAt: 150 }],
    });
    assert.deepEqual(stalePush.accepted, { charts: 0, sancai: 0, chats: 0, preferences: 0 });

    // 相同时间戳按 >= 规则允许更新
    const equalPush = pushChanges({
      charts: [
        {
          chartKey: 'chart-a',
          id: 'id-a',
          label: '张三修订版',
          form: makeForm('张三修订版'),
          createdAt: 100,
          updatedAt: 200,
          deletedAt: null,
        },
      ],
    });
    assert.equal(equalPush.accepted.charts, 1);

    // 软删除墓碑：计数归零，但全量/增量拉取仍保留墓碑以通知其他端删除
    const deletePush = pushChanges({
      charts: [
        {
          chartKey: 'chart-a',
          id: 'id-a',
          label: '张三修订版',
          form: makeForm('张三修订版'),
          createdAt: 100,
          updatedAt: 300,
          deletedAt: 300,
        },
      ],
    });
    assert.equal(deletePush.accepted.charts, 1);
    assert.equal(getDbCounts().charts, 0);

    // 旧端推送未删除版本不得复活已被软删除的记录
    const staleResurrect = pushChanges({
      charts: [
        {
          chartKey: 'chart-a',
          id: 'id-a',
          label: '幽灵复活',
          form: makeForm('幽灵复活'),
          createdAt: 100,
          updatedAt: 250,
          deletedAt: null,
        },
      ],
    });
    assert.equal(staleResurrect.accepted.charts, 0);

    const deltaSince200 = pullChanges(200);
    assert.equal(deltaSince200.charts.length, 1);
    assert.equal(deltaSince200.charts[0].deletedAt, 300);
    assert.equal(deltaSince200.sancai.length, 0);
    assert.equal(deltaSince200.chats.length, 0);
    assert.equal(deltaSince200.preferences.length, 1);
    assert.equal(deltaSince200.preferences[0].key, 'nullable_pref');
    assert.equal(deltaSince200.preferences[0].value, null);

    const fullPull = pullChanges(0);
    assert.equal(fullPull.charts.length, 1);
    assert.equal(fullPull.sancai.length, 1);
    assert.equal(fullPull.chats.length, 1);
    assert.equal(fullPull.preferences.length, 2);

    // 新时间戳恢复命盘
    const restorePush = pushChanges({
      charts: [
        {
          chartKey: 'chart-a',
          id: 'id-a',
          label: '张三恢复',
          form: makeForm('张三恢复'),
          createdAt: 100,
          updatedAt: 400,
          deletedAt: null,
        },
      ],
    });
    assert.equal(restorePush.accepted.charts, 1);
    assert.equal(getDbCounts().charts, 1);
    assert.equal(pullChanges(350).charts[0].deletedAt, null);
  } finally {
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('library_docs 增删查改、includeContent/since 过滤与计数', () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const { dir, dbPath } = makeTempDbEnv();
  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    closeDbForTesting();

    const docs: LibraryDocFull[] = [
      {
        docId: 'doc-text-1',
        relPath: '01_你提供的教材/天机道.md',
        category: '教材与笔记',
        title: '天机道',
        ext: '.md',
        sizeBytes: 120,
        mtimeMs: 1000,
        sha256: 'abc123',
        isText: true,
        contentMd: '# 天机道\n\n紫微斗数正文',
        excerpt: '紫微斗数正文',
        updatedAt: 1000,
        deletedAt: null,
      },
      {
        docId: 'doc-pdf-1',
        relPath: '01_你提供的教材/天机道扫描.pdf',
        category: '教材与笔记',
        title: '天机道扫描',
        ext: '.pdf',
        sizeBytes: 4096,
        mtimeMs: 1200,
        sha256: 'def456',
        isText: false,
        contentMd: '',
        excerpt: '',
        updatedAt: 1200,
        deletedAt: null,
      },
    ];

    upsertLibraryDocs(docs);
    assert.deepEqual(getDbCounts(), { charts: 0, libraryText: 1, libraryAttachments: 1 });

    const metaOnly = listLibraryDocs({ includeContent: false });
    assert.equal(metaOnly.length, 2);
    assert.equal(metaOnly.find(d => d.docId === 'doc-text-1')?.contentMd, '');

    const withContent = listLibraryDocs({ includeContent: true });
    assert.equal(withContent.find(d => d.docId === 'doc-text-1')?.contentMd, '# 天机道\n\n紫微斗数正文');

    assert.equal(getLibraryDocById('doc-text-1')?.title, '天机道');

    markLibraryDocsDeleted(['doc-text-1'], 1500);
    assert.equal(getLibraryDocById('doc-text-1'), null);
    assert.equal(listLibraryDocs().length, 1);
    assert.deepEqual(getDbCounts(), { charts: 0, libraryText: 0, libraryAttachments: 1 });

    const deltaDeleted = listLibraryDocs({ includeDeleted: true, since: 1300 });
    assert.equal(deltaDeleted.length, 1);
    assert.equal(deltaDeleted[0].docId, 'doc-text-1');
    assert.equal(deltaDeleted[0].deletedAt, 1500);
  } finally {
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Sync HTTP 路由：/api/health、/api/sync/push、/api/sync/pull 与 /api/sync/events SSE 实时广播', async () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const prevToken = process.env.ZIWEI_SYNC_TOKEN;
  const { dir, dbPath } = makeTempDbEnv();

  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    delete process.env.ZIWEI_SYNC_TOKEN;
    closeDbForTesting();

    const healthRes = await healthGet();
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.version, '1.0.0');
    assert.equal(typeof healthJson.serverTime, 'number');

    const token = getOrCreateSyncToken();

    // 开启 SSE 事件流（使用 ?token= 从远端 Host 接入）
    const abortCtrl = new AbortController();
    const sseReq = new Request(`http://100.95.246.48:3002/api/sync/events?token=${token}`, {
      headers: { host: '100.95.246.48:3002' },
      signal: abortCtrl.signal,
    });
    const sseRes = await syncEventsGet(sseReq);
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') ?? '', /text\/event-stream/);
    assert.ok(sseRes.body);

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();

    const firstChunk = await reader.read();
    assert.equal(firstChunk.done, false);
    const connectedText = decoder.decode(firstChunk.value);
    assert.match(connectedText, /event: connected/);

    // 远端无令牌 push 返回 401
    const unauthPush = await syncPushPost(
      new Request('http://100.95.246.48:3002/api/sync/push', {
        method: 'POST',
        headers: { host: '100.95.246.48:3002', 'content-type': 'application/json' },
        body: JSON.stringify({ charts: [] }),
      }),
    );
    assert.equal(unauthPush.status, 401);

    // 畸形载荷返回 400
    const badPush = await syncPushPost(
      new Request('http://100.95.246.48:3002/api/sync/push', {
        method: 'POST',
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ charts: [{ chartKey: '' }] }),
      }),
    );
    assert.equal(badPush.status, 400);

    // 合法 push 写入并触发 SSE sync-updated
    const okPush = await syncPushPost(
      new Request('http://100.95.246.48:3002/api/sync/push', {
        method: 'POST',
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          charts: [
            {
              chartKey: 'remote-1',
              id: 'r1',
              label: '李四 · 1995年6月15日 · 男',
              form: makeForm('李四'),
              createdAt: 500,
              updatedAt: 500,
              deletedAt: null,
            },
          ],
        }),
      }),
    );
    assert.equal(okPush.status, 200);
    const okPushJson = await okPush.json();
    assert.equal(okPushJson.accepted.charts, 1);

    const syncChunk = await reader.read();
    const syncEventText = decoder.decode(syncChunk.value);
    assert.match(syncEventText, /event: sync-updated/);

    // 广播 library-updated 也能实时收到
    emitSyncEvent('library-updated', { libraryVersion: 7 });
    const libChunk = await reader.read();
    const libEventText = decoder.decode(libChunk.value);
    assert.match(libEventText, /event: library-updated/);
    assert.match(libEventText, /"libraryVersion":7/);

    abortCtrl.abort();
    await reader.cancel();

    // 无效 since 参数返回 400
    const badPull = await syncPullGet(
      new Request('http://100.95.246.48:3002/api/sync/pull?since=not-a-number', {
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${token}`,
        },
      }),
    );
    assert.equal(badPull.status, 400);

    // 正常 pull 返回刚推送的数据
    const pullRes = await syncPullGet(
      new Request('http://100.95.246.48:3002/api/sync/pull?since=100', {
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${token}`,
        },
      }),
    );
    assert.equal(pullRes.status, 200);
    const pullJson = await pullRes.json();
    assert.equal(pullJson.charts.length, 1);
    assert.equal(pullJson.charts[0].chartKey, 'remote-1');
  } finally {
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    if (prevToken === undefined) delete process.env.ZIWEI_SYNC_TOKEN;
    else process.env.ZIWEI_SYNC_TOKEN = prevToken;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
