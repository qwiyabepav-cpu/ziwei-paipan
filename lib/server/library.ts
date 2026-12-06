import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { StoredLibraryChunk } from '@/lib/server/db';
import type {
  LibraryBundleResponse,
  LibraryDocFull,
  LibraryDocMeta,
  LibraryManifestResponse,
  LibraryScanResponse,
} from '@/lib/sync/types';
import { BRANCHES } from '@/lib/ziwei/constants';
import {
  FastInvertedIndex,
  FastLruCache,
  LIBRARY_BIGRAM_CLEAN_RE,
  bigramHashSimilarity,
  computeChartFingerprint,
  extractBigramHashes,
} from '@/lib/ziwei/fast-search';
import { detectPatterns } from '@/lib/ziwei/patterns';
import type { ZiweiChart } from '@/lib/ziwei/types';

/** Contract subset of `@/lib/server/db` used by the library engine. */
export interface LibraryDbAdapter {
  getLibraryVersion(): number;
  bumpLibraryVersion(): number;
  listLibraryDocs(opts?: {
    includeDeleted?: boolean;
    includeContent?: boolean;
    since?: number;
  }): LibraryDocFull[];
  getLibraryDocById(docId: string): LibraryDocFull | null;
  upsertLibraryDocs(docs: LibraryDocFull[]): void;
  markLibraryDocsDeleted(docIds: string[], deletedAt: number): void;
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
  getActiveDbPath?(): string;
  hasLibraryChunks?(): boolean;
  replaceLibraryChunksForDoc?(docId: string, chunks: StoredLibraryChunk[]): void;
  deleteLibraryChunksByDocIds?(docIds: string[]): void;
  listAllLibraryChunks?(): StoredLibraryChunk[];
  searchLibraryChunksFts?(matchExpr: string, limit?: number): string[];
}

/** Contract subset of `@/lib/server/events` used by the library engine. */
export interface LibraryEventsAdapter {
  emitSyncEvent(event: 'sync-updated' | 'library-updated', data?: Record<string, unknown>): void;
}

export interface DynamicLibrarySnippet {
  docId: string;
  title: string;
  category: string;
  relPath: string;
  snippet: string;
  heading?: string;
}

export interface LibraryTextChunk {
  heading: string;
  text: string;
  isTableHeavy: boolean;
}

export interface LibraryScanOptions {
  force?: boolean;
  rootDir?: string;
  now?: number;
  db?: LibraryDbAdapter;
  events?: LibraryEventsAdapter;
}

export interface DirectoryScanOptions {
  existingByRelPath?: Map<string, LibraryDocMeta>;
  now?: number;
  force?: boolean;
}

const TEXT_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);
const ATTACHMENT_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
  '.zip',
]);

const IGNORED_FILENAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const IGNORED_DIR_NAMES = new Set(['node_modules', '__pycache__', '.git']);

const WATCHER_DEBOUNCE_MS = 2000;
const LAST_SCAN_META_KEY = 'last_library_scan_at';

interface WatcherGlobalState {
  watchers: fs.FSWatcher[];
  timer: ReturnType<typeof setTimeout> | null;
  rootDir: string | null;
}

const GLOBAL_WATCHER_KEY = '__ziweiLibraryWatcherState';

function getWatcherGlobalState(): WatcherGlobalState {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_WATCHER_KEY]) {
    g[GLOBAL_WATCHER_KEY] = { watchers: [], timer: null, rootDir: null } satisfies WatcherGlobalState;
  }
  return g[GLOBAL_WATCHER_KEY] as WatcherGlobalState;
}

function getDefaultDb(): LibraryDbAdapter {
  // In Next.js Webpack bundles, static `require('./db')` is resolved & bundled at build time.
  // Under native Node ESM (`tsx`), `require` is undefined, so fall back to `createRequire`.
  if (typeof require === 'function') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./db') as LibraryDbAdapter;
  }
  const req = createRequire(import.meta.url);
  return req('./db') as LibraryDbAdapter;
}

function getDefaultEvents(): LibraryEventsAdapter {
  if (typeof require === 'function') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./events') as LibraryEventsAdapter;
  }
  const req = createRequire(import.meta.url);
  return req('./events') as LibraryEventsAdapter;
}

/** Converts a filesystem path into a normalized POSIX relative path. */
function toPosixRelPath(rootDir: string, absPath: string): string {
  return path.relative(rootDir, absPath).split(path.sep).join('/');
}

/** Categorizes a scanned library document by its relative path inside `docs/`. */
export function categorizeLibraryPath(relPath: string): string {
  const norm = relPath.split(path.sep).join('/');
  if (norm === 'docs/排盘口径.md' || norm.includes('/05_安斗君诀') || norm.startsWith('docs/命理资料/05_安斗君诀')) {
    return '校勘与规范';
  }
  if (
    norm.includes('/01_你提供的教材/') ||
    norm.startsWith('01_你提供的教材/') ||
    norm.includes('/08_古籍原文与三纪精要/') ||
    norm.startsWith('08_古籍原文与三纪精要/') ||
    (norm.includes('/09_统一转译资料库/') &&
      (norm.includes('/天纪笔记/') || norm.includes('天机道') || norm.includes('天纪') || norm.includes('六神')))
  ) {
    return '教材与笔记';
  }
  if (
    norm.includes('/04_倪海厦天纪视频精读/') ||
    norm.startsWith('04_倪海厦天纪视频精读/') ||
    norm.includes('/06_天纪逐讲原话/') ||
    norm.startsWith('06_天纪逐讲原话/') ||
    norm.includes('/07_三家合并精读终版/') ||
    norm.startsWith('07_三家合并精读终版/')
  ) {
    return '视频精读';
  }
  if (
    norm.includes('/02_旧命理资料库/') ||
    norm.startsWith('02_旧命理资料库/') ||
    norm.includes('/09_统一转译资料库/') ||
    norm.startsWith('09_统一转译资料库/')
  ) {
    return '旧资料库';
  }
  return '新增资料';
}

/** Generates a deterministic 16-hex-char URL-safe document ID from the relative path. */
export function buildLibraryDocId(relPath: string): string {
  const norm = relPath.split(path.sep).join('/');
  return crypto.createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 16);
}

/** Checks whether a relative path inside `docs/命理资料/` should be excluded from scanning. */
function shouldSkipRelPath(relPath: string): boolean {
  const norm = relPath.split(path.sep).join('/');
  const segments = norm.split('/');
  for (const seg of segments) {
    if (!seg) continue;
    if (seg.startsWith('.') || IGNORED_DIR_NAMES.has(seg) || IGNORED_FILENAMES.has(seg)) {
      return true;
    }
  }
  if (norm.includes('04_倪海厦天纪视频精读/ziwei-doushu上游独有源码')) {
    return true;
  }
  if (norm.includes('02_旧命理资料库/data')) {
    return true;
  }
  // Skip raw chart SVG/JSON extraction artifacts under 康奈尔笔记/P**/图/
  if (norm.includes('04_倪海厦天纪视频精读/康奈尔笔记/') && segments.includes('图')) {
    return true;
  }
  return false;
}

/** Decodes text buffers cleanly with UTF-8 primary and GB18030 fallback for legacy `.txt` books. */
function decodeTextBuffer(buf: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('gb18030').decode(buf);
  }
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

/** Computes SHA-256 hex digest via streaming chunks so large attachments do not bloat V8 memory. */
function computeFileSha256(absPath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(absPath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function formatHumanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Extracts clean document title and ~160-char plain-text excerpt from markdown/text content. */
export function extractDocTitleAndExcerpt(content: string, fallbackStem: string): {
  title: string;
  excerpt: string;
} {
  const h1Match = content.match(/^\s*#\s+(.+?)\s*#*\s*$/m);
  let title = h1Match ? h1Match[1].trim() : '';
  if (!title) {
    const bookMatch = content.match(/书籍名称：\s*《([^》]+)》/);
    if (bookMatch?.[1]) {
      title = bookMatch[1].trim();
    }
  }
  if (!title) {
    title = fallbackStem;
  }

  const lines = content.split('\n');
  const bodyPieces: string[] = [];
  let charCount = 0;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^#\s+/.test(trimmed)) continue; // skip the main H1 title
    if (/^\[?\s*本?书籍由.+整理/.test(trimmed)) continue;
    if (/^\|[\s:-]+\|$/.test(trimmed)) continue;

    const cleaned = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned || cleaned === '---') continue;
    bodyPieces.push(cleaned);
    charCount += cleaned.length + 1;
    if (charCount >= 220) break;
  }

  const joined = bodyPieces.join(' ').trim();
  const excerpt = joined.length > 160 ? `${joined.slice(0, 160).trim()}…` : joined;
  return { title, excerpt };
}

/**
 * Verifies whether `targetPath` sits strictly inside one of `allowedRoots`.
 * Resolves realpaths when files exist on disk to prevent symlink escapes, and blocks
 * null-byte, `..`, and sibling-prefix traversal attacks.
 */
export function isPathWithinRoots(
  targetPath: string,
  allowedRoots: string[],
  opts?: { resolveRealpath?: boolean }
): boolean {
  if (!targetPath || targetPath.includes('\0') || allowedRoots.length === 0) {
    return false;
  }

  const useRealpath = opts?.resolveRealpath !== false;
  let resolvedTarget = path.resolve(targetPath);
  if (useRealpath && fs.existsSync(resolvedTarget)) {
    try {
      resolvedTarget = fs.realpathSync(resolvedTarget);
    } catch {
      return false;
    }
  }

  for (const root of allowedRoots) {
    if (!root || root.includes('\0')) continue;
    let resolvedRoot = path.resolve(root);
    let rootIsFile = false;
    if (useRealpath && fs.existsSync(resolvedRoot)) {
      try {
        const stat = fs.statSync(resolvedRoot);
        rootIsFile = stat.isFile();
        resolvedRoot = fs.realpathSync(resolvedRoot);
      } catch {
        continue;
      }
    }

    const rel = path.relative(resolvedRoot, resolvedTarget);
    if (rootIsFile) {
      if (rel === '') return true;
      continue;
    }

    if (rel === '') {
      // Exact match on an allowed root file/path when root didn't exist on disk during pure check
      if (!useRealpath || !fs.existsSync(resolvedRoot)) return true;
      continue;
    }

    if (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) {
      return true;
    }
  }

  return false;
}

function getAllowedDocRoots(rootDir: string): { materialsRoot: string; specFile: string; roots: string[] } {
  const materialsRoot = path.resolve(rootDir, 'docs', '命理资料');
  const specFile = path.resolve(rootDir, 'docs', '排盘口径.md');
  return { materialsRoot, specFile, roots: [materialsRoot, specFile] };
}

interface DiscoveredFile {
  absPath: string;
  relPath: string;
  ext: string;
  isText: boolean;
  category: string;
  docId: string;
  sizeBytes: number;
  mtimeMs: number;
}

function discoverLibraryFiles(rootDir: string): DiscoveredFile[] {
  const { materialsRoot, specFile, roots } = getAllowedDocRoots(rootDir);
  const discovered: DiscoveredFile[] = [];

  const maybeAddFile = (absPath: string) => {
    const relPath = toPosixRelPath(rootDir, absPath);
    if (shouldSkipRelPath(relPath)) return;
    if (!isPathWithinRoots(absPath, roots, { resolveRealpath: true })) return;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(absPath);
    } catch {
      return;
    }
    if (!stat.isFile()) return;

    const ext = path.extname(absPath).toLowerCase();
    const isText = TEXT_EXTENSIONS.has(ext);
    const isAttachment = ATTACHMENT_EXTENSIONS.has(ext);
    if (!isText && !isAttachment) return;

    discovered.push({
      absPath,
      relPath,
      ext,
      isText,
      category: categorizeLibraryPath(relPath),
      docId: buildLibraryDocId(relPath),
      sizeBytes: stat.size,
      mtimeMs: Math.floor(stat.mtimeMs),
    });
  };

  if (fs.existsSync(specFile)) {
    maybeAddFile(specFile);
  }

  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || IGNORED_DIR_NAMES.has(entry.name) || IGNORED_FILENAMES.has(entry.name)) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      const relPath = toPosixRelPath(rootDir, fullPath);
      if (shouldSkipRelPath(relPath)) continue;

      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        if (isPathWithinRoots(fullPath, [materialsRoot], { resolveRealpath: true })) {
          walk(fullPath);
        }
      } else if (stat.isFile()) {
        maybeAddFile(fullPath);
      }
    }
  };

  if (fs.existsSync(materialsRoot)) {
    walk(materialsRoot);
  }

  discovered.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return discovered;
}

function buildRecordFromDiscovered(file: DiscoveredFile, now: number): LibraryDocFull {
  const stem = path.basename(file.relPath, file.ext);
  if (file.isText) {
    const buf = fs.readFileSync(file.absPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const contentMd = decodeTextBuffer(buf);
    const { title, excerpt } = extractDocTitleAndExcerpt(contentMd, stem);
    return {
      docId: file.docId,
      relPath: file.relPath,
      category: file.category,
      title,
      ext: file.ext,
      sizeBytes: file.sizeBytes,
      mtimeMs: file.mtimeMs,
      sha256,
      isText: true,
      contentMd,
      excerpt,
      updatedAt: now,
      deletedAt: null,
    };
  }

  const sha256 = computeFileSha256(file.absPath);
  const extUpper = file.ext.replace(/^\./, '').toUpperCase();
  const excerpt = `${extUpper} 附件 · ${formatHumanSize(file.sizeBytes)}`;
  const parentName = path.basename(path.dirname(file.relPath));
  const title = /^\d+$/.test(stem) && parentName ? `${parentName} · ${stem}` : stem;
  return {
    docId: file.docId,
    relPath: file.relPath,
    category: file.category,
    title,
    ext: file.ext,
    sizeBytes: file.sizeBytes,
    mtimeMs: file.mtimeMs,
    sha256,
    isText: false,
    contentMd: '',
    excerpt,
    updatedAt: now,
    deletedAt: null,
  };
}

/**
 * Pure directory scanner: scans `docs/命理资料/` and `docs/排盘口径.md` under `rootDir`
 * into normalized `LibraryDocFull` records without touching SQLite.
 */
export function scanDirectoryToRecords(
  rootDir = process.cwd(),
  opts?: DirectoryScanOptions
): LibraryDocFull[] {
  const now = opts?.now ?? Date.now();
  const force = opts?.force ?? false;
  const existingByRelPath = opts?.existingByRelPath;
  const files = discoverLibraryFiles(rootDir);
  const records: LibraryDocFull[] = [];

  for (const file of files) {
    const existing = existingByRelPath?.get(file.relPath);
    if (
      !force &&
      existing &&
      existing.deletedAt === null &&
      existing.mtimeMs === file.mtimeMs &&
      existing.sizeBytes === file.sizeBytes &&
      existing.category === file.category
    ) {
      records.push({
        ...existing,
        contentMd: '',
      });
      continue;
    }
    records.push(buildRecordFromDiscovered(file, now));
  }

  return records;
}

/**
 * Incrementally scans `docs/命理资料/` and `docs/排盘口径.md`, skipping re-reads/hashes
 * for unchanged files, soft-deleting removed files, and bumping `libraryVersion` on changes.
 */
export function ensureLibraryScanned(opts?: LibraryScanOptions): LibraryScanResponse {
  const rootDir = opts?.rootDir ?? process.cwd();
  const db = opts?.db ?? getDefaultDb();
  const events = opts?.events ?? getDefaultEvents();
  const force = opts?.force ?? false;
  const now = opts?.now ?? Date.now();

  const existingDocs = db.listLibraryDocs({ includeDeleted: true, includeContent: false });
  const existingByRelPath = new Map<string, LibraryDocFull>(
    existingDocs.map(doc => [doc.relPath, doc])
  );

  const discovered = discoverLibraryFiles(rootDir);
  const seenDocIds = new Set<string>();
  const toUpsert: LibraryDocFull[] = [];

  let added = 0;
  let updated = 0;

  for (const file of discovered) {
    seenDocIds.add(file.docId);
    const existing = existingByRelPath.get(file.relPath);

    if (
      !force &&
      existing &&
      existing.deletedAt === null &&
      existing.mtimeMs === file.mtimeMs &&
      existing.sizeBytes === file.sizeBytes &&
      existing.category === file.category
    ) {
      continue;
    }

    const record = buildRecordFromDiscovered(file, now);

    if (!existing) {
      added += 1;
      toUpsert.push(record);
    } else if (existing.deletedAt !== null) {
      added += 1;
      toUpsert.push(record);
    } else if (
      existing.sha256 !== record.sha256 ||
      existing.title !== record.title ||
      existing.category !== record.category ||
      existing.excerpt !== record.excerpt
    ) {
      updated += 1;
      toUpsert.push(record);
    } else if (existing.mtimeMs !== record.mtimeMs || existing.sizeBytes !== record.sizeBytes) {
      // Metadata/mtime refreshed without content change: persist new stat without bumping version
      toUpsert.push({
        ...record,
        updatedAt: existing.updatedAt,
      });
    }
  }

  if (toUpsert.length > 0) {
    db.upsertLibraryDocs(toUpsert);
    if (db.replaceLibraryChunksForDoc) {
      for (const doc of toUpsert) {
        if (doc.isText && doc.deletedAt === null && doc.contentMd) {
          db.replaceLibraryChunksForDoc(doc.docId, buildStoredChunksForDoc(doc));
        } else {
          db.replaceLibraryChunksForDoc(doc.docId, []);
        }
      }
      invalidateChunkCache();
    }
  }

  const deletedIds: string[] = [];
  for (const existing of existingDocs) {
    if (existing.deletedAt === null && !seenDocIds.has(existing.docId)) {
      deletedIds.push(existing.docId);
    }
  }

  const deleted = deletedIds.length;
  if (deleted > 0) {
    db.markLibraryDocsDeleted(deletedIds, now);
    db.deleteLibraryChunksByDocIds?.(deletedIds);
    invalidateChunkCache();
  }

  let libraryVersion = db.getLibraryVersion();
  if (added + updated + deleted > 0) {
    libraryVersion = db.bumpLibraryVersion();
    events.emitSyncEvent('library-updated', { libraryVersion });
  }

  // 若旧数据库里已有文档但尚无预切块（升级冷启动），自动补齐预切块索引
  ensureChunksBackfilled(db);

  db.setMeta(LAST_SCAN_META_KEY, String(now));

  return {
    libraryVersion,
    added,
    updated,
    deleted,
    total: discovered.length,
  };
}

/** Starts a singleton debounced filesystem watcher on `docs/命理资料/` and `docs/排盘口径.md`. */
export function startLibraryWatcher(
  rootDir = process.cwd(),
  opts?: { db?: LibraryDbAdapter; events?: LibraryEventsAdapter }
): void {
  const state = getWatcherGlobalState();
  const resolvedRoot = path.resolve(rootDir);
  if (state.watchers.length > 0 && state.rootDir === resolvedRoot) {
    return;
  }

  if (state.watchers.length > 0) {
    stopLibraryWatcher();
  }

  const { materialsRoot, specFile } = getAllowedDocRoots(resolvedRoot);
  const triggerDebouncedScan = (filename?: string | Buffer | null) => {
    if (filename) {
      const nameStr = filename.toString().split(path.sep).join('/');
      if (shouldSkipRelPath(nameStr)) return;
    }
    if (state.timer) {
      clearTimeout(state.timer);
    }
    state.timer = setTimeout(() => {
      state.timer = null;
      try {
        ensureLibraryScanned({
          force: true,
          rootDir: resolvedRoot,
          db: opts?.db,
          events: opts?.events,
        });
      } catch (err) {
        console.error('Library watcher rescan error:', err);
      }
    }, WATCHER_DEBOUNCE_MS);
    state.timer.unref?.();
  };

  const watchTarget = (target: string, recursive: boolean) => {
    if (!fs.existsSync(target)) return;
    try {
      const watcher = fs.watch(target, { recursive }, (_eventType, filename) => {
        triggerDebouncedScan(filename);
      });
      watcher.on('error', err => {
        console.warn('Library watcher warning:', err);
      });
      watcher.unref?.();
      state.watchers.push(watcher);
    } catch {
      if (recursive) {
        // Fallback to non-recursive watch on platforms/FS without recursive support
        try {
          const watcher = fs.watch(target, (_eventType, filename) => {
            triggerDebouncedScan(filename);
          });
          watcher.on('error', err => {
            console.warn('Library watcher warning:', err);
          });
          watcher.unref?.();
          state.watchers.push(watcher);
        } catch {
          // Ignore watch setup failures cleanly
        }
      }
    }
  };

  watchTarget(materialsRoot, true);
  watchTarget(specFile, false);
  state.rootDir = resolvedRoot;
}

/** Closes any active library filesystem watchers and pending debounce timers. */
export function stopLibraryWatcher(): void {
  const state = getWatcherGlobalState();
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  for (const watcher of state.watchers) {
    try {
      watcher.close();
    } catch {
      // ignore close errors
    }
  }
  state.watchers = [];
  state.rootDir = null;
}

/** Returns compact library metadata manifest without `contentMd` payloads. */
export function getLibraryManifest(opts?: LibraryScanOptions): LibraryManifestResponse {
  const db = opts?.db ?? getDefaultDb();
  const scan = ensureLibraryScanned(opts);
  const rawDocs = db.listLibraryDocs({ includeDeleted: false, includeContent: false });
  const docs: LibraryDocMeta[] = rawDocs.map(({ contentMd: _omit, ...meta }) => meta);
  const metaScannedAt = Number(db.getMeta(LAST_SCAN_META_KEY));
  const scannedAt = Number.isFinite(metaScannedAt) && metaScannedAt > 0 ? metaScannedAt : Date.now();

  return {
    libraryVersion: scan.libraryVersion,
    scannedAt,
    docs,
  };
}

/** Returns incremental full-text sync bundle and tombstoned IDs after `since`. */
export function getLibraryBundle(
  since = 0,
  opts?: LibraryScanOptions
): LibraryBundleResponse {
  const db = opts?.db ?? getDefaultDb();
  const scan = ensureLibraryScanned(opts);
  const sinceMs = typeof since === 'number' && Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;

  const changed = db.listLibraryDocs({
    includeDeleted: true,
    includeContent: true,
    since: sinceMs,
  });

  const docs: LibraryDocFull[] = [];
  const deletedIds: string[] = [];

  for (const doc of changed) {
    if (sinceMs > 0 && doc.updatedAt <= sinceMs) continue;
    if (doc.deletedAt !== null) {
      deletedIds.push(doc.docId);
    } else {
      docs.push(doc);
    }
  }

  return {
    libraryVersion: scan.libraryVersion,
    serverTime: Date.now(),
    docs,
    deletedIds,
  };
}

/**
 * Resolves a library document ID to an absolute path strictly inside `docs/命理资料/`
 * or `docs/排盘口径.md`, blocking traversal and symlink escapes.
 */
export function resolveLibraryFilePath(
  docId: string,
  rootDir = process.cwd(),
  opts?: { db?: LibraryDbAdapter }
): { doc: LibraryDocFull; absPath: string } | null {
  if (!docId || typeof docId !== 'string' || docId.includes('\0')) {
    return null;
  }

  const db = opts?.db ?? getDefaultDb();
  const doc = db.getLibraryDocById(docId);
  if (!doc || doc.deletedAt !== null) {
    return null;
  }

  if (!doc.relPath || doc.relPath.includes('\0') || path.isAbsolute(doc.relPath)) {
    return null;
  }

  const segments = doc.relPath.split(/[\\/]/);
  if (segments.some(seg => seg === '..')) {
    return null;
  }

  const { roots } = getAllowedDocRoots(rootDir);
  const candidate = path.resolve(rootDir, doc.relPath);
  if (!fs.existsSync(candidate)) {
    return null;
  }

  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }

  if (!isPathWithinRoots(candidate, roots, { resolveRealpath: true })) {
    return null;
  }

  return {
    doc,
    absPath: fs.realpathSync(candidate),
  };
}

// ─── 动态文本检索与打分 ────────────────────────────────────

const SEARCH_STAR_NAMES = [
  '紫微', '天机', '太阳', '武曲', '天同', '廉贞',
  '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
  '左辅', '右弼', '文昌', '文曲', '天魁', '天钺',
  '擎羊', '陀罗', '火星', '铃星', '地空', '地劫',
  '禄存', '天马', '红鸾', '天喜', '天刑', '天姚',
];

const SEARCH_PALACE_NAMES = [
  '命宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫', '疾厄宫',
  '迁移宫', '交友宫', '官禄宫', '田宅宫', '福德宫', '父母宫', '身宫',
];

const TOPIC_KEYWORDS: Array<[string, RegExp, string[]]> = [
  ['love', /感情|婚姻|夫妻|结婚|配偶|桃花|烂桃花|分手|冷战|催婚|相亲|离婚|婚恋|另一半|伴侣|克夫|克妻/, ['夫妻', '婚姻', '桃花', '感情', '配偶']],
  ['career', /事业|官禄|工作|换工作|跳槽|考公|考编|副业|创业|公职|职业|升职|老板|上司|职场|仕途|上班/, ['官禄', '事业', '武官', '文官', '创业', '公职']],
  ['wealth', /财运|财帛|赚钱|发财|钱财|投资|理财|合伙|买房|田宅|破财|收入|借贷|担保/, ['财帛', '田宅', '正财', '横财', '禄存', '化禄']],
  ['health', /健康|疾厄|身体|疾病|手术|生病|寿|伤病|病症|脏腑|失眠|熬夜|焦虑|内耗|体检|肝|肾|胃|心|肺/, ['疾厄', '脏腑', '肝', '肾', '肺', '胃', '脾', '心']],
  ['personality', /性格|特质|个性|脾气|长相|外貌|相貌|心性|面相|内耗|敏感/, ['性情', '长相', '相貌', '面相', '个性']],
  ['family', /父母|原生家庭|子女|六亲|兄弟|姐妹|父亲|母亲|长辈/, ['父母', '兄弟', '子女', '六亲', '家庭']],
  ['daxian', /大限|大运|流年|流月|流日|流时|斗君|今年|明年|\d{4}年|运势/, ['大限', '大运', '流年', '斗君', '流月']],
  ['fengshui', /阳宅|风水|地脉|搬家|租房|买房|装修|卧室|房间|床位|书桌|朝向|方位|厨房|厕所/, ['阳宅', '方位', '八卦', '地脉', '厨房', '卧室']],
  ['rules', /口径|闰月|晚子时|真太阳|亮度|庙旺|安星|长生|经度/, ['口径', '闰月', '庙旺', '长生', '真太阳']],
];

function normalizeSearchText(text: string): string {
  return text
    .replace(/紫薇/g, '紫微')
    .replace(/润月/g, '闰月')
    .replace(/(命|兄弟|夫妻|子女|财帛|疾厄|迁移|交友|仆役|官禄|事业|田宅|福德|父母|身)官/g, '$1宫');
}

function getBigrams(text: string): Set<string> {
  const clean = text.replace(/[\s，。；：！？、“”‘’（）()\[\]【】「」|#*`>-]/g, '');
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

function bigramSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const bg of a) {
    if (b.has(bg)) inter += 1;
  }
  return inter / (a.size + b.size - inter);
}

function isTableHeavyBlock(block: string): boolean {
  const lines = block.split('\n').filter(l => l.trim().length > 0);
  if (lines.length === 0) return false;
  let pipeLines = 0;
  for (const line of lines) {
    const pipeCount = (line.match(/\|/g) ?? []).length;
    if (pipeCount >= 3 || /^\|[\s:-]+\|/.test(line.trim())) {
      pipeLines += 1;
    }
  }
  return pipeLines / lines.length >= 0.5;
}

function splitLongParagraph(paragraph: string, maxChunkChars: number): string[] {
  if (paragraph.length <= maxChunkChars) return [paragraph];
  const sentences = paragraph.split(/(?<=[。！？；\n])/);
  const out: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf.length + s.length > maxChunkChars && buf.length >= 100) {
      out.push(buf.trim());
      buf = s;
    } else {
      buf += s;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

/** Splits a Markdown/text document into ~200-480 character chunks carrying nearest heading context. */
export function splitTextIntoChunks(contentMd: string, docTitle: string): LibraryTextChunk[] {
  const lines = contentMd.replace(/\r\n/g, '\n').split('\n');
  const rawBlocks: Array<{ heading: string; text: string }> = [];

  let currentHeading = docTitle;
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n').trim();
    buffer = [];
    if (!joined) return;
    rawBlocks.push({ heading: currentHeading, text: joined });
  };

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,4})\s+(.+?)\s*#*\s*$/);
    if (headingMatch) {
      flush();
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      if (level > 1 || !docTitle) {
        currentHeading = headingText;
      }
      continue;
    }

    if (line.trim() === '') {
      flush();
    } else {
      buffer.push(line);
    }
  }
  flush();

  const chunks: LibraryTextChunk[] = [];
  let pendingHeading = '';
  let pendingText = '';

  const pushChunk = (heading: string, text: string) => {
    const trimmed = text.trim();
    if (trimmed.length < 25) return;
    if (/^(目\s*录|徐\s*序|郭\s*序|自\s*序)$/.test(heading)) return;
    if (/\s\d{1,3}$/.test(heading)) return; // Skip TOC heading entries ending with page numbers
    if (/^\[?\s*本?书籍由.+整理/.test(trimmed)) return;
    if (/^>\s*(提取自|整理日期)/.test(trimmed)) return;
    // Skip TOC bullet blocks where lines end with page numbers
    const lines = trimmed.split('\n');
    const pageNumberLines = lines.filter(l => /\s\d{1,3}$/.test(l.trim())).length;
    if (lines.length >= 2 && pageNumberLines / lines.length >= 0.5) return;

    const tableHeavy = isTableHeavyBlock(trimmed);
    for (const piece of splitLongParagraph(trimmed, 460)) {
      chunks.push({
        heading,
        text: piece,
        isTableHeavy: tableHeavy,
      });
    }
  };

  for (const blk of rawBlocks) {
    const blkTableHeavy = isTableHeavyBlock(blk.text);
    if (blkTableHeavy) {
      if (pendingText) {
        pushChunk(pendingHeading, pendingText);
        pendingText = '';
      }
      pushChunk(blk.heading, blk.text);
      continue;
    }

    if (!pendingText) {
      pendingHeading = blk.heading;
      pendingText = blk.text;
    } else if (
      pendingHeading === blk.heading &&
      !blk.text.startsWith('- ') &&
      pendingText.length + blk.text.length + 2 <= 360
    ) {
      pendingText = `${pendingText}\n${blk.text}`;
    } else if (
      pendingHeading === blk.heading &&
      blk.text.startsWith('- ') &&
      pendingText.length + blk.text.length + 2 <= 220
    ) {
      pendingText = `${pendingText}\n${blk.text}`;
    } else {
      pushChunk(pendingHeading, pendingText);
      pendingHeading = blk.heading;
      pendingText = blk.text;
    }
  }
  if (pendingText) {
    pushChunk(pendingHeading, pendingText);
  }

  return chunks;
}

function shouldIncludeDocInDynamicRetrieval(
  relPath: string,
  includeCornellNotes: boolean
): boolean {
  const norm = relPath.split(path.sep).join('/');
  if (norm === 'docs/命理资料/README.md') return false;
  if (norm === 'docs/命理资料/06_天纪逐讲原话/LICENSE.md') return false;
  if (norm === 'docs/命理资料/08_古籍原文与三纪精要/人纪精要.md') return false;
  if (norm === 'docs/命理资料/09_统一转译资料库/转译清单.md') return false;
  if (norm.includes('09_统一转译资料库/') && /(人纪|针灸|经方|伤寒|金匮)/.test(norm)) {
    return false;
  }
  if (norm.includes('02_旧命理资料库/docs/')) return false;
  if (norm.endsWith('紫微斗数排盘实现规范.md')) return false;
  if (!includeCornellNotes && /04_倪海厦天纪视频精读\/康奈尔笔记\/P\d+\/P\d+-康奈尔笔记\.md$/i.test(norm)) {
    return false;
  }
  return true;
}

const FENGSHUI_DOC_FILENAME_RE = /罗盘|罗经|地脉|风水|二十四山|阳宅|地纪/;

export function isGeoOrFengshuiDoc(relPath: string): boolean {
  const normDocPath = relPath.split(path.sep).join('/').replace(/\\/g, '/');
  if (normDocPath.includes('09_统一转译资料库/地脉风水/')) return true;
  if (normDocPath.includes('09_统一转译资料库/')) {
    const baseName = normDocPath.split('/').pop() ?? normDocPath;
    return FENGSHUI_DOC_FILENAME_RE.test(baseName);
  }
  return false;
}

export function getBaseWeightForDoc(relPath: string, category: string): number {
  const normDocPath = relPath.split(path.sep).join('/').replace(/\\/g, '/');
  if (category === '新增资料') return 1.45;
  if (normDocPath.includes('07_三家合并精读终版/')) return 1.32;
  // 须优先识别地理/罗盘/阳宅类典籍，避免混入「天纪笔记/」后在非风水问询中挤占紫微原典权重
  if (isGeoOrFengshuiDoc(normDocPath)) return 0.72;
  if (normDocPath.includes('09_统一转译资料库/天纪笔记/')) return 1.15;
  if (category === '教材与笔记') return 1.35;
  if (category === '校勘与规范') return 1.25;
  if (normDocPath.includes('06_天纪逐讲原话/')) return 1.22;
  if (category === '视频精读') return 1.2;
  return 0.5;
}

function buildStoredChunksForDoc(doc: LibraryDocFull): StoredLibraryChunk[] {
  if (!doc.isText || doc.deletedAt != null || !doc.contentMd) return [];
  if (!shouldIncludeDocInDynamicRetrieval(doc.relPath, true)) return [];

  const chunks = splitTextIntoChunks(doc.contentMd, doc.title);
  const weight = getBaseWeightForDoc(doc.relPath, doc.category);

  return chunks.map((chunk, idx) => {
    const normContent = normalizeSearchText(`${chunk.heading}\n${chunk.text}`);
    const normForStarMatch = normContent.replace(/紫微斗[数术]/g, '');
    const stars = SEARCH_STAR_NAMES.filter(s => normForStarMatch.includes(s));
    const palaces = SEARCH_PALACE_NAMES.filter(p => normContent.includes(p));
    const sihua = ['化禄', '化权', '化科', '化忌'].filter(sh => normContent.includes(sh));
    const topics: string[] = [];
    for (const [topic, re] of TOPIC_KEYWORDS) {
      if (re.test(normContent)) topics.push(topic);
    }
    const prefix =
      chunk.heading && chunk.heading !== doc.title && !chunk.text.startsWith(chunk.heading)
        ? `【${chunk.heading}】\n`
        : '';

    return {
      chunkId: `${doc.docId}#${idx}`,
      docId: doc.docId,
      relPath: doc.relPath,
      category: doc.category,
      title: doc.title,
      heading: chunk.heading,
      content: `${prefix}${chunk.text}`,
      normContent,
      isTableHeavy: chunk.isTableHeavy,
      starsCsv: stars.join(','),
      palacesCsv: palaces.join(','),
      sihuaCsv: sihua.join(','),
      topicsCsv: topics.join(','),
      weight,
    };
  });
}

const ALL_TOPIC_KEYWORDS: string[] = Array.from(
  new Set(TOPIC_KEYWORDS.flatMap(([, , words]) => words))
);

const ALL_INDEXED_PATTERNS: string[] = Array.from(
  new Set([
    '紫府朝垣', '马头带箭', '禄马交驰', '刑囚夹印', '刑囚夹印（廉羊夹相）',
    '日月并明', '紫府同宫', '杀破狼格', '机月同梁格', '廉贞天相格',
    '武曲七杀', '天同天梁格', '日月同宫', '日月夹命', '紫微入命',
    '贪狼化禄', '辅弼夹命', '半空折翅', '杀破狼', '日月反背', '机月同梁',
    '巨日', '火贪', '铃贪', '武杀', '廉贪', '英星入庙', '月朗天门',
    '日照雷门', '明珠出海', '雄宿朝元', '日丽中天', '水澄桂萼', '魁钺夹命',
  ])
);
const ALL_INDEXED_PATTERNS_SET = new Set(ALL_INDEXED_PATTERNS);

const FLAG_CORNELL = 1 << 0;
const FLAG_TABLE_HEAVY = 1 << 1;
const FLAG_CLASSIC_OR_GEO = 1 << 2;
const FLAG_GOOD_LEN = 1 << 3;
const FLAG_HAS_JI = 1 << 4;

interface CachedPreChunk {
  chunk: StoredLibraryChunk;
  isCornellNote: boolean;
  isClassicOrGeo: boolean;
  stars: Set<string>;
  headingStars: Set<string>;
  palaces: Set<string>;
  headingPalaces: Set<string>;
  sihua: Set<string>;
  topics: Set<string>;
  bigrams?: Set<string>;
}

interface TitlePostingGroup {
  title: string;
  normTitle: string;
  docIndices: Uint32Array;
}

interface GlobalChunkCacheState {
  cacheKey: string;
  items: CachedPreChunk[];
  fastIndex: FastInvertedIndex;
  lruCache: FastLruCache<DynamicLibrarySnippet[]>;
  chartFeatureCache: FastLruCache<ExtractedChartFeatures>;
  chunkIdToIdx: Map<string, number>;
  docFlags: Uint8Array;
  weights: Float32Array;
  docLens: Uint32Array;
  titleGroups: TitlePostingGroup[];
  avgDocLen: number;
  // Reusable accumulators for zero-GC O(matched_postings) scoring
  scores: Float64Array;
  queryMatched: Uint8Array;
  starHits: Uint16Array;
  bigramHits: Uint16Array;
  seenGen: Uint32Array;
  touched: Uint32Array;
  candIdxBuf: Uint32Array;
  candScoreBuf: Float64Array;
  currentGen: number;
  // Reusable accumulators for zero-GC in-memory BM25 FTS
  ftsScores: Float64Array;
  ftsTouchedGen: Uint32Array;
  ftsTermGen: Uint32Array;
  ftsTouched: Uint32Array;
  ftsCurGen: number;
  ftsCurTermGen: number;
}

const GLOBAL_CHUNK_CACHE_KEY = '__ziweiLibraryChunkCache';

function invalidateChunkCache(): void {
  const g = globalThis as Record<string, unknown>;
  delete g[GLOBAL_CHUNK_CACHE_KEY];
}

function ensureChunksBackfilled(db: LibraryDbAdapter): void {
  if (!db.listAllLibraryChunks || !db.replaceLibraryChunksForDoc) return;

  const metaDocs = db.listLibraryDocs({ includeDeleted: false, includeContent: false });
  const eligibleDocs = metaDocs.filter(
    d => d.isText && d.sizeBytes > 20 && shouldIncludeDocInDynamicRetrieval(d.relPath, true)
  );
  if (eligibleDocs.length === 0) return;

  const chunkedDocIds = new Set(db.listAllLibraryChunks().map(c => c.docId));
  const missingDocIds = new Set(
    eligibleDocs.filter(d => !chunkedDocIds.has(d.docId)).map(d => d.docId)
  );
  if (missingDocIds.size === 0) return;

  const fullDocs = db.listLibraryDocs({ includeDeleted: false, includeContent: true });
  let updatedAny = false;
  for (const doc of fullDocs) {
    if (!doc.isText || !missingDocIds.has(doc.docId)) continue;
    const chunks = buildStoredChunksForDoc(doc);
    if (chunks.length > 0) {
      db.replaceLibraryChunksForDoc(doc.docId, chunks);
      updatedAny = true;
    }
  }
  if (updatedAny) {
    invalidateChunkCache();
  }
}

function buildGlobalChunkCacheState(key: string, rawChunks: StoredLibraryChunk[]): GlobalChunkCacheState {
  const n = rawChunks.length;
  const items = new Array<CachedPreChunk>(n);
  const fastDocs = new Array(n);
  const chunkIdToIdx = new Map<string, number>();
  const docFlags = new Uint8Array(n);
  const weights = new Float32Array(n);
  const docLens = new Uint32Array(n);
  const titleMap = new Map<string, number[]>();
  let totalDocLen = 0;

  for (let i = 0; i < n; i += 1) {
    const chunk = rawChunks[i];
    const normHeading = normalizeSearchText(chunk.heading).replace(/紫微斗[数术]/g, '');
    const normDocPath = chunk.relPath.split(path.sep).join('/');
    const isCornellNote = /04_倪海厦天纪视频精读\/康奈尔笔记\/P\d+\/P\d+-康奈尔笔记\.md$/i.test(
      normDocPath
    );
    const isClassicOrGeo = chunk.category === '旧资料库' || isGeoOrFengshuiDoc(normDocPath);
    const starList = chunk.starsCsv ? chunk.starsCsv.split(',') : [];
    const headingStarList = SEARCH_STAR_NAMES.filter(s => normHeading.includes(s));
    const palaceList = chunk.palacesCsv ? chunk.palacesCsv.split(',') : [];
    const headingPalaceList = SEARCH_PALACE_NAMES.filter(p => chunk.heading.includes(p));
    const sihuaList = chunk.sihuaCsv ? chunk.sihuaCsv.split(',') : [];
    const topicList = chunk.topicsCsv ? chunk.topicsCsv.split(',') : [];

    items[i] = {
      chunk,
      isCornellNote,
      isClassicOrGeo,
      stars: new Set(starList),
      headingStars: new Set(headingStarList),
      palaces: new Set(palaceList),
      headingPalaces: new Set(headingPalaceList),
      sihua: new Set(sihuaList),
      topics: new Set(topicList),
    };

    chunkIdToIdx.set(chunk.chunkId, i);

    let flags = 0;
    if (isCornellNote) flags |= FLAG_CORNELL;
    if (chunk.isTableHeavy) flags |= FLAG_TABLE_HEAVY;
    if (isClassicOrGeo) flags |= FLAG_CLASSIC_OR_GEO;
    if (chunk.content.length >= 90 && chunk.content.length <= 460) flags |= FLAG_GOOD_LEN;
    if (sihuaList.includes('化忌')) flags |= FLAG_HAS_JI;
    docFlags[i] = flags;
    weights[i] = chunk.weight;
    const dl = chunk.title.length + chunk.heading.length + chunk.content.length;
    docLens[i] = dl;
    totalDocLen += dl;

    let tList = titleMap.get(chunk.title);
    if (!tList) {
      tList = [i];
      titleMap.set(chunk.title, tList);
    } else {
      tList.push(i);
    }

    const keywords: string[] = [];
    for (let k = 0; k < ALL_TOPIC_KEYWORDS.length; k += 1) {
      const kw = ALL_TOPIC_KEYWORDS[k];
      if (chunk.normContent.includes(kw)) keywords.push(kw);
    }

    const patterns: string[] = [];
    for (let p = 0; p < ALL_INDEXED_PATTERNS.length; p += 1) {
      const pat = ALL_INDEXED_PATTERNS[p];
      if (chunk.normContent.includes(pat)) patterns.push(pat);
    }

    const ziweiBranch: string[] = [];
    if (chunk.normContent.includes('紫微在')) {
      for (let b = 0; b < BRANCHES.length; b += 1) {
        if (chunk.normContent.includes(`紫微在${BRANCHES[b]}`)) {
          ziweiBranch.push(BRANCHES[b]);
        }
      }
    }

    fastDocs[i] = {
      stars: starList,
      headingStars: headingStarList,
      palaces: palaceList,
      headingPalaces: headingPalaceList,
      sihua: sihuaList,
      topics: topicList,
      keywords,
      patterns,
      ziweiBranch,
      bigramHashes: extractBigramHashes(chunk.normContent, LIBRARY_BIGRAM_CLEAN_RE),
    };
  }

  const titleGroups: TitlePostingGroup[] = [];
  for (const [title, arr] of titleMap) {
    titleGroups.push({
      title,
      normTitle: normalizeSearchText(title),
      docIndices: Uint32Array.from(arr),
    });
  }

  return {
    cacheKey: key,
    items,
    fastIndex: new FastInvertedIndex(fastDocs),
    lruCache: new FastLruCache<DynamicLibrarySnippet[]>(256),
    chartFeatureCache: new FastLruCache<ExtractedChartFeatures>(64),
    chunkIdToIdx,
    docFlags,
    weights,
    docLens,
    titleGroups,
    avgDocLen: n > 0 ? totalDocLen / n : 1,
    scores: new Float64Array(n),
    queryMatched: new Uint8Array(n),
    starHits: new Uint16Array(n),
    bigramHits: new Uint16Array(n),
    seenGen: new Uint32Array(n),
    touched: new Uint32Array(n),
    candIdxBuf: new Uint32Array(n),
    candScoreBuf: new Float64Array(n),
    currentGen: 0,
    ftsScores: new Float64Array(n),
    ftsTouchedGen: new Uint32Array(n),
    ftsTermGen: new Uint32Array(n),
    ftsTouched: new Uint32Array(n),
    ftsCurGen: 0,
    ftsCurTermGen: 0,
  };
}

function getPeekChunkCacheState(db: LibraryDbAdapter): GlobalChunkCacheState | null {
  if (!db.listAllLibraryChunks) return null;
  const dbPath = db.getActiveDbPath?.() ?? 'default';
  const ver = db.getLibraryVersion();
  const key = `${dbPath}::v${ver}`;
  const g = globalThis as Record<string, unknown>;
  const existing = g[GLOBAL_CHUNK_CACHE_KEY] as GlobalChunkCacheState | undefined;
  return existing && existing.cacheKey === key ? existing : null;
}

function getCachedChunkState(db: LibraryDbAdapter): GlobalChunkCacheState | null {
  if (!db.listAllLibraryChunks) return null;

  const dbPath = db.getActiveDbPath?.() ?? 'default';
  const ver = db.getLibraryVersion();
  const key = `${dbPath}::v${ver}`;

  const g = globalThis as Record<string, unknown>;
  const existing = g[GLOBAL_CHUNK_CACHE_KEY] as GlobalChunkCacheState | undefined;
  if (existing && existing.cacheKey === key) {
    return existing;
  }

  ensureChunksBackfilled(db);
  const rawChunks = db.listAllLibraryChunks();
  const state = buildGlobalChunkCacheState(key, rawChunks);
  g[GLOBAL_CHUNK_CACHE_KEY] = state;
  return state;
}

function getCachedChartFeatures(
  chart: ZiweiChart,
  state?: GlobalChunkCacheState | null,
  chartFp?: string
): ExtractedChartFeatures {
  if (!state) return extractChartFeatures(chart);
  const fp = chartFp ?? computeChartFingerprint(chart);
  const cached = state.chartFeatureCache.get(fp);
  if (cached) return cached;
  const features = extractChartFeatures(chart);
  state.chartFeatureCache.set(fp, features);
  return features;
}

function buildFtsTerms(
  normQuery: string,
  queryStars: string[],
  queryPalaces: string[],
  chartFeatures: ExtractedChartFeatures
): string[] {
  const terms = new Set<string>();
  for (const p of queryPalaces) terms.add(p);
  for (const s of queryStars) {
    if (s.length >= 3) terms.add(s);
  }
  for (const pat of chartFeatures.patternNames) {
    if (pat.length >= 3) terms.add(pat);
  }
  // 提取提问中的 3~5 字连续中文词片段给 trigram FTS5
  const cjkRuns = normQuery.match(/[\u4e00-\u9fff]{3,}/g) ?? [];
  for (const run of cjkRuns) {
    if (run.length <= 6) {
      terms.add(run);
    } else {
      terms.add(run.slice(0, 4));
      terms.add(run.slice(-4));
    }
    if (terms.size >= 8) break;
  }
  return [...terms]
    .map(t => t.replace(/"/g, '').trim())
    .filter(t => t.length >= 3)
    .slice(0, 8);
}

function buildFtsMatchExpr(
  normQuery: string,
  queryStars: string[],
  queryPalaces: string[],
  chartFeatures: ExtractedChartFeatures
): string {
  const cleanTerms = buildFtsTerms(normQuery, queryStars, queryPalaces, chartFeatures);
  if (cleanTerms.length === 0) return '';
  return cleanTerms.map(t => `"${t}"`).join(' OR ');
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let pos = 0;
  const step = needle.length;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count += 1;
    pos += step;
  }
  return count;
}

/**
 * In-memory trigram/bigram BM25 matcher reproducing SQLite FTS5 top-80 hits in < 0.2ms.
 */
function computeInMemoryFtsIndices(
  state: GlobalChunkCacheState,
  ftsTerms: string[],
  limit = 80
): number[] {
  if (ftsTerms.length === 0 || state.items.length === 0) return [];
  const n = state.items.length;

  state.ftsCurGen += 1;
  if (state.ftsCurGen >= 0xffffffff) {
    state.ftsTouchedGen.fill(0);
    state.ftsCurGen = 1;
  }
  const ftsGen = state.ftsCurGen;
  const ftsScores = state.ftsScores;
  const ftsTouchedGen = state.ftsTouchedGen;
  const ftsTermGen = state.ftsTermGen;
  const ftsTouched = state.ftsTouched;
  const docLens = state.docLens;
  const items = state.items;
  let ftsTouchedLen = 0;

  const k1 = 1.2;
  const b = 0.75;
  const avgLen = state.avgDocLen;

  for (let tIdx = 0; tIdx < ftsTerms.length; tIdx += 1) {
    const term = ftsTerms[tIdx];
    state.ftsCurTermGen += 1;
    if (state.ftsCurTermGen >= 0xffffffff) {
      state.ftsTermGen.fill(0);
      state.ftsCurTermGen = 1;
    }
    const termGen = state.ftsCurTermGen;

    const matchedDocs: number[] = [];
    const matchedTfs: number[] = [];

    const checkAndRecord = (idx: number, titleTf: number) => {
      if (ftsTermGen[idx] === termGen) return;
      ftsTermGen[idx] = termGen;
      const c = items[idx].chunk;
      const tf =
        titleTf +
        countOccurrences(c.heading, term) +
        countOccurrences(c.content, term);
      if (tf > 0) {
        matchedDocs.push(idx);
        matchedTfs.push(tf);
      }
    };

    // 1. Title matches (only ~60 unique doc titles)
    for (let g = 0; g < state.titleGroups.length; g += 1) {
      const grp = state.titleGroups[g];
      const titleTf = countOccurrences(grp.title, term);
      if (titleTf > 0) {
        const arr = grp.docIndices;
        for (let j = 0; j < arr.length; j += 1) {
          checkAndRecord(arr[j], titleTf);
        }
      }
    }

    // 2. Posting list prefilter
    let candidatesList: Uint32Array | undefined;
    if (SEARCH_PALACE_NAMES.includes(term)) {
      candidatesList = state.fastIndex.getPostings('palaces', term);
    } else if (ALL_INDEXED_PATTERNS_SET.has(term)) {
      candidatesList = state.fastIndex.getPostings('patterns', term);
    } else {
      const termHashes = extractBigramHashes(term, LIBRARY_BIGRAM_CLEAN_RE);
      candidatesList = state.fastIndex.findSmallestBigramPosting(termHashes);
    }

    if (candidatesList) {
      for (let j = 0; j < candidatesList.length; j += 1) {
        checkAndRecord(candidatesList[j], 0);
      }
    }

    const df = matchedDocs.length;
    if (df === 0) continue;
    const idf = Math.max(1e-6, Math.log((n - df + 0.5) / (df + 0.5)));

    for (let j = 0; j < df; j += 1) {
      const idx = matchedDocs[j];
      const tf = matchedTfs[j];
      if (ftsTouchedGen[idx] !== ftsGen) {
        ftsTouchedGen[idx] = ftsGen;
        ftsScores[idx] = 0;
        ftsTouched[ftsTouchedLen] = idx;
        ftsTouchedLen += 1;
      }
      const dl = docLens[idx];
      const tfNorm = (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / avgLen));
      ftsScores[idx] += idf * tfNorm;
    }
  }

  if (ftsTouchedLen === 0) return [];
  if (ftsTouchedLen <= limit) {
    return Array.from(ftsTouched.subarray(0, ftsTouchedLen));
  }

  const ranked = new Array<{ idx: number; score: number }>(ftsTouchedLen);
  for (let i = 0; i < ftsTouchedLen; i += 1) {
    const idx = ftsTouched[i];
    ranked[i] = { idx, score: ftsScores[idx] };
  }
  ranked.sort((x, y) => y.score - x.score || x.idx - y.idx);
  const out = new Array<number>(limit);
  for (let i = 0; i < limit; i += 1) {
    out[i] = ranked[i].idx;
  }
  return out;
}

function scorePreIndexedChunksFast(
  state: GlobalChunkCacheState,
  ftsHitIndices: number[],
  normQuery: string,
  queryStars: string[],
  queryPalaces: string[],
  chartFeatures: ExtractedChartFeatures,
  opts?: { limit?: number; maxChars?: number; includeCornellNotes?: boolean }
): DynamicLibrarySnippet[] {
  const limit = Math.max(1, Math.min(10, opts?.limit ?? 5));
  const maxChars = Math.max(200, opts?.maxChars ?? 2400);
  const includeCornellNotes = opts?.includeCornellNotes ?? false;

  const queryBigramHashes = extractBigramHashes(normQuery, LIBRARY_BIGRAM_CLEAN_RE);
  const querySiHua = ['化禄', '化权', '化科', '化忌'].filter(sh => normQuery.includes(sh));
  const matchedTopicIds: string[] = [];
  const matchedTopicKeywords = new Set<string>();
  for (const [topicId, re, words] of TOPIC_KEYWORDS) {
    if (re.test(normQuery)) {
      matchedTopicIds.push(topicId);
      for (const w of words) matchedTopicKeywords.add(w);
    }
  }

  const wantsClassics = /易经|周易|卦|六壬|罗盘|阳宅|风水|地纪|地脉|买房|搬家|户型|朝向/.test(normQuery);
  const wantsTables = /安星表|规则表|口径|庙旺|长生表|闰月/.test(normQuery);

  state.currentGen += 1;
  if (state.currentGen >= 0xffffffff) {
    state.seenGen.fill(0);
    state.currentGen = 1;
  }
  const gen = state.currentGen;
  const seen = state.seenGen;
  const scores = state.scores;
  const queryMatched = state.queryMatched;
  const starHits = state.starHits;
  const bigramHits = state.bigramHits;
  const touched = state.touched;
  let touchedLen = 0;

  const touch = (idx: number): boolean => {
    if (seen[idx] !== gen) {
      seen[idx] = gen;
      scores[idx] = 0;
      queryMatched[idx] = 0;
      starHits[idx] = 0;
      bigramHits[idx] = 0;
      touched[touchedLen] = idx;
      touchedLen += 1;
      return true;
    }
    return false;
  };

  const addPostingScore = (
    list: Uint32Array | undefined,
    delta: number,
    markQueryMatched: boolean,
    incStarHit: boolean
  ) => {
    if (!list) return;
    for (let i = 0; i < list.length; i += 1) {
      const idx = list[i];
      touch(idx);
      scores[idx] += delta;
      if (markQueryMatched) queryMatched[idx] = 1;
      if (incStarHit) starHits[idx] += 1;
    }
  };

  // FTS phrase hits
  for (let i = 0; i < ftsHitIndices.length; i += 1) {
    const idx = ftsHitIndices[i];
    touch(idx);
    scores[idx] += 8;
    queryMatched[idx] = 1;
  }

  // 1. Explicit query signals
  for (let i = 0; i < queryStars.length; i += 1) {
    const star = queryStars[i];
    addPostingScore(state.fastIndex.getPostings('stars', star), 9, true, false);
    // scorePreIndexedChunks adds 14 instead of 9 when headingStars has star (+5 delta)
    addPostingScore(state.fastIndex.getPostings('headingStars', star), 5, false, false);
  }
  for (let i = 0; i < queryPalaces.length; i += 1) {
    const palace = queryPalaces[i];
    addPostingScore(state.fastIndex.getPostings('palaces', palace), 9, true, false);
    addPostingScore(state.fastIndex.getPostings('headingPalaces', palace), 5, false, false);
  }
  for (let i = 0; i < querySiHua.length; i += 1) {
    addPostingScore(state.fastIndex.getPostings('sihua', querySiHua[i]), 8, true, false);
  }
  for (let i = 0; i < matchedTopicIds.length; i += 1) {
    addPostingScore(state.fastIndex.getPostings('topics', matchedTopicIds[i]), 9, true, false);
  }
  for (const kw of matchedTopicKeywords) {
    addPostingScore(state.fastIndex.getPostings('keywords', kw), 5, true, false);
  }

  for (let i = 0; i < queryBigramHashes.length; i += 1) {
    const list = state.fastIndex.getBigramPostings(queryBigramHashes[i]);
    if (!list) continue;
    for (let j = 0; j < list.length; j += 1) {
      const idx = list[j];
      touch(idx);
      bigramHits[idx] += 1;
    }
  }

  // 2. Chart signals
  for (const star of chartFeatures.mingStars) {
    addPostingScore(state.fastIndex.getPostings('stars', star), 7, false, true);
    addPostingScore(state.fastIndex.getPostings('headingStars', star), 4, false, false);
  }
  for (const star of chartFeatures.shenStars) {
    if (chartFeatures.mingStars.has(star)) continue;
    addPostingScore(state.fastIndex.getPostings('stars', star), 5, false, true);
  }
  for (const star of chartFeatures.sanFangStars) {
    if (chartFeatures.mingStars.has(star) || chartFeatures.shenStars.has(star)) continue;
    addPostingScore(state.fastIndex.getPostings('stars', star), 3, false, true);
  }

  for (const pat of chartFeatures.patternNames) {
    if (ALL_INDEXED_PATTERNS_SET.has(pat)) {
      addPostingScore(state.fastIndex.getPostings('patterns', pat), 12, false, false);
    } else {
      const pHashes = extractBigramHashes(pat, LIBRARY_BIGRAM_CLEAN_RE);
      const smallest = state.fastIndex.findSmallestBigramPosting(pHashes);
      if (smallest) {
        for (let j = 0; j < smallest.length; j += 1) {
          const idx = smallest[j];
          if (state.items[idx].chunk.normContent.includes(pat)) {
            touch(idx);
            scores[idx] += 12;
          }
        }
      }
    }
  }

  const docFlags = state.docFlags;
  for (const jiStar of chartFeatures.jiStars) {
    const list = state.fastIndex.getPostings('stars', jiStar);
    if (!list) continue;
    for (let j = 0; j < list.length; j += 1) {
      const idx = list[j];
      if (docFlags[idx] & FLAG_HAS_JI) {
        touch(idx);
        scores[idx] += 8;
      }
    }
  }
  for (const jiPal of chartFeatures.jiPalaces) {
    const list = state.fastIndex.getPostings('palaces', jiPal);
    if (!list) continue;
    for (let j = 0; j < list.length; j += 1) {
      const idx = list[j];
      if (docFlags[idx] & FLAG_HAS_JI) {
        touch(idx);
        scores[idx] += 6;
      }
    }
  }

  if (chartFeatures.ziweiBranch) {
    addPostingScore(
      state.fastIndex.getPostings('ziweiBranch', chartFeatures.ziweiBranch),
      10,
      false,
      false
    );
  }

  const hasSpecificTopic =
    matchedTopicKeywords.size > 0 || queryStars.length > 0 || queryPalaces.length > 0;
  const skipMask = (includeCornellNotes ? 0 : FLAG_CORNELL) | (wantsTables ? 0 : FLAG_TABLE_HEAVY);
  const weights = state.weights;
  const items = state.items;
  const candIdxBuf = state.candIdxBuf;
  const candScoreBuf = state.candScoreBuf;
  let candCount = 0;
  let firstDocId: string | null = null;
  let hasTwoDistinctDocs = false;

  for (let i = 0; i < touchedLen; i += 1) {
    const idx = touched[i];
    const flags = docFlags[idx];
    if (flags & skipMask) continue;

    let score = scores[idx];
    let qMatched = queryMatched[idx] !== 0;
    const bgHits = bigramHits[idx];
    if (bgHits > 0) {
      if (bgHits >= 2) qMatched = true;
      score += Math.min(18, bgHits * 2.2);
    }

    const sHits = starHits[idx];
    if (sHits > 4) {
      score -= (sHits - 4) * 2;
    }

    if (hasSpecificTopic && !qMatched) {
      score *= 0.45;
    }

    if (score <= 8) continue;

    if (flags & FLAG_GOOD_LEN) {
      score += 2.5;
    }

    const w = weights[idx];
    const effectiveWeight = (flags & FLAG_CLASSIC_OR_GEO) && wantsClassics ? Math.max(w, 1.1) : w;
    score *= effectiveWeight;

    candIdxBuf[candCount] = idx;
    candScoreBuf[candCount] = score;
    candCount += 1;

    if (!hasTwoDistinctDocs) {
      const dId = items[idx].chunk.docId;
      if (firstDocId === null) firstDocId = dId;
      else if (firstDocId !== dId) hasTwoDistinctDocs = true;
    }
  }

  const TOP_PRE_CAP = 192;
  const sortOrderSubset = (indices: number[]) => {
    indices.sort((a, b) => candScoreBuf[b] - candScoreBuf[a] || candIdxBuf[a] - candIdxBuf[b]);
  };

  let order: number[];
  let usedPartialCap = false;

  if (candCount <= TOP_PRE_CAP) {
    order = new Array<number>(candCount);
    for (let i = 0; i < candCount; i += 1) order[i] = i;
    sortOrderSubset(order);
  } else {
    // Maintain a min-heap of size TOP_PRE_CAP (worst item at heap[0]) to avoid O(N log N) JS sort callbacks
    const heap = new Int32Array(TOP_PRE_CAP);
    for (let i = 0; i < TOP_PRE_CAP; i += 1) heap[i] = i;

    const isBetter = (a: number, b: number): boolean => {
      const sa = candScoreBuf[a];
      const sb = candScoreBuf[b];
      return sa !== sb ? sa > sb : candIdxBuf[a] < candIdxBuf[b];
    };

    const siftDown = (pos: number) => {
      let cur = pos;
      const item = heap[cur];
      while (true) {
        const left = (cur << 1) + 1;
        if (left >= TOP_PRE_CAP) break;
        const right = left + 1;
        let smallest = left;
        if (right < TOP_PRE_CAP && isBetter(heap[left], heap[right])) {
          smallest = right;
        }
        if (!isBetter(item, heap[smallest])) break;
        heap[cur] = heap[smallest];
        cur = smallest;
      }
      heap[cur] = item;
    };

    for (let i = (TOP_PRE_CAP >> 1) - 1; i >= 0; i -= 1) {
      siftDown(i);
    }
    for (let i = TOP_PRE_CAP; i < candCount; i += 1) {
      if (isBetter(i, heap[0])) {
        heap[0] = i;
        siftDown(0);
      }
    }

    order = Array.from(heap);
    sortOrderSubset(order);
    usedPartialCap = true;
  }

  const runSelection = (sortedOrder: number[]): DynamicLibrarySnippet[] => {
    const selected: DynamicLibrarySnippet[] = [];
    const selectedBigramHashes: Uint32Array[] = [];
    const docCounts = new Map<string, number>();
    let usedChars = 0;

    for (let i = 0; i < sortedOrder.length; i += 1) {
      if (selected.length >= limit) break;
      const candIdx = candIdxBuf[sortedOrder[i]];
      const chunk = items[candIdx].chunk;
      const perDocCap =
        !hasTwoDistinctDocs
          ? limit
          : chunk.category === '旧资料库' && !wantsClassics
            ? 1
            : 2;
      if ((docCounts.get(chunk.docId) ?? 0) >= perDocCap) continue;
      if (selected.length > 0 && usedChars + chunk.content.length > maxChars) continue;

      const candBigrams = state.fastIndex.getDocBigrams(candIdx);
      let duplicate = false;
      for (let j = 0; j < selectedBigramHashes.length; j += 1) {
        if (bigramHashSimilarity(candBigrams, selectedBigramHashes[j]) > 0.62) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;

      const clippedSnippet =
        chunk.content.length > maxChars ? `${chunk.content.slice(0, maxChars - 1)}…` : chunk.content;

      selected.push({
        docId: chunk.docId,
        title: chunk.title,
        category: chunk.category,
        relPath: chunk.relPath,
        heading: chunk.heading,
        snippet: clippedSnippet,
      });
      selectedBigramHashes.push(candBigrams);
      docCounts.set(chunk.docId, (docCounts.get(chunk.docId) ?? 0) + 1);
      usedChars += clippedSnippet.length;
    }

    return selected;
  };

  const selected = runSelection(order);
  if (usedPartialCap && selected.length < limit) {
    const fullOrder = new Array<number>(candCount);
    for (let i = 0; i < candCount; i += 1) fullOrder[i] = i;
    sortOrderSubset(fullOrder);
    return runSelection(fullOrder);
  }
  return selected;
}

function scorePreIndexedChunks(
  items: CachedPreChunk[],
  ftsHitIds: Set<string>,
  query: string,
  chart: ZiweiChart,
  opts?: { limit?: number; maxChars?: number; includeCornellNotes?: boolean }
): DynamicLibrarySnippet[] {
  const limit = Math.max(1, Math.min(10, opts?.limit ?? 5));
  const maxChars = Math.max(200, opts?.maxChars ?? 2400);
  const includeCornellNotes = opts?.includeCornellNotes ?? false;

  const normQuery = normalizeSearchText(query ?? '');
  const queryBigrams = getBigrams(normQuery);
  const queryStars = SEARCH_STAR_NAMES.filter(s => normQuery.includes(s));
  const queryPalaces = SEARCH_PALACE_NAMES.filter(p => normQuery.includes(p));
  const querySiHua = ['化禄', '化权', '化科', '化忌'].filter(sh => normQuery.includes(sh));
  const matchedTopicIds = new Set<string>();
  const matchedTopicKeywords = new Set<string>();
  for (const [topicId, re, words] of TOPIC_KEYWORDS) {
    if (re.test(normQuery)) {
      matchedTopicIds.add(topicId);
      for (const w of words) matchedTopicKeywords.add(w);
    }
  }

  const wantsClassics = /易经|周易|卦|六壬|罗盘|阳宅|风水|地纪|地脉|买房|搬家|户型|朝向/.test(normQuery);
  const wantsTables = /安星表|规则表|口径|庙旺|长生表|闰月/.test(normQuery);
  const chartFeatures = extractChartFeatures(chart);

  interface ScoredCandidate {
    docId: string;
    title: string;
    category: string;
    relPath: string;
    heading: string;
    snippet: string;
    score: number;
    bigrams: Set<string>;
  }

  const candidates: ScoredCandidate[] = [];

  for (const item of items) {
    const { chunk } = item;
    if (!includeCornellNotes && item.isCornellNote) continue;
    if (chunk.isTableHeavy && !wantsTables) continue;

    let score = ftsHitIds.has(chunk.chunkId) ? 8 : 0;
    let queryMatched = ftsHitIds.has(chunk.chunkId);

    for (const star of queryStars) {
      if (item.stars.has(star)) {
        score += item.headingStars.has(star) ? 14 : 9;
        queryMatched = true;
      }
    }
    for (const palace of queryPalaces) {
      if (item.palaces.has(palace)) {
        score += item.headingPalaces.has(palace) ? 14 : 9;
        queryMatched = true;
      }
    }
    for (const sh of querySiHua) {
      if (item.sihua.has(sh)) {
        score += 8;
        queryMatched = true;
      }
    }
    for (const tid of matchedTopicIds) {
      if (item.topics.has(tid)) {
        score += 9;
        queryMatched = true;
      }
    }
    if (matchedTopicKeywords.size > 0) {
      for (const kw of matchedTopicKeywords) {
        if (chunk.normContent.includes(kw)) {
          score += 5;
          queryMatched = true;
        }
      }
    }

    if (queryBigrams.size > 0) {
      const itemBigrams = item.bigrams ?? (item.bigrams = getBigrams(chunk.normContent));
      let bigramHits = 0;
      for (const bg of queryBigrams) {
        if (itemBigrams.has(bg)) bigramHits += 1;
      }
      if (bigramHits >= 2) queryMatched = true;
      score += Math.min(18, bigramHits * 2.2);
    }

    // 命盘硬特征匹配
    let starHitCount = 0;
    for (const star of chartFeatures.mingStars) {
      if (item.stars.has(star)) {
        score += item.headingStars.has(star) ? 11 : 7;
        starHitCount += 1;
      }
    }
    for (const star of chartFeatures.shenStars) {
      if (!chartFeatures.mingStars.has(star) && item.stars.has(star)) {
        score += 5;
        starHitCount += 1;
      }
    }
    for (const star of chartFeatures.sanFangStars) {
      if (!chartFeatures.mingStars.has(star) && !chartFeatures.shenStars.has(star) && item.stars.has(star)) {
        score += 3;
        starHitCount += 1;
      }
    }
    if (starHitCount > 4) {
      score -= (starHitCount - 4) * 2;
    }

    for (const pat of chartFeatures.patternNames) {
      if (chunk.normContent.includes(pat)) score += 12;
    }

    if (item.sihua.has('化忌')) {
      for (const jiStar of chartFeatures.jiStars) {
        if (item.stars.has(jiStar)) score += 8;
      }
      for (const jiPal of chartFeatures.jiPalaces) {
        if (item.palaces.has(jiPal)) score += 6;
      }
    }

    if (chartFeatures.ziweiBranch && chunk.normContent.includes(`紫微在${chartFeatures.ziweiBranch}`)) {
      score += 10;
    }

    const hasSpecificTopic =
      matchedTopicKeywords.size > 0 || queryStars.length > 0 || queryPalaces.length > 0;
    if (hasSpecificTopic && !queryMatched) {
      score *= 0.45;
    }

    if (score <= 8) continue;

    if (chunk.content.length >= 90 && chunk.content.length <= 460) {
      score += 2.5;
    }

    const effectiveWeight = item.isClassicOrGeo && wantsClassics ? Math.max(chunk.weight, 1.1) : chunk.weight;
    score *= effectiveWeight;

    candidates.push({
      docId: chunk.docId,
      title: chunk.title,
      category: chunk.category,
      relPath: chunk.relPath,
      heading: chunk.heading,
      snippet: chunk.content,
      score,
      bigrams: item.bigrams ?? (item.bigrams = getBigrams(chunk.normContent)),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const distinctDocsCount = new Set(candidates.map(c => c.docId)).size;

  const selected: DynamicLibrarySnippet[] = [];
  const selectedBigrams: Set<string>[] = [];
  const docCounts = new Map<string, number>();
  let usedChars = 0;

  for (const cand of candidates) {
    if (selected.length >= limit) break;
    const perDocCap =
      distinctDocsCount < 2
        ? limit
        : cand.category === '旧资料库' && !wantsClassics
          ? 1
          : 2;
    if ((docCounts.get(cand.docId) ?? 0) >= perDocCap) continue;
    if (selected.length > 0 && usedChars + cand.snippet.length > maxChars) continue;

    let duplicate = false;
    for (const prev of selectedBigrams) {
      if (bigramSimilarity(cand.bigrams, prev) > 0.62) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) continue;

    const clippedSnippet =
      cand.snippet.length > maxChars ? `${cand.snippet.slice(0, maxChars - 1)}…` : cand.snippet;

    selected.push({
      docId: cand.docId,
      title: cand.title,
      category: cand.category,
      relPath: cand.relPath,
      heading: cand.heading,
      snippet: clippedSnippet,
    });
    selectedBigrams.push(cand.bigrams);
    docCounts.set(cand.docId, (docCounts.get(cand.docId) ?? 0) + 1);
    usedChars += clippedSnippet.length;
  }

  return selected;
}

interface ExtractedChartFeatures {
  mingStars: Set<string>;
  shenStars: Set<string>;
  sanFangStars: Set<string>;
  jiStars: Set<string>;
  jiPalaces: Set<string>;
  patternNames: Set<string>;
  ziweiBranch: string;
}

function extractChartFeatures(chart: ZiweiChart): ExtractedChartFeatures {
  const palaceMap = new Map(chart.palaces.map(p => [p.branch, p]));
  const mingPalace = palaceMap.get(chart.mingGongBranch);
  const shenPalace = palaceMap.get(chart.shenGongBranch);

  const mingStars = new Set((mingPalace?.stars ?? []).filter(s => s.type !== 'minor').map(s => s.name));
  const shenStars = new Set((shenPalace?.stars ?? []).filter(s => s.type !== 'minor').map(s => s.name));

  // Include opposite palace stars when ming palace has no major stars
  if (mingPalace && mingPalace.stars.every(s => s.type !== 'major')) {
    const opp = palaceMap.get((chart.mingGongBranch + 6) % 12);
    for (const s of opp?.stars ?? []) {
      if (s.type === 'major') mingStars.add(s.name);
    }
  }

  const sanFangBranches = [
    chart.mingGongBranch,
    (chart.mingGongBranch + 4) % 12,
    (chart.mingGongBranch + 8) % 12,
    (chart.mingGongBranch + 6) % 12,
  ];
  const sanFangStars = new Set<string>();
  for (const b of sanFangBranches) {
    const p = palaceMap.get(b);
    if (!p) continue;
    for (const s of p.stars) {
      if (s.type !== 'minor') sanFangStars.add(s.name);
    }
  }

  const jiStars = new Set<string>();
  const jiPalaces = new Set<string>();
  for (const p of chart.palaces) {
    for (const s of p.stars) {
      if (s.siHua === '忌') {
        jiStars.add(s.name);
        jiPalaces.add(p.name);
      }
    }
  }

  const patternNames = new Set(detectPatterns(chart).map(p => p.name));
  return {
    mingStars,
    shenStars,
    sanFangStars,
    jiStars,
    jiPalaces,
    patternNames,
    ziweiBranch: BRANCHES[chart.ziweiPos] ?? '',
  };
}

/**
 * Pure chunk scorer and selector for dynamic retrieval across markdown/text library docs.
 * Deduplicates near-identical chunks and enforces `limit` and `maxChars` budgets.
 */
export function scoreChunksForQuery(
  docs: Array<
    Pick<LibraryDocFull, 'docId' | 'title' | 'category' | 'relPath' | 'contentMd' | 'isText'> & {
      deletedAt?: number | null;
    }
  >,
  query: string,
  chart: ZiweiChart,
  opts?: { limit?: number; maxChars?: number; includeCornellNotes?: boolean }
): DynamicLibrarySnippet[] {
  const limit = Math.max(1, Math.min(10, opts?.limit ?? 5));
  const maxChars = Math.max(200, opts?.maxChars ?? 2400);
  const includeCornellNotes = opts?.includeCornellNotes ?? false;

  const normQuery = normalizeSearchText(query ?? '');
  const queryBigrams = getBigrams(normQuery);
  const queryStars = SEARCH_STAR_NAMES.filter(s => normQuery.includes(s));
  const queryPalaces = SEARCH_PALACE_NAMES.filter(p => normQuery.includes(p));
  const querySiHua = ['化禄', '化权', '化科', '化忌'].filter(sh => normQuery.includes(sh));
  const matchedTopicKeywords = new Set<string>();
  for (const [, re, words] of TOPIC_KEYWORDS) {
    if (re.test(normQuery)) {
      for (const w of words) matchedTopicKeywords.add(w);
    }
  }

  const wantsClassics = /易经|周易|卦|六壬|罗盘|阳宅|风水|地纪|地脉|买房|搬家|户型|朝向/.test(normQuery);
  const wantsTables = /安星表|规则表|口径|庙旺|长生表|闰月/.test(normQuery);
  const chartFeatures = extractChartFeatures(chart);

  interface ScoredCandidate {
    docId: string;
    title: string;
    category: string;
    relPath: string;
    heading: string;
    snippet: string;
    score: number;
    bigrams: Set<string>;
  }

  const candidates: ScoredCandidate[] = [];

  for (const doc of docs) {
    if (!doc.isText || doc.deletedAt != null || !doc.contentMd) continue;
    if (!shouldIncludeDocInDynamicRetrieval(doc.relPath, includeCornellNotes)) continue;

    const normDocPath = doc.relPath.replace(/\\/g, '/');
    const categoryMultiplier =
      wantsClassics && (doc.category === '旧资料库' || isGeoOrFengshuiDoc(normDocPath))
        ? 1.1
        : getBaseWeightForDoc(doc.relPath, doc.category);

    const chunks = splitTextIntoChunks(doc.contentMd, doc.title);
    for (const chunk of chunks) {
      if (chunk.isTableHeavy && !wantsTables) continue;

      const normChunk = normalizeSearchText(`${chunk.heading}\n${chunk.text}`);
      const normForStarMatch = normChunk.replace(/紫微斗[数术]/g, '');
      const normHeadingForStarMatch = normalizeSearchText(chunk.heading).replace(/紫微斗[数术]/g, '');
      let score = 0;
      let queryMatched = false;

      // 1. Explicit query signals
      for (const star of queryStars) {
        if (normForStarMatch.includes(star)) {
          score += normHeadingForStarMatch.includes(star) ? 14 : 9;
          queryMatched = true;
        }
      }
      for (const palace of queryPalaces) {
        if (normChunk.includes(palace)) {
          score += chunk.heading.includes(palace) ? 14 : 9;
          queryMatched = true;
        }
      }
      for (const sh of querySiHua) {
        if (normChunk.includes(sh)) {
          score += 8;
          queryMatched = true;
        }
      }
      for (const kw of matchedTopicKeywords) {
        if (normChunk.includes(kw)) {
          score += 7;
          queryMatched = true;
        }
      }

      const chunkBigrams = getBigrams(normChunk);
      if (queryBigrams.size > 0) {
        let bigramHits = 0;
        for (const bg of queryBigrams) {
          if (chunkBigrams.has(bg)) bigramHits += 1;
        }
        if (bigramHits >= 2) queryMatched = true;
        score += Math.min(18, bigramHits * 2.2);
      }

      // 2. Chart signals
      let starHitCount = 0;
      for (const star of chartFeatures.mingStars) {
        if (normForStarMatch.includes(star)) {
          score += normHeadingForStarMatch.includes(star) ? 11 : 7;
          starHitCount += 1;
        }
      }
      for (const star of chartFeatures.shenStars) {
        if (!chartFeatures.mingStars.has(star) && normForStarMatch.includes(star)) {
          score += 5;
          starHitCount += 1;
        }
      }
      for (const star of chartFeatures.sanFangStars) {
        if (!chartFeatures.mingStars.has(star) && !chartFeatures.shenStars.has(star) && normForStarMatch.includes(star)) {
          score += 3;
          starHitCount += 1;
        }
      }
      if (starHitCount > 4) {
        // Avoid generic star-listing paragraphs dominating over focused rule explanations
        score -= (starHitCount - 4) * 2;
      }

      for (const pat of chartFeatures.patternNames) {
        if (normChunk.includes(pat)) score += 12;
      }

      if (normChunk.includes('化忌')) {
        for (const jiStar of chartFeatures.jiStars) {
          if (normChunk.includes(jiStar)) score += 8;
        }
        for (const jiPal of chartFeatures.jiPalaces) {
          if (normChunk.includes(jiPal)) score += 6;
        }
      }

      if (chartFeatures.ziweiBranch && normChunk.includes(`紫微在${chartFeatures.ziweiBranch}`)) {
        score += 10;
      }

      const hasSpecificTopic =
        matchedTopicKeywords.size > 0 || queryStars.length > 0 || queryPalaces.length > 0;
      if (hasSpecificTopic && !queryMatched) {
        score *= 0.45;
      }

      if (score <= 8) continue;

      if (chunk.text.length >= 90 && chunk.text.length <= 420) {
        score += 2.5;
      }

      score *= categoryMultiplier;

      const prefix =
        chunk.heading && chunk.heading !== doc.title && !chunk.text.startsWith(chunk.heading)
          ? `【${chunk.heading}】\n`
          : '';
      const snippet = `${prefix}${chunk.text}`;

      candidates.push({
        docId: doc.docId,
        title: doc.title,
        category: doc.category,
        relPath: doc.relPath,
        heading: chunk.heading,
        snippet,
        score,
        bigrams: chunkBigrams,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const distinctDocsCount = new Set(candidates.map(c => c.docId)).size;

  const selected: DynamicLibrarySnippet[] = [];
  const selectedBigrams: Set<string>[] = [];
  const docCounts = new Map<string, number>();
  let usedChars = 0;

  for (const cand of candidates) {
    if (selected.length >= limit) break;
    const perDocCap =
      distinctDocsCount < 2
        ? limit
        : cand.category === '旧资料库' && !wantsClassics
          ? 1
          : 2;
    if ((docCounts.get(cand.docId) ?? 0) >= perDocCap) continue;
    if (selected.length > 0 && usedChars + cand.snippet.length > maxChars) continue;

    let duplicate = false;
    for (const prev of selectedBigrams) {
      if (bigramSimilarity(cand.bigrams, prev) > 0.62) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) continue;

    const clippedSnippet =
      cand.snippet.length > maxChars ? `${cand.snippet.slice(0, maxChars - 1)}…` : cand.snippet;

    selected.push({
      docId: cand.docId,
      title: cand.title,
      category: cand.category,
      relPath: cand.relPath,
      heading: cand.heading,
      snippet: clippedSnippet,
    });
    selectedBigrams.push(cand.bigrams);
    docCounts.set(cand.docId, (docCounts.get(cand.docId) ?? 0) + 1);
    usedChars += clippedSnippet.length;
  }

  return selected;
}

const AUTO_SCAN_THROTTLE_MS = 3000;
const lastAutoScanByRoot = new Map<string, number>();

/**
 * Retrieves top relevant excerpts from local textbooks, calibration specs, and user-added docs
 * to enrich AI chart interpretation prompts. Automatically triggers throttled incremental scan
 * so newly dropped markdown/text docs take effect without manual rescan.
 */
export function retrieveDynamicLibrarySnippets(
  query: string,
  chart: ZiweiChart,
  opts?: {
    limit?: number;
    maxChars?: number;
    rootDir?: string;
    db?: LibraryDbAdapter;
    events?: LibraryEventsAdapter;
    forceScan?: boolean;
    useLinearBaseline?: boolean;
    includeCornellNotes?: boolean;
  }
): DynamicLibrarySnippet[] {
  const rootDir = opts?.rootDir ?? process.cwd();
  const resolvedRoot = path.resolve(rootDir);
  const limit = Math.max(1, Math.min(10, opts?.limit ?? 5));
  const maxChars = Math.max(200, opts?.maxChars ?? 2400);
  const includeCornellNotes = opts?.includeCornellNotes ?? false;

  try {
    const db = opts?.db ?? getDefaultDb();
    const now = Date.now();
    const lastScanAt = lastAutoScanByRoot.get(resolvedRoot) ?? 0;

    // Fast path: check warm GlobalChunkCacheState first when no scan is due
    const peekState =
      opts?.forceScan === true ? null : getPeekChunkCacheState(db);
    const cacheHasItems = Boolean(peekState && peekState.items.length > 0);
    const shouldAutoScan =
      opts?.forceScan === true ||
      (!cacheHasItems &&
        db.listLibraryDocs({ includeDeleted: false, includeContent: false }).length === 0) ||
      (!opts?.db && opts?.forceScan !== false && now - lastScanAt >= AUTO_SCAN_THROTTLE_MS);

    if (shouldAutoScan) {
      ensureLibraryScanned({ rootDir, db, events: opts?.events });
      lastAutoScanByRoot.set(resolvedRoot, now);
      if (!opts?.db) {
        startLibraryWatcher(rootDir, { db, events: opts?.events });
      }
    }

    const state = shouldAutoScan || !peekState ? getCachedChunkState(db) : peekState;
    if (state && state.items.length > 0) {
      const normQuery = normalizeSearchText(query ?? '');

      if (!opts?.useLinearBaseline) {
        const chartFp = computeChartFingerprint(chart);
        const lruKey = `${limit}|${maxChars}|${includeCornellNotes ? 1 : 0}|${normQuery}|${chartFp}`;
        const cached = state.lruCache.get(lruKey);
        if (cached) {
          return cached.slice();
        }

        const queryStars = SEARCH_STAR_NAMES.filter(s => normQuery.includes(s));
        const queryPalaces = SEARCH_PALACE_NAMES.filter(p => normQuery.includes(p));
        const chartFeatures = getCachedChartFeatures(chart, state, chartFp);
        const ftsHitIndices = db.searchLibraryChunksFts
          ? computeInMemoryFtsIndices(
              state,
              buildFtsTerms(normQuery, queryStars, queryPalaces, chartFeatures),
              80
            )
          : [];

        const result = scorePreIndexedChunksFast(
          state,
          ftsHitIndices,
          normQuery,
          queryStars,
          queryPalaces,
          chartFeatures,
          { limit, maxChars, includeCornellNotes }
        );
        state.lruCache.set(lruKey, result);
        return result.slice();
      }

      const queryStars = SEARCH_STAR_NAMES.filter(s => normQuery.includes(s));
      const queryPalaces = SEARCH_PALACE_NAMES.filter(p => normQuery.includes(p));
      const ftsExpr = buildFtsMatchExpr(
        normQuery,
        queryStars,
        queryPalaces,
        extractChartFeatures(chart)
      );
      const ftsHitIds = new Set(
        ftsExpr && db.searchLibraryChunksFts ? db.searchLibraryChunksFts(ftsExpr, 80) : []
      );
      return scorePreIndexedChunks(state.items, ftsHitIds, query, chart, {
        limit,
        maxChars,
        includeCornellNotes,
      });
    }

    const docs = db.listLibraryDocs({ includeDeleted: false, includeContent: true });
    return scoreChunksForQuery(docs, query, chart, {
      limit,
      maxChars,
      includeCornellNotes,
    });
  } catch {
    // Graceful fallback when SQLite DB is unavailable (e.g. standalone unit checks)
    const docs = scanDirectoryToRecords(rootDir);
    return scoreChunksForQuery(docs, query, chart, {
      limit,
      maxChars,
      includeCornellNotes,
    });
  }
}
