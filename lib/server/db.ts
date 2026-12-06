import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ChartRecord,
  ChatThreadRecord,
  LibraryDocFull,
  PreferenceRecord,
  SancaiRecord,
  SyncPullResponse,
  SyncPushPayload,
  SyncPushResponse,
} from '@/lib/sync/types';

interface DbCacheState {
  db: DatabaseSync | null;
  dbPath: string | null;
}

const GLOBAL_DB_KEY = '__ziweiSqliteDbState';

function getCacheState(): DbCacheState {
  const g = globalThis as Record<string, unknown>;
  let state = g[GLOBAL_DB_KEY] as DbCacheState | undefined;
  if (!state) {
    state = { db: null, dbPath: null };
    g[GLOBAL_DB_KEY] = state;
  }
  return state;
}

function resolveDbPath(customPath?: string): string {
  const raw = customPath ?? (process.env.ZIWEI_DB_PATH?.trim() || path.join(process.cwd(), 'data', 'ziwei.db'));
  return raw === ':memory:' ? ':memory:' : path.resolve(raw);
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS charts (
      chart_key TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      label TEXT NOT NULL,
      form_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_charts_updated_at ON charts (updated_at);

    CREATE TABLE IF NOT EXISTS sancai_profiles (
      chart_key TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sancai_updated_at ON sancai_profiles (updated_at);

    CREATE TABLE IF NOT EXISTS chat_threads (
      chart_key TEXT PRIMARY KEY,
      messages_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_chats_updated_at ON chat_threads (updated_at);

    CREATE TABLE IF NOT EXISTS preferences (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_preferences_updated_at ON preferences (updated_at);

    CREATE TABLE IF NOT EXISTS library_docs (
      doc_id TEXT PRIMARY KEY,
      rel_path TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      ext TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      mtime_ms INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      is_text INTEGER NOT NULL,
      content_md TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_library_docs_updated_at ON library_docs (updated_at);
  `);
}

function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) {
    return fn();
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 忽略回滚二次异常
    }
    throw err;
  }
}

/** 关闭缓存中的 SQLite 连接（供测试切换数据库路径时使用） */
export function closeDbForTesting(): void {
  const state = getCacheState();
  if (state.db) {
    try {
      if (state.db.isOpen) {
        state.db.close();
      }
    } finally {
      state.db = null;
      state.dbPath = null;
    }
  }
}

/** 获取单例 SQLite 连接并自动建库与建表 */
export function getDb(customPath?: string): DatabaseSync {
  const targetPath = resolveDbPath(customPath);
  const state = getCacheState();

  if (state.db && state.db.isOpen && state.dbPath === targetPath) {
    return state.db;
  }

  if (state.db) {
    closeDbForTesting();
  }

  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  initSchema(db);
  state.db = db;
  state.dbPath = targetPath;
  return db;
}

/** 读取 app_meta 元数据 */
export function getMeta(key: string): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT value FROM app_meta WHERE key = ?')
    .get<{ value: string }>(key);
  return row ? String(row.value) : null;
}

/** 写入或更新 app_meta 元数据 */
export function setMeta(key: string, value: string): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO app_meta (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `).run(key, value, Date.now());
}

/** 读取资料库版本号，默认 0 */
export function getLibraryVersion(): number {
  const raw = getMeta('library_version');
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/** 原子递增资料库版本号并返回新值 */
export function bumpLibraryVersion(): number {
  const db = getDb();
  return withTransaction(db, () => {
    const row = db
      .prepare("SELECT value FROM app_meta WHERE key = 'library_version'")
      .get<{ value: string }>();
    const current = row ? Number.parseInt(String(row.value), 10) : 0;
    const next = (Number.isFinite(current) && current >= 0 ? current : 0) + 1;
    db.prepare(`
      INSERT INTO app_meta (key, value, updated_at)
      VALUES ('library_version', ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `).run(String(next), Date.now());
    return next;
  });
}

interface ChartRow {
  chart_key: string;
  id: string;
  label: string;
  form_json: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface SancaiRow {
  chart_key: string;
  data_json: string;
  updated_at: number;
  deleted_at: number | null;
}

interface ChatRow {
  chart_key: string;
  messages_json: string;
  updated_at: number;
  deleted_at: number | null;
}

interface PreferenceRow {
  key: string;
  value_json: string;
  updated_at: number;
}

interface LibraryDocRow {
  doc_id: string;
  rel_path: string;
  category: string;
  title: string;
  ext: string;
  size_bytes: number;
  mtime_ms: number;
  sha256: string;
  is_text: number;
  content_md: string;
  excerpt: string;
  updated_at: number;
  deleted_at: number | null;
}

function mapLibraryDocRow(row: LibraryDocRow): LibraryDocFull {
  return {
    docId: String(row.doc_id),
    relPath: String(row.rel_path),
    category: String(row.category),
    title: String(row.title),
    ext: String(row.ext),
    sizeBytes: Number(row.size_bytes),
    mtimeMs: Number(row.mtime_ms),
    sha256: String(row.sha256),
    isText: Number(row.is_text) === 1,
    contentMd: String(row.content_md),
    excerpt: String(row.excerpt),
    updatedAt: Number(row.updated_at),
    deletedAt: row.deleted_at == null ? null : Number(row.deleted_at),
  };
}

/** 按时间戳增量拉取同步变更（since <= 0 时返回全量记录，含软删除墓碑） */
export function pullChanges(since: number): SyncPullResponse {
  const db = getDb();
  const isDelta = Number.isFinite(since) && since > 0;

  const chartRows = isDelta
    ? db
        .prepare(
          'SELECT chart_key, id, label, form_json, created_at, updated_at, deleted_at FROM charts WHERE updated_at > ? ORDER BY updated_at ASC, chart_key ASC',
        )
        .all<ChartRow>(since)
    : db
        .prepare(
          'SELECT chart_key, id, label, form_json, created_at, updated_at, deleted_at FROM charts ORDER BY updated_at ASC, chart_key ASC',
        )
        .all<ChartRow>();

  const sancaiRows = isDelta
    ? db
        .prepare(
          'SELECT chart_key, data_json, updated_at, deleted_at FROM sancai_profiles WHERE updated_at > ? ORDER BY updated_at ASC, chart_key ASC',
        )
        .all<SancaiRow>(since)
    : db
        .prepare(
          'SELECT chart_key, data_json, updated_at, deleted_at FROM sancai_profiles ORDER BY updated_at ASC, chart_key ASC',
        )
        .all<SancaiRow>();

  const chatRows = isDelta
    ? db
        .prepare(
          'SELECT chart_key, messages_json, updated_at, deleted_at FROM chat_threads WHERE updated_at > ? ORDER BY updated_at ASC, chart_key ASC',
        )
        .all<ChatRow>(since)
    : db
        .prepare(
          'SELECT chart_key, messages_json, updated_at, deleted_at FROM chat_threads ORDER BY updated_at ASC, chart_key ASC',
        )
        .all<ChatRow>();

  const prefRows = isDelta
    ? db
        .prepare(
          'SELECT key, value_json, updated_at FROM preferences WHERE updated_at > ? ORDER BY updated_at ASC, key ASC',
        )
        .all<PreferenceRow>(since)
    : db
        .prepare('SELECT key, value_json, updated_at FROM preferences ORDER BY updated_at ASC, key ASC')
        .all<PreferenceRow>();

  const charts: ChartRecord[] = chartRows.map(row => ({
    chartKey: String(row.chart_key),
    id: String(row.id),
    label: String(row.label),
    form: JSON.parse(String(row.form_json)),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    deletedAt: row.deleted_at == null ? null : Number(row.deleted_at),
  }));

  const sancai: SancaiRecord[] = sancaiRows.map(row => ({
    chartKey: String(row.chart_key),
    data: JSON.parse(String(row.data_json)),
    updatedAt: Number(row.updated_at),
    deletedAt: row.deleted_at == null ? null : Number(row.deleted_at),
  }));

  const chats: ChatThreadRecord[] = chatRows.map(row => ({
    chartKey: String(row.chart_key),
    messages: JSON.parse(String(row.messages_json)),
    updatedAt: Number(row.updated_at),
    deletedAt: row.deleted_at == null ? null : Number(row.deleted_at),
  }));

  const preferences: PreferenceRecord[] = prefRows.map(row => ({
    key: String(row.key),
    value: JSON.parse(String(row.value_json)),
    updatedAt: Number(row.updated_at),
  }));

  return {
    serverTime: Date.now(),
    libraryVersion: getLibraryVersion(),
    charts,
    sancai,
    chats,
    preferences,
  };
}

/** 事务内执行 LWW 增量推送（incoming.updatedAt >= existing.updated_at 时写入，保留软删除墓碑） */
export function pushChanges(payload: SyncPushPayload): SyncPushResponse {
  const db = getDb();

  const accepted = withTransaction(db, () => {
    let chartsAccepted = 0;
    let sancaiAccepted = 0;
    let chatsAccepted = 0;
    let preferencesAccepted = 0;

    if (payload.charts?.length) {
      const stmt = db.prepare(`
        INSERT INTO charts (chart_key, id, label, form_json, created_at, updated_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(chart_key) DO UPDATE SET
          id = excluded.id,
          label = excluded.label,
          form_json = excluded.form_json,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
        WHERE excluded.updated_at >= charts.updated_at
      `);
      for (const item of payload.charts) {
        const res = stmt.run(
          item.chartKey,
          item.id,
          item.label,
          JSON.stringify(item.form),
          item.createdAt,
          item.updatedAt,
          item.deletedAt ?? null,
        );
        if (Number(res.changes) > 0) chartsAccepted += 1;
      }
    }

    if (payload.sancai?.length) {
      const stmt = db.prepare(`
        INSERT INTO sancai_profiles (chart_key, data_json, updated_at, deleted_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(chart_key) DO UPDATE SET
          data_json = excluded.data_json,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
        WHERE excluded.updated_at >= sancai_profiles.updated_at
      `);
      for (const item of payload.sancai) {
        const res = stmt.run(
          item.chartKey,
          JSON.stringify(item.data),
          item.updatedAt,
          item.deletedAt ?? null,
        );
        if (Number(res.changes) > 0) sancaiAccepted += 1;
      }
    }

    if (payload.chats?.length) {
      const stmt = db.prepare(`
        INSERT INTO chat_threads (chart_key, messages_json, updated_at, deleted_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(chart_key) DO UPDATE SET
          messages_json = excluded.messages_json,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
        WHERE excluded.updated_at >= chat_threads.updated_at
      `);
      for (const item of payload.chats) {
        const res = stmt.run(
          item.chartKey,
          JSON.stringify(item.messages),
          item.updatedAt,
          item.deletedAt ?? null,
        );
        if (Number(res.changes) > 0) chatsAccepted += 1;
      }
    }

    if (payload.preferences?.length) {
      const stmt = db.prepare(`
        INSERT INTO preferences (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at
        WHERE excluded.updated_at >= preferences.updated_at
      `);
      for (const item of payload.preferences) {
        const res = stmt.run(
          item.key,
          JSON.stringify(item.value === undefined ? null : item.value),
          item.updatedAt,
        );
        if (Number(res.changes) > 0) preferencesAccepted += 1;
      }
    }

    return {
      charts: chartsAccepted,
      sancai: sancaiAccepted,
      chats: chatsAccepted,
      preferences: preferencesAccepted,
    };
  });

  return {
    serverTime: Date.now(),
    accepted,
  };
}

/** 统计当前有效命盘、文本典籍与附件数量 */
export function getDbCounts(): { charts: number; libraryText: number; libraryAttachments: number } {
  const db = getDb();
  const chartsRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM charts WHERE deleted_at IS NULL')
    .get<{ cnt: number }>();
  const textRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM library_docs WHERE deleted_at IS NULL AND is_text = 1')
    .get<{ cnt: number }>();
  const attachRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM library_docs WHERE deleted_at IS NULL AND is_text = 0')
    .get<{ cnt: number }>();

  return {
    charts: Number(chartsRow?.cnt ?? 0),
    libraryText: Number(textRow?.cnt ?? 0),
    libraryAttachments: Number(attachRow?.cnt ?? 0),
  };
}

/** 按条件列出资料库文档（支持包含已删除、省略正文、增量时间戳） */
export function listLibraryDocs(opts?: {
  includeDeleted?: boolean;
  includeContent?: boolean;
  since?: number;
}): LibraryDocFull[] {
  const db = getDb();
  const includeDeleted = opts?.includeDeleted === true;
  const includeContent = opts?.includeContent !== false;
  const hasSince = typeof opts?.since === 'number' && Number.isFinite(opts.since) && opts.since > 0;

  const conditions: string[] = [];
  const params: number[] = [];

  if (!includeDeleted) {
    conditions.push('deleted_at IS NULL');
  }
  if (hasSince && opts?.since !== undefined) {
    conditions.push('updated_at > ?');
    params.push(opts.since);
  }

  const contentCol = includeContent ? 'content_md' : "'' AS content_md";
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT doc_id, rel_path, category, title, ext, size_bytes, mtime_ms, sha256,
           is_text, ${contentCol}, excerpt, updated_at, deleted_at
    FROM library_docs
    ${whereClause}
    ORDER BY category ASC, rel_path ASC
  `;

  const rows = db.prepare(sql).all<LibraryDocRow>(...params);
  return rows.map(mapLibraryDocRow);
}

/** 根据 docId 查询有效资料库文档 */
export function getLibraryDocById(docId: string): LibraryDocFull | null {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT doc_id, rel_path, category, title, ext, size_bytes, mtime_ms, sha256,
             is_text, content_md, excerpt, updated_at, deleted_at
      FROM library_docs
      WHERE doc_id = ? AND deleted_at IS NULL
    `)
    .get<LibraryDocRow>(docId);
  return row ? mapLibraryDocRow(row) : null;
}

/** 批量写入或更新资料库文档记录 */
export function upsertLibraryDocs(docs: LibraryDocFull[]): void {
  if (!docs.length) return;
  const db = getDb();
  withTransaction(db, () => {
    const stmt = db.prepare(`
      INSERT INTO library_docs (
        doc_id, rel_path, category, title, ext, size_bytes, mtime_ms, sha256,
        is_text, content_md, excerpt, updated_at, deleted_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(doc_id) DO UPDATE SET
        rel_path = excluded.rel_path,
        category = excluded.category,
        title = excluded.title,
        ext = excluded.ext,
        size_bytes = excluded.size_bytes,
        mtime_ms = excluded.mtime_ms,
        sha256 = excluded.sha256,
        is_text = excluded.is_text,
        content_md = excluded.content_md,
        excerpt = excluded.excerpt,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `);
    for (const doc of docs) {
      stmt.run(
        doc.docId,
        doc.relPath,
        doc.category,
        doc.title,
        doc.ext,
        doc.sizeBytes,
        doc.mtimeMs,
        doc.sha256,
        doc.isText ? 1 : 0,
        doc.contentMd,
        doc.excerpt,
        doc.updatedAt,
        doc.deletedAt ?? null,
      );
    }
  });
}

/** 批量软删除资料库文档，同步推进 updated_at 以支持增量拉取 deletedIds */
export function markLibraryDocsDeleted(docIds: string[], deletedAt: number): void {
  if (!docIds.length) return;
  const db = getDb();
  withTransaction(db, () => {
    const stmt = db.prepare(`
      UPDATE library_docs
      SET deleted_at = ?, updated_at = ?
      WHERE doc_id = ?
    `);
    for (const docId of docIds) {
      stmt.run(deletedAt, deletedAt, docId);
    }
  });
}
