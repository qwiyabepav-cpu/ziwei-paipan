import type { BirthFormState } from '@/components/BirthForm';
import type {
  ChartRecord,
  ChatMessageStored,
  ChatThreadRecord,
  LibraryDocFull,
  LibraryDocMeta,
  PreferenceRecord,
  SancaiRecord,
  SyncPullResponse,
  SyncPushPayload,
} from '@/lib/sync/types';
import type { SancaiInput } from '@/lib/ziwei/sancai';
import { buildChartLabel, historyDedupKey } from '@/lib/client/chart-key';

const DB_NAME = 'ziwei_local_v1';
const DB_VERSION = 1;

const STORE_CONFIG = [
  { name: 'charts', keyPath: 'chartKey' },
  { name: 'sancai', keyPath: 'chartKey' },
  { name: 'chats', keyPath: 'chartKey' },
  { name: 'preferences', keyPath: 'key' },
  { name: 'library_docs', keyPath: 'docId' },
  { name: 'meta', keyPath: 'key' },
  { name: 'outbox', keyPath: 'opKey' },
] as const;

export type LocalStoreName = (typeof STORE_CONFIG)[number]['name'];

export interface OutboxItem {
  opKey: string;
  kind: 'chart' | 'sancai' | 'chat' | 'preference';
  recordKey: string;
  payload: unknown;
  updatedAt: number;
}

const memoryStores = new Map<LocalStoreName, Map<string, unknown>>();
for (const cfg of STORE_CONFIG) {
  memoryStores.set(cfg.name, new Map());
}

// 内存镜像：用于提供同步签名 `searchLocalLibrary(query, category)` 的零延迟离线全文检索
let libraryDocsMirror: LibraryDocFull[] = [];

let dbPromise: Promise<IDBDatabase | null> | null = null;
let idbUnavailable = false;

function hasIndexedDb(): boolean {
  return !idbUnavailable && typeof indexedDB !== 'undefined';
}

function getKeyPath(storeName: LocalStoreName): string {
  const found = STORE_CONFIG.find(s => s.name === storeName);
  return found ? found.keyPath : 'key';
}

async function openLocalDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return null;
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>(resolve => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const cfg of STORE_CONFIG) {
          if (!db.objectStoreNames.contains(cfg.name)) {
            db.createObjectStore(cfg.name, { keyPath: cfg.keyPath });
          }
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        idbUnavailable = true;
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      idbUnavailable = true;
      resolve(null);
    }
  });

  return dbPromise;
}

async function storeGet<T>(storeName: LocalStoreName, key: string): Promise<T | null> {
  const db = await openLocalDb();
  if (!db) {
    const val = memoryStores.get(storeName)?.get(key);
    return val !== undefined ? (structuredCloneFallback(val) as T) : null;
  }
  return new Promise<T | null>(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      const val = memoryStores.get(storeName)?.get(key);
      resolve(val !== undefined ? (structuredCloneFallback(val) as T) : null);
    }
  });
}

async function storeGetAll<T>(storeName: LocalStoreName): Promise<T[]> {
  const db = await openLocalDb();
  if (!db) {
    const values = Array.from(memoryStores.get(storeName)?.values() ?? []);
    return values.map(v => structuredCloneFallback(v) as T);
  }
  return new Promise<T[]>(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[] | undefined) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      const values = Array.from(memoryStores.get(storeName)?.values() ?? []);
      resolve(values.map(v => structuredCloneFallback(v) as T));
    }
  });
}

async function storePut<T extends object>(storeName: LocalStoreName, value: T): Promise<void> {
  const keyPath = getKeyPath(storeName);
  const key = String((value as Record<string, unknown>)[keyPath]);
  memoryStores.get(storeName)?.set(key, structuredCloneFallback(value));

  const db = await openLocalDb();
  if (!db) return;

  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function storePutMany<T extends object>(storeName: LocalStoreName, values: T[]): Promise<void> {
  if (values.length === 0) return;
  const keyPath = getKeyPath(storeName);
  const mem = memoryStores.get(storeName);
  for (const val of values) {
    const key = String((val as Record<string, unknown>)[keyPath]);
    mem?.set(key, structuredCloneFallback(val));
  }

  const db = await openLocalDb();
  if (!db) return;

  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const objStore = tx.objectStore(storeName);
      for (const val of values) {
        objStore.put(val);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function storeDeleteMany(storeName: LocalStoreName, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const mem = memoryStores.get(storeName);
  for (const key of keys) {
    mem?.delete(key);
  }

  const db = await openLocalDb();
  if (!db) return;

  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const objStore = tx.objectStore(storeName);
      for (const key of keys) {
        objStore.delete(key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function structuredCloneFallback<T>(val: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(val);
    } catch {
      // fallback below
    }
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

/** 仅供单元测试重置内存降级存储。 */
export function resetLocalStorageMemoryForTesting(): void {
  for (const map of memoryStores.values()) {
    map.clear();
  }
  libraryDocsMirror = [];
  dbPromise = null;
}

async function enqueueOutbox(
  kind: OutboxItem['kind'],
  recordKey: string,
  payload: unknown,
  updatedAt: number,
): Promise<void> {
  const item: OutboxItem = {
    opKey: `${kind}:${recordKey}`,
    kind,
    recordKey,
    payload,
    updatedAt,
  };
  await storePut('outbox', item);
}

/** 一次性无损迁移旧 localStorage 数据（命盘历史、三才档案、主题偏好）至 IndexedDB + outbox。 */
let migrationPromise: Promise<void> | null = null;

export async function migrateLegacyLocalStorageIfNeeded(): Promise<void> {
  if (migrationPromise) return migrationPromise;
  migrationPromise = runLegacyMigration();
  try {
    await migrationPromise;
  } finally {
    migrationPromise = null;
  }
}

async function runLegacyMigration(): Promise<void> {
  const alreadyMigrated = await getLocalMeta<boolean>('legacy_migrated_v1');
  if (alreadyMigrated) return;

  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }

  const storage = window.localStorage;
  const now = Date.now();

  try {
    // 1. 迁移 ziwei_history -> charts
    const rawHistory = storage.getItem('ziwei_history');
    if (rawHistory) {
      const parsed = JSON.parse(rawHistory) as Array<{
        id?: string;
        label?: string;
        form?: BirthFormState;
        savedAt?: number;
      }>;
      if (Array.isArray(parsed)) {
        for (let i = 0; i < parsed.length; i++) {
          const item = parsed[i];
          if (!item?.form?.year || !item.form.month || !item.form.day) continue;
          const chartKey = historyDedupKey(item.form);
          const existing = await storeGet<ChartRecord>('charts', chartKey);
          const ts = typeof item.savedAt === 'number' && Number.isFinite(item.savedAt)
            ? item.savedAt
            : now - i;
          if (existing && existing.updatedAt >= ts) continue;

          const record: ChartRecord = {
            chartKey,
            id: item.id || String(ts),
            label: item.label || buildChartLabel(item.form),
            form: item.form,
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          };
          await storePut('charts', record);
          await enqueueOutbox('chart', chartKey, record, record.updatedAt);
        }
      }
    }
  } catch {
    // ignore malformed legacy history
  }

  try {
    // 2. 迁移 ziwei-sancai:* -> sancai
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith('ziwei-sancai:')) {
        keys.push(k);
      }
    }
    for (const key of keys) {
      const chartKey = key.slice('ziwei-sancai:'.length);
      if (!chartKey) continue;
      try {
        const raw = storage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as SancaiInput;
        if (!parsed || typeof parsed !== 'object') continue;
        const existing = await storeGet<SancaiRecord>('sancai', chartKey);
        if (existing) continue;
        const record: SancaiRecord = {
          chartKey,
          data: parsed,
          updatedAt: now,
          deletedAt: null,
        };
        await storePut('sancai', record);
        await enqueueOutbox('sancai', chartKey, record, record.updatedAt);
      } catch {
        // ignore invalid sancai entry
      }
    }
  } catch {
    // ignore localStorage iteration failure
  }

  try {
    // 3. 迁移 ziwei-theme -> preferences
    const theme = storage.getItem('ziwei-theme');
    if (theme === 'light' || theme === 'dark') {
      const existing = await storeGet<PreferenceRecord>('preferences', 'theme');
      if (!existing) {
        const record: PreferenceRecord = {
          key: 'theme',
          value: theme,
          updatedAt: now,
        };
        await storePut('preferences', record);
        await enqueueOutbox('preference', 'theme', record, record.updatedAt);
      }
    }
  } catch {
    // ignore theme migration failure
  }

  await setLocalMeta('legacy_migrated_v1', true);
}

// ─── Meta & Outbox ──────────────────────────────────────────

export async function getLocalMeta<T = unknown>(key: string): Promise<T | null> {
  const row = await storeGet<{ key: string; value: T }>('meta', key);
  return row ? row.value : null;
}

export async function setLocalMeta(key: string, value: unknown): Promise<void> {
  await storePut('meta', { key, value });
}

export async function listOutbox(): Promise<OutboxItem[]> {
  const items = await storeGetAll<OutboxItem>('outbox');
  return items.sort((a, b) => a.updatedAt - b.updatedAt);
}

export async function removeOutboxKeys(opKeys: string[]): Promise<void> {
  await storeDeleteMany('outbox', opKeys);
}

/** 仅移除时间戳未被更新的已推送 outbox 条目，避免覆盖同步期间的新修改。 */
export async function removePushedOutboxItems(pushed: OutboxItem[]): Promise<void> {
  if (pushed.length === 0) return;
  const current = await listOutbox();
  const currentMap = new Map(current.map(i => [i.opKey, i]));
  const toDelete: string[] = [];
  for (const item of pushed) {
    const latest = currentMap.get(item.opKey);
    if (latest && latest.updatedAt <= item.updatedAt) {
      toDelete.push(item.opKey);
    }
  }
  await removeOutboxKeys(toDelete);
}

export async function buildPushPayloadFromOutbox(items: OutboxItem[]): Promise<SyncPushPayload> {
  const payload: SyncPushPayload = {};
  for (const item of items) {
    if (item.kind === 'chart') {
      payload.charts ??= [];
      payload.charts.push(item.payload as ChartRecord);
    } else if (item.kind === 'sancai') {
      payload.sancai ??= [];
      payload.sancai.push(item.payload as SancaiRecord);
    } else if (item.kind === 'chat') {
      payload.chats ??= [];
      payload.chats.push(item.payload as ChatThreadRecord);
    } else if (item.kind === 'preference') {
      payload.preferences ??= [];
      payload.preferences.push(item.payload as PreferenceRecord);
    }
  }
  return payload;
}

// ─── Charts CRUD（无 10 条上限） ────────────────────────────

export async function listCharts(): Promise<ChartRecord[]> {
  const all = await storeGetAll<ChartRecord>('charts');
  return all
    .filter(c => c.deletedAt == null)
    .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
}

export async function saveChartRecord(
  form: BirthFormState,
  opts?: { queueOutbox?: boolean; now?: number },
): Promise<ChartRecord> {
  const chartKey = historyDedupKey(form);
  const existing = await storeGet<ChartRecord>('charts', chartKey);
  const baseNow = opts?.now ?? Date.now();
  const updatedAt = Math.max(baseNow, (existing?.updatedAt ?? 0) + 1);
  const record: ChartRecord = {
    chartKey,
    id: existing?.id || String(baseNow),
    label: buildChartLabel(form),
    form: { ...form },
    createdAt: existing?.createdAt ?? baseNow,
    updatedAt,
    deletedAt: null,
  };
  await storePut('charts', record);
  if (opts?.queueOutbox !== false) {
    await enqueueOutbox('chart', chartKey, record, record.updatedAt);
  }
  return record;
}

export async function softDeleteChart(
  chartKeyOrId: string,
  opts?: { queueOutbox?: boolean; now?: number },
): Promise<ChartRecord | null> {
  let existing = await storeGet<ChartRecord>('charts', chartKeyOrId);
  if (!existing) {
    const all = await storeGetAll<ChartRecord>('charts');
    existing = all.find(c => c.id === chartKeyOrId && c.deletedAt == null) ?? null;
  }
  if (!existing) return null;

  const baseNow = opts?.now ?? Date.now();
  const updatedAt = Math.max(baseNow, existing.updatedAt + 1);
  const tombstone: ChartRecord = {
    ...existing,
    updatedAt,
    deletedAt: updatedAt,
  };
  await storePut('charts', tombstone);
  if (opts?.queueOutbox !== false) {
    await enqueueOutbox('chart', tombstone.chartKey, tombstone, tombstone.updatedAt);
  }
  return tombstone;
}

// ─── Sancai CRUD ────────────────────────────────────────────

function hasSancaiData(data: SancaiInput): boolean {
  const hasHuman = Boolean(data.human && Object.values(data.human).some(Boolean));
  const hasGeo = Boolean(data.geo && Object.values(data.geo).some(Boolean));
  return hasHuman || hasGeo;
}

export async function getSancaiRecord(chartKey: string): Promise<SancaiRecord | null> {
  if (!chartKey || chartKey === 'empty') return null;
  const rec = await storeGet<SancaiRecord>('sancai', chartKey);
  if (!rec || rec.deletedAt != null) return null;
  return rec;
}

export async function saveSancaiRecord(
  chartKey: string,
  data: SancaiInput,
  opts?: { queueOutbox?: boolean; now?: number },
): Promise<SancaiRecord> {
  const existing = await storeGet<SancaiRecord>('sancai', chartKey);
  const baseNow = opts?.now ?? Date.now();
  const updatedAt = Math.max(baseNow, (existing?.updatedAt ?? 0) + 1);
  const isEmpty = !hasSancaiData(data);
  const record: SancaiRecord = {
    chartKey,
    data: isEmpty ? {} : data,
    updatedAt,
    deletedAt: isEmpty ? updatedAt : null,
  };
  await storePut('sancai', record);
  if (opts?.queueOutbox !== false) {
    await enqueueOutbox('sancai', chartKey, record, record.updatedAt);
  }
  return record;
}

// ─── Chats CRUD ─────────────────────────────────────────────

export async function getChatThreadRecord(chartKey: string): Promise<ChatThreadRecord | null> {
  if (!chartKey || chartKey === 'empty') return null;
  const rec = await storeGet<ChatThreadRecord>('chats', chartKey);
  if (!rec || rec.deletedAt != null) return null;
  return rec;
}

export async function saveChatThreadRecord(
  chartKey: string,
  messages: ChatMessageStored[],
  opts?: { queueOutbox?: boolean; now?: number },
): Promise<ChatThreadRecord> {
  const existing = await storeGet<ChatThreadRecord>('chats', chartKey);
  const baseNow = opts?.now ?? Date.now();
  const updatedAt = Math.max(baseNow, (existing?.updatedAt ?? 0) + 1);
  const record: ChatThreadRecord = {
    chartKey,
    messages,
    updatedAt,
    deletedAt: null,
  };
  await storePut('chats', record);
  if (opts?.queueOutbox !== false) {
    await enqueueOutbox('chat', chartKey, record, record.updatedAt);
  }
  return record;
}

export async function clearChatThreadRecord(
  chartKey: string,
  opts?: { queueOutbox?: boolean; now?: number },
): Promise<ChatThreadRecord> {
  const existing = await storeGet<ChatThreadRecord>('chats', chartKey);
  const baseNow = opts?.now ?? Date.now();
  const updatedAt = Math.max(baseNow, (existing?.updatedAt ?? 0) + 1);
  const record: ChatThreadRecord = {
    chartKey,
    messages: [],
    updatedAt,
    deletedAt: updatedAt,
  };
  await storePut('chats', record);
  if (opts?.queueOutbox !== false) {
    await enqueueOutbox('chat', chartKey, record, record.updatedAt);
  }
  return record;
}

// ─── Preferences CRUD ───────────────────────────────────────

export async function getPreferenceRecord(key: string): Promise<PreferenceRecord | null> {
  return await storeGet<PreferenceRecord>('preferences', key);
}

function mirrorThemeToLocalStorage(value: unknown): void {
  if (value !== 'light' && value !== 'dark') return;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('ziwei-theme', value);
  } catch {
    // ignore
  }
}

export async function savePreferenceRecord(
  key: string,
  value: unknown,
  opts?: { queueOutbox?: boolean; now?: number },
): Promise<PreferenceRecord> {
  const existing = await storeGet<PreferenceRecord>('preferences', key);
  const baseNow = opts?.now ?? Date.now();
  const updatedAt = Math.max(baseNow, (existing?.updatedAt ?? 0) + 1);
  const record: PreferenceRecord = { key, value, updatedAt };
  await storePut('preferences', record);
  if (key === 'theme') {
    mirrorThemeToLocalStorage(value);
  }
  if (opts?.queueOutbox !== false) {
    await enqueueOutbox('preference', key, record, record.updatedAt);
  }
  return record;
}

// ─── 服务端 Pull 增量合并（LWW + 保护未推送 outbox） ─────────

export async function applySyncPullToLocal(pull: SyncPullResponse): Promise<{
  themeUpdated: 'light' | 'dark' | null;
  changed: boolean;
}> {
  const outbox = await listOutbox();
  const outboxMap = new Map(outbox.map(i => [i.opKey, i]));
  let changed = false;
  let themeUpdated: 'light' | 'dark' | null = null;

  for (const incoming of pull.charts ?? []) {
    const pending = outboxMap.get(`chart:${incoming.chartKey}`);
    if (pending && pending.updatedAt >= incoming.updatedAt) continue;
    const existing = await storeGet<ChartRecord>('charts', incoming.chartKey);
    if (!existing || incoming.updatedAt > existing.updatedAt) {
      await storePut('charts', incoming);
      changed = true;
    }
  }

  for (const incoming of pull.sancai ?? []) {
    const pending = outboxMap.get(`sancai:${incoming.chartKey}`);
    if (pending && pending.updatedAt >= incoming.updatedAt) continue;
    const existing = await storeGet<SancaiRecord>('sancai', incoming.chartKey);
    if (!existing || incoming.updatedAt > existing.updatedAt) {
      await storePut('sancai', incoming);
      changed = true;
    }
  }

  for (const incoming of pull.chats ?? []) {
    const pending = outboxMap.get(`chat:${incoming.chartKey}`);
    if (pending && pending.updatedAt >= incoming.updatedAt) continue;
    const existing = await storeGet<ChatThreadRecord>('chats', incoming.chartKey);
    if (!existing || incoming.updatedAt > existing.updatedAt) {
      await storePut('chats', incoming);
      changed = true;
    }
  }

  for (const incoming of pull.preferences ?? []) {
    const pending = outboxMap.get(`preference:${incoming.key}`);
    if (pending && pending.updatedAt >= incoming.updatedAt) continue;
    const existing = await storeGet<PreferenceRecord>('preferences', incoming.key);
    if (!existing || incoming.updatedAt > existing.updatedAt) {
      await storePut('preferences', incoming);
      changed = true;
      if (incoming.key === 'theme' && (incoming.value === 'light' || incoming.value === 'dark')) {
        mirrorThemeToLocalStorage(incoming.value);
        themeUpdated = incoming.value;
      }
    }
  }

  return { themeUpdated, changed };
}

// ─── 典籍资料库本地存储与离线全文检索 ────────────────────────

function sortLibraryDocs(docs: LibraryDocFull[]): LibraryDocFull[] {
  const categoryOrder: Record<string, number> = {
    '教材与笔记': 0,
    '视频精读': 1,
    '校勘与规范': 2,
    '旧资料库': 3,
    '新增资料': 4,
  };
  return [...docs].sort((a, b) => {
    const ca = categoryOrder[a.category] ?? 99;
    const cb = categoryOrder[b.category] ?? 99;
    if (ca !== cb) return ca - cb;
    return a.title.localeCompare(b.title, 'zh-CN');
  });
}

export async function listLocalLibraryDocs(opts?: {
  includeDeleted?: boolean;
}): Promise<LibraryDocFull[]> {
  const all = await storeGetAll<LibraryDocFull>('library_docs');
  const active = opts?.includeDeleted ? all : all.filter(d => d.deletedAt == null);
  const sorted = sortLibraryDocs(active);
  libraryDocsMirror = sorted.filter(d => d.deletedAt == null);
  return sorted;
}

export async function getLocalLibraryDoc(docId: string): Promise<LibraryDocFull | null> {
  const doc = await storeGet<LibraryDocFull>('library_docs', docId);
  if (!doc || doc.deletedAt != null) return null;
  return doc;
}

/** 合并服务端清单与文本同步包至 IndexedDB（保留未变更文本的正文内容）。 */
export async function mergeLibraryBundle(
  bundleDocs: LibraryDocFull[],
  deletedIds: string[],
  manifestDocs?: LibraryDocMeta[],
): Promise<LibraryDocFull[]> {
  const existingAll = await storeGetAll<LibraryDocFull>('library_docs');
  const existingMap = new Map(existingAll.map(d => [d.docId, d]));

  const toPut = new Map<string, LibraryDocFull>();

  if (manifestDocs) {
    for (const meta of manifestDocs) {
      if (meta.deletedAt != null) continue;
      const prev = existingMap.get(meta.docId);
      const preservedContent =
        meta.isText && prev && prev.sha256 === meta.sha256 ? prev.contentMd : (prev?.contentMd ?? '');
      toPut.set(meta.docId, {
        ...meta,
        contentMd: meta.isText ? preservedContent : '',
      });
    }
  }

  for (const doc of bundleDocs) {
    toPut.set(doc.docId, doc);
  }

  if (toPut.size > 0) {
    await storePutMany('library_docs', Array.from(toPut.values()));
  }

  const deletedSet = new Set(deletedIds);
  if (manifestDocs) {
    const manifestIds = new Set(manifestDocs.filter(d => d.deletedAt == null).map(d => d.docId));
    for (const prev of existingAll) {
      if (!manifestIds.has(prev.docId)) {
        deletedSet.add(prev.docId);
      }
    }
  }
  if (deletedSet.size > 0) {
    await storeDeleteMany('library_docs', Array.from(deletedSet));
  }

  return await listLocalLibraryDocs();
}

export interface LibrarySearchResult {
  doc: LibraryDocFull;
  score: number;
  snippet: string;
}

function buildSnippetAround(text: string, idx: number, termLen: number): string {
  if (!text) return '';
  if (idx < 0) return text.slice(0, 160).replace(/\s+/g, ' ').trim();
  const start = Math.max(0, idx - 50);
  const end = Math.min(text.length, idx + Math.max(termLen, 10) + 110);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
}

/** 对给定典籍文档数组执行 100% 离线全文检索引擎评分与片段抽取。 */
export function searchLibraryDocs(
  docs: LibraryDocFull[],
  query: string,
  category?: string,
): LibrarySearchResult[] {
  const active = docs.filter(
    d => d.deletedAt == null && (!category || category === '全部' || d.category === category),
  );
  const trimmed = query.trim();
  if (!trimmed) {
    return active.map(doc => ({
      doc,
      score: 1,
      snippet: doc.excerpt || doc.contentMd.slice(0, 160).replace(/\s+/g, ' ').trim(),
    }));
  }

  const lowerPhrase = trimmed.toLowerCase();
  const terms = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map(t => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  );

  const results: LibrarySearchResult[] = [];

  for (const doc of active) {
    const titleLower = doc.title.toLowerCase();
    const pathLower = doc.relPath.toLowerCase();
    const excerptLower = doc.excerpt.toLowerCase();
    const contentLower = doc.contentMd.toLowerCase();

    let score = 0;
    let firstIdx = -1;
    let firstTermLen = trimmed.length;
    let matchedInContent = false;

    if (titleLower.includes(lowerPhrase)) score += 20;
    if (contentLower.includes(lowerPhrase)) {
      score += 12;
      firstIdx = contentLower.indexOf(lowerPhrase);
      matchedInContent = true;
    }

    let matchedTerms = 0;
    for (const term of terms) {
      let termHit = false;
      if (titleLower.includes(term)) {
        score += 10;
        termHit = true;
      }
      if (pathLower.includes(term)) {
        score += 4;
        termHit = true;
      }
      if (excerptLower.includes(term)) {
        score += 3;
        termHit = true;
      }
      if (contentLower) {
        let pos = contentLower.indexOf(term);
        let hits = 0;
        while (pos !== -1 && hits < 12) {
          if (firstIdx === -1 || pos < firstIdx) {
            firstIdx = pos;
            firstTermLen = term.length;
            matchedInContent = true;
          }
          hits++;
          pos = contentLower.indexOf(term, pos + term.length);
        }
        if (hits > 0) {
          score += hits * 1.5;
          termHit = true;
        }
      }
      if (termHit) matchedTerms++;
    }

    if (score <= 0) continue;
    // 多关键词全部命中给予加成
    if (terms.length > 1 && matchedTerms === terms.length) {
      score += 8;
    }

    const snippet = matchedInContent
      ? buildSnippetAround(doc.contentMd, firstIdx, firstTermLen)
      : doc.excerpt || buildSnippetAround(doc.contentMd, -1, 0);

    results.push({ doc, score, snippet });
  }

  return results.sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title, 'zh-CN'));
}

/** 同步签名离线全文检索：检索已加载到本地镜像的全部典籍文本与元数据。 */
export function searchLocalLibrary(
  query: string,
  category?: string,
): LibrarySearchResult[] {
  return searchLibraryDocs(libraryDocsMirror, query, category);
}
