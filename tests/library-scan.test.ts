import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import type { LibraryDocFull } from '../lib/sync/types';
import { generateChart } from '../lib/ziwei/algorithm';
import {
  buildLibraryDocId,
  categorizeLibraryPath,
  ensureLibraryScanned,
  getBaseWeightForDoc,
  getLibraryBundle,
  getLibraryManifest,
  isGeoOrFengshuiDoc,
  isPathWithinRoots,
  resolveLibraryFilePath,
  retrieveDynamicLibrarySnippets,
  scanDirectoryToRecords,
  scoreChunksForQuery,
  type LibraryDbAdapter,
  type LibraryEventsAdapter,
} from '../lib/server/library';

function createTempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-lib-test-'));
}

function writeFileEnsureDir(filePath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

class MemoryLibraryDb implements LibraryDbAdapter {
  private docs = new Map<string, LibraryDocFull>();
  private meta = new Map<string, string>();
  private version = 0;
  public upsertCalls = 0;

  getLibraryVersion(): number {
    return this.version;
  }

  bumpLibraryVersion(): number {
    this.version += 1;
    return this.version;
  }

  listLibraryDocs(opts?: {
    includeDeleted?: boolean;
    includeContent?: boolean;
    since?: number;
  }): LibraryDocFull[] {
    const includeDeleted = opts?.includeDeleted ?? false;
    const includeContent = opts?.includeContent ?? true;
    const since = opts?.since ?? 0;

    const out: LibraryDocFull[] = [];
    for (const doc of this.docs.values()) {
      if (!includeDeleted && doc.deletedAt !== null) continue;
      if (since > 0 && doc.updatedAt <= since) continue;
      out.push({
        ...doc,
        contentMd: includeContent ? doc.contentMd : '',
      });
    }
    return out.sort((a, b) => a.relPath.localeCompare(b.relPath));
  }

  getLibraryDocById(docId: string): LibraryDocFull | null {
    const doc = this.docs.get(docId);
    return doc ? { ...doc } : null;
  }

  upsertLibraryDocs(docs: LibraryDocFull[]): void {
    this.upsertCalls += 1;
    for (const doc of docs) {
      this.docs.set(doc.docId, { ...doc });
    }
  }

  markLibraryDocsDeleted(docIds: string[], deletedAt: number): void {
    for (const id of docIds) {
      const existing = this.docs.get(id);
      if (existing) {
        this.docs.set(id, {
          ...existing,
          deletedAt,
          updatedAt: deletedAt,
        });
      }
    }
  }

  getMeta(key: string): string | null {
    return this.meta.get(key) ?? null;
  }

  setMeta(key: string, value: string): void {
    this.meta.set(key, value);
  }

  seedRawDoc(doc: LibraryDocFull): void {
    this.docs.set(doc.docId, { ...doc });
  }
}

test('categorizeLibraryPath & buildLibraryDocId：目录分类与确定性 ID', () => {
  assert.equal(categorizeLibraryPath('docs/排盘口径.md'), '校勘与规范');
  assert.equal(categorizeLibraryPath('docs/命理资料/05_安斗君诀与流月流日流时校勘.md'), '校勘与规范');
  assert.equal(categorizeLibraryPath('docs/命理资料/01_你提供的教材/终稿.pdf'), '教材与笔记');
  assert.equal(categorizeLibraryPath('docs/命理资料/08_古籍原文与三纪精要/骨髓赋.md'), '教材与笔记');
  assert.equal(categorizeLibraryPath('docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P01/P01-康奈尔笔记.md'), '视频精读');
  assert.equal(categorizeLibraryPath('docs/命理资料/06_天纪逐讲原话/2上.md'), '视频精读');
  assert.equal(categorizeLibraryPath('docs/命理资料/07_三家合并精读终版/P11-三家终版断法.md'), '视频精读');
  assert.equal(categorizeLibraryPath('docs/命理资料/02_旧命理资料库/知识库/东坡易传.txt'), '旧资料库');
  assert.equal(categorizeLibraryPath('docs/命理资料/用户新加/紫微心得.md'), '新增资料');

  const id1 = buildLibraryDocId('docs/排盘口径.md');
  const id2 = buildLibraryDocId('docs/排盘口径.md');
  assert.equal(id1, id2);
  assert.match(id1, /^[0-9a-f]{16}$/);
});

test('scanDirectoryToRecords：扫描文本与附件、过滤噪音资产与隐藏文件、支持 GB18030', () => {
  const root = createTempWorkspace();
  try {
    writeFileEnsureDir(
      path.join(root, 'docs/排盘口径.md'),
      '# 排盘口径与验证\n\n本项目的紫微斗数排盘以倪海厦《天纪·天机道》终稿为唯一依据。'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/01_你提供的教材/天机道笔记.md'),
      '# 听课笔记整理\n\n- 紫微星入命需有左辅右弼相会方为大贵，孤君则劳心。'
    );
    const pdfBytes = Buffer.from('%PDF-1.4\nfake-pdf-content\n', 'utf8');
    writeFileEnsureDir(path.join(root, 'docs/命理资料/01_你提供的教材/教材终稿.pdf'), pdfBytes);

    // 视频精读文本保留，图/*.svg 与图/*.json 及上游源码目录过滤
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P01/P01-康奈尔笔记.md'),
      '# P01 笔记\n\n算命要命相同参，先假设再验证。'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P01/图/图01.svg'),
      '<svg></svg>'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P01/图/图说明.json'),
      '{}'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/04_倪海厦天纪视频精读/ziwei-doushu上游独有源码/lib/chart.ts'),
      'export const x = 1;'
    );

    // 旧资料库：data/*.json 过滤，书籍文本与 GB18030 编码支持
    writeFileEnsureDir(path.join(root, 'docs/命理资料/02_旧命理资料库/data/rules/rule.json'), '{}');
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/02_旧命理资料库/知识库/东坡易传.txt'),
      '[整理说明]\n书籍名称：《东坡易传》\n乾元亨利贞，君子以自强不息。'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/02_旧命理资料库/知识库/四柱六神.txt'),
      Buffer.from([0xCB, 0xC4, 0xD6, 0xF9, 0xC1, 0xF9, 0xC9, 0xF1]) // GB18030: "四柱六神"
    );

    // 隐藏文件与 node_modules 过滤
    writeFileEnsureDir(path.join(root, 'docs/命理资料/.DS_Store'), 'junk');
    writeFileEnsureDir(path.join(root, 'docs/命理资料/.hidden/secret.md'), '# hidden');
    writeFileEnsureDir(path.join(root, 'docs/命理资料/node_modules/pkg/readme.md'), '# pkg');

    // 用户新增资料（含 SVG，在非康奈尔笔记图目录下应保留）
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/个人补充/破军断语.md'),
      '# 破军入命秘诀\n\n破军为耗星，居命宫主人性刚果决，最喜庙旺与禄存相逢。'
    );
    writeFileEnsureDir(path.join(root, 'docs/命理资料/个人补充/命盘图.svg'), '<svg></svg>');

    const records = scanDirectoryToRecords(root, { now: 1700000000000 });
    const relPaths = [...records.map(r => r.relPath)].sort((a, b) => a.localeCompare(b));
    const expected = [
      'docs/命理资料/01_你提供的教材/天机道笔记.md',
      'docs/命理资料/01_你提供的教材/教材终稿.pdf',
      'docs/命理资料/02_旧命理资料库/知识库/东坡易传.txt',
      'docs/命理资料/02_旧命理资料库/知识库/四柱六神.txt',
      'docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P01/P01-康奈尔笔记.md',
      'docs/命理资料/个人补充/命盘图.svg',
      'docs/命理资料/个人补充/破军断语.md',
      'docs/排盘口径.md',
    ].sort((a, b) => a.localeCompare(b));

    assert.deepEqual(relPaths, expected);

    const gbkDoc = records.find(r => r.relPath.endsWith('四柱六神.txt'));
    assert.ok(gbkDoc);
    assert.equal(gbkDoc.contentMd, '四柱六神');
    assert.equal(gbkDoc.title, '四柱六神');

    const pdfDoc = records.find(r => r.relPath.endsWith('教材终稿.pdf'));
    assert.ok(pdfDoc);
    assert.equal(pdfDoc.isText, false);
    assert.equal(pdfDoc.contentMd, '');
    assert.equal(
      pdfDoc.sha256,
      crypto.createHash('sha256').update(pdfBytes).digest('hex')
    );

    const txtDoc = records.find(r => r.relPath.endsWith('东坡易传.txt'));
    assert.ok(txtDoc);
    assert.equal(txtDoc.title, '东坡易传');
    assert.equal(txtDoc.category, '旧资料库');

    const addedDoc = records.find(r => r.relPath.endsWith('破军断语.md'));
    assert.ok(addedDoc);
    assert.equal(addedDoc.title, '破军入命秘诀');
    assert.equal(addedDoc.category, '新增资料');
    assert.ok(addedDoc.excerpt.includes('破军为耗星'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('isPathWithinRoots & resolveLibraryFilePath：拦截路径穿越、同前缀越权与符号链接逃逸', () => {
  const root = createTempWorkspace();
  try {
    const materialsDir = path.join(root, 'docs/命理资料');
    const specFile = path.join(root, 'docs/排盘口径.md');
    const siblingDir = path.join(root, 'docs/命理资料2');
    const outsideSecret = path.join(root, 'secret.txt');

    writeFileEnsureDir(specFile, '# 排盘口径\n\n内容');
    writeFileEnsureDir(path.join(materialsDir, '01_你提供的教材/ok.pdf'), 'PDF');
    writeFileEnsureDir(path.join(siblingDir, 'leak.txt'), 'SECRET');
    writeFileEnsureDir(outsideSecret, 'TOP_SECRET');

    const symlinkInside = path.join(materialsDir, 'escape-link.md');
    fs.symlinkSync(outsideSecret, symlinkInside);

    const allowedRoots = [materialsDir, specFile];

    // 合法路径
    assert.equal(isPathWithinRoots(path.join(materialsDir, '01_你提供的教材/ok.pdf'), allowedRoots), true);
    assert.equal(isPathWithinRoots(specFile, allowedRoots), true);

    // 越权/穿越/前缀绕过/空字节/符号链接逃逸
    assert.equal(isPathWithinRoots(path.join(materialsDir, '../../secret.txt'), allowedRoots), false);
    assert.equal(isPathWithinRoots(path.join(siblingDir, 'leak.txt'), allowedRoots), false);
    assert.equal(isPathWithinRoots(symlinkInside, allowedRoots), false);
    assert.equal(isPathWithinRoots(`${materialsDir}/ok.pdf\0.md`, allowedRoots), false);

    // 结合 DB 的 resolveLibraryFilePath 安全校验
    const db = new MemoryLibraryDb();
    const okRel = 'docs/命理资料/01_你提供的教材/ok.pdf';
    const okId = buildLibraryDocId(okRel);
    db.seedRawDoc({
      docId: okId,
      relPath: okRel,
      category: '教材与笔记',
      title: 'ok',
      ext: '.pdf',
      sizeBytes: 3,
      mtimeMs: 1,
      sha256: 'abc',
      isText: false,
      contentMd: '',
      excerpt: '',
      updatedAt: 1,
      deletedAt: null,
    });

    const resolvedOk = resolveLibraryFilePath(okId, root, { db });
    assert.ok(resolvedOk);
    assert.equal(resolvedOk.absPath, fs.realpathSync(path.join(materialsDir, '01_你提供的教材/ok.pdf')));

    // 篡改 relPath 为穿越路径或逃逸软链，必须返回 null
    db.seedRawDoc({
      docId: 'bad-traversal',
      relPath: 'docs/命理资料/../../secret.txt',
      category: '新增资料',
      title: 'bad',
      ext: '.txt',
      sizeBytes: 10,
      mtimeMs: 1,
      sha256: 'abc',
      isText: true,
      contentMd: '',
      excerpt: '',
      updatedAt: 1,
      deletedAt: null,
    });
    assert.equal(resolveLibraryFilePath('bad-traversal', root, { db }), null);

    db.seedRawDoc({
      docId: 'bad-symlink',
      relPath: 'docs/命理资料/escape-link.md',
      category: '新增资料',
      title: 'symlink',
      ext: '.md',
      sizeBytes: 10,
      mtimeMs: 1,
      sha256: 'abc',
      isText: true,
      contentMd: '',
      excerpt: '',
      updatedAt: 1,
      deletedAt: null,
    });
    assert.equal(resolveLibraryFilePath('bad-symlink', root, { db }), null);

    // 软删除文档不可访问
    db.markLibraryDocsDeleted([okId], 2);
    assert.equal(resolveLibraryFilePath(okId, root, { db }), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ensureLibraryScanned & manifest/bundle：增量扫描、跳过未改文件、删除墓碑与版本递增', () => {
  const root = createTempWorkspace();
  try {
    const notePath = path.join(root, 'docs/命理资料/01_你提供的教材/笔记.md');
    const extraPath = path.join(root, 'docs/命理资料/新增/补充.md');
    writeFileEnsureDir(notePath, '# 紫微笔记\n\n第一版正文内容。');
    writeFileEnsureDir(extraPath, '# 补充资料\n\n贪狼入命喜火星铃星。');

    const db = new MemoryLibraryDb();
    const emitted: Array<{ event: string; data?: Record<string, unknown> }> = [];
    const events: LibraryEventsAdapter = {
      emitSyncEvent(event, data) {
        emitted.push({ event, data });
      },
    };

    // 1. 首次扫描
    const scan1 = ensureLibraryScanned({ rootDir: root, db, events, now: 1000 });
    assert.equal(scan1.added, 2);
    assert.equal(scan1.updated, 0);
    assert.equal(scan1.deleted, 0);
    assert.equal(scan1.total, 2);
    assert.equal(scan1.libraryVersion, 1);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].event, 'library-updated');
    assert.equal(db.getMeta('last_library_scan_at'), '1000');

    // Manifest 不应包含 contentMd
    const manifest1 = getLibraryManifest({ rootDir: root, db, events, now: 1001 });
    assert.equal(manifest1.docs.length, 2);
    assert.equal('contentMd' in manifest1.docs[0], false);

    // 2. 无变更二次扫描：跳过 upsert，不触发版本递增
    const upsertsBefore = db.upsertCalls;
    const scan2 = ensureLibraryScanned({ rootDir: root, db, events, now: 2000 });
    assert.equal(scan2.added, 0);
    assert.equal(scan2.updated, 0);
    assert.equal(scan2.deleted, 0);
    assert.equal(scan2.libraryVersion, 1);
    assert.equal(db.upsertCalls, upsertsBefore);
    assert.equal(emitted.length, 1);

    // 3. 修改其中 1 个文件：增量 bundle 只返回该更新文档
    writeFileEnsureDir(notePath, '# 紫微笔记\n\n第二版更新内容，新增化禄解析。');
    const futureTime = new Date(Date.now() + 2000);
    fs.utimesSync(notePath, futureTime, futureTime);

    const scan3 = ensureLibraryScanned({ rootDir: root, db, events, now: 3000 });
    assert.equal(scan3.added, 0);
    assert.equal(scan3.updated, 1);
    assert.equal(scan3.deleted, 0);
    assert.equal(scan3.libraryVersion, 2);
    assert.equal(emitted.length, 2);

    const deltaBundle = getLibraryBundle(2000, { rootDir: root, db, events, now: 3001 });
    assert.equal(deltaBundle.docs.length, 1);
    assert.equal(deltaBundle.docs[0].title, '紫微笔记');
    assert.ok(deltaBundle.docs[0].contentMd.includes('第二版更新内容'));
    assert.deepEqual(deltaBundle.deletedIds, []);

    // 4. 删除新增文件：生成墓碑并在 bundle(since) 中返回 deletedIds
    const extraId = buildLibraryDocId('docs/命理资料/新增/补充.md');
    fs.unlinkSync(extraPath);
    const scan4 = ensureLibraryScanned({ rootDir: root, db, events, now: 4000 });
    assert.equal(scan4.deleted, 1);
    assert.equal(scan4.total, 1);
    assert.equal(scan4.libraryVersion, 3);

    const deleteBundle = getLibraryBundle(3000, { rootDir: root, db, events, now: 4001 });
    assert.equal(deleteBundle.docs.length, 0);
    assert.deepEqual(deleteBundle.deletedIds, [extraId]);

    // 5. 恢复文件：重新上架并清空 deletedAt
    writeFileEnsureDir(extraPath, '# 补充资料\n\n恢复后的内容。');
    const scan5 = ensureLibraryScanned({ rootDir: root, db, events, now: 5000 });
    assert.equal(scan5.added, 1);
    assert.equal(scan5.total, 2);
    assert.equal(scan5.libraryVersion, 4);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scoreChunksForQuery & retrieveDynamicLibrarySnippets：动态召回、去重、预算控制与无目录优雅降级', () => {
  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
  });

  const mockDocs: LibraryDocFull[] = [
    {
      docId: 'doc-cornell',
      relPath: 'docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P11/P11-康奈尔笔记.md',
      category: '视频精读',
      title: 'P11 笔记',
      ext: '.md',
      sizeBytes: 200,
      mtimeMs: 1,
      sha256: '1',
      isText: true,
      contentMd: '# 紫微在丑\n\n紫微破军在丑宫守命，官禄宫贪狼化忌，切忌盲目合伙。',
      excerpt: '',
      updatedAt: 1,
      deletedAt: null,
    },
    {
      docId: 'doc-notes',
      relPath: 'docs/命理资料/01_你提供的教材/听课笔记.md',
      category: '教材与笔记',
      title: '天机道听课笔记',
      ext: '.md',
      sizeBytes: 500,
      mtimeMs: 1,
      sha256: '2',
      isText: true,
      contentMd: [
        '## 官禄与事业',
        '',
        '紫微破军在丑守命之人，事业宜靠专业掌权或体制深耕；若官禄宫贪狼化忌，切忌重资产盲目合伙经商。',
        '',
        '紫微破军在丑守命之人，事业宜靠专业掌权或体制深耕；若官禄宫贪狼化忌，切忌重资产盲目合伙经商！',
        '',
        '## 夫妻与婚姻',
        '',
        '夫妻宫若见空宫或煞星重逢，须借对宫主星同参，宜晚婚避开早年冲动。',
      ].join('\n'),
      excerpt: '',
      updatedAt: 1,
      deletedAt: null,
    },
    {
      docId: 'doc-added',
      relPath: 'docs/命理资料/新增手稿/破军专论.md',
      category: '新增资料',
      title: '破军专论',
      ext: '.md',
      sizeBytes: 300,
      mtimeMs: 1,
      sha256: '3',
      isText: true,
      contentMd:
        '# 破军事业诀\n\n破军守命逢化禄，开创力极强，适合技术革新与独立操盘，但须防官禄宫化忌带来的中途破耗。',
      excerpt: '',
      updatedAt: 1,
      deletedAt: null,
    },
  ];

  const careerHits = scoreChunksForQuery(mockDocs, '请分析我的事业发展和适合什么工作', chart, {
    limit: 4,
    maxChars: 500,
  });

  assert.ok(careerHits.length >= 1 && careerHits.length <= 4);
  // 不得重复召回标准 Pxx-康奈尔笔记.md
  assert.equal(
    careerHits.some(h => h.docId === 'doc-cornell'),
    false
  );
  // 应命中新增资料或听课笔记中的事业段落，且对近似重复段去重
  assert.ok(careerHits.some(h => h.docId === 'doc-added' || h.docId === 'doc-notes'));
  const notesCount = careerHits.filter(h => h.docId === 'doc-notes' && h.snippet.includes('盲目合伙')).length;
  assert.ok(notesCount <= 1, '高相似度重复段落应被去重');

  const totalChars = careerHits.reduce((acc, s) => acc + s.snippet.length, 0);
  assert.ok(totalChars <= 500, `总字符数 ${totalChars} 应不超过 maxChars=500`);

  // 空目录降级测试：无 docs 目录时返回空数组而不抛异常
  const emptyRoot = createTempWorkspace();
  try {
    const emptyHits = retrieveDynamicLibrarySnippets('事业运如何', chart, {
      rootDir: emptyRoot,
      db: new MemoryLibraryDb(),
    });
    assert.deepEqual(emptyHits, []);
  } finally {
    fs.rmSync(emptyRoot, { recursive: true, force: true });
  }
});

test('工作区真实 docs/命理资料 扫描完整性与检索质量验证', () => {
  const docsDir = path.join(process.cwd(), 'docs/命理资料');
  if (!fs.existsSync(docsDir)) return;

  const records = scanDirectoryToRecords(process.cwd());
  const relSet = new Set(records.map(r => r.relPath));

  assert.equal(relSet.has('docs/排盘口径.md'), true);
  assert.equal(relSet.has('docs/命理资料/01_你提供的教材/倪海厦-天纪-天机道终稿-简体.md'), true);
  assert.equal(relSet.has('docs/命理资料/01_你提供的教材/倪海厦-天纪-天机道-听课笔记.md'), true);
  assert.equal(relSet.has('docs/命理资料/05_安斗君诀与流月流日流时校勘.md'), true);
  assert.equal(relSet.has('docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P01/P01-康奈尔笔记.md'), true);
  assert.equal(relSet.has('docs/命理资料/06_天纪逐讲原话/2上.md'), true);
  assert.equal(relSet.has('docs/命理资料/07_三家合并精读终版/P11-三家终版断法.md'), true);
  assert.equal(relSet.has('docs/命理资料/08_古籍原文与三纪精要/骨髓赋.md'), true);
  assert.equal(relSet.has('docs/命理资料/08_古籍原文与三纪精要/天纪精要.md'), true);

  // 确保原始图/JSON提取文件与上游源码目录被过滤
  assert.equal(
    records.some(r => r.relPath.includes('ziwei-doushu上游独有源码')),
    false
  );
  assert.equal(
    records.some(r => r.relPath.includes('康奈尔笔记/') && r.relPath.includes('/图/')),
    false
  );

  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
  });
  const snippets = scoreChunksForQuery(records, '请分析感情婚姻运与夫妻宫', chart, {
    limit: 8,
    maxChars: 3600,
  });
  assert.ok(snippets.length >= 1 && snippets.length <= 8);
  assert.ok(snippets.some(s => s.category === '教材与笔记'));

  const classicSnippets = scoreChunksForQuery(
    records,
    '紫微帝座 左辅右弼 骨髓赋 半空折翅 廉贞贪狼',
    chart,
    { limit: 8, maxChars: 3600 }
  );
  assert.ok(
    classicSnippets.some(
      s =>
        s.relPath.includes('08_古籍原文与三纪精要/') ||
        s.relPath.includes('07_三家合并精读终版/') ||
        s.relPath.includes('06_天纪逐讲原话/')
    ),
    '应检索命中新导入的古籍、三家终版或逐讲原话'
  );
});

test('安全过滤与热增扫描：排除人纪精要/LICENSE，并在已有库时自动扫入新增文档', () => {
  const root = createTempWorkspace();
  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
  });

  try {
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/08_古籍原文与三纪精要/人纪精要.md'),
      '# 倪海厦《人纪》学习提纲\n\n## 紫微与针灸方剂\n\n紫微星紫微斗数事业官禄配白带丸与经方剂量参考说明。'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/06_天纪逐讲原话/LICENSE.md'),
      '# 许可协议\n\n紫微斗数 CC BY-NC-SA 4.0 许可文本长度超过三十字用于测试排除。'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/08_古籍原文与三纪精要/骨髓赋.md'),
      '# 《骨髓赋》\n\n## 总论篇\n\n紫微为君，以左辅右弼为相。天府为臣，以禄存为府库。官禄宫喜权星入命。'
    );

    const db = new MemoryLibraryDb();
    ensureLibraryScanned({ rootDir: root, db });
    assert.equal(db.listLibraryDocs().length, 3);

    const safeHits = retrieveDynamicLibrarySnippets('紫微 官禄 白带丸 许可', chart, {
      rootDir: root,
      db,
      forceScan: true,
    });
    assert.equal(
      safeHits.some(h => h.relPath.endsWith('人纪精要.md') || h.relPath.endsWith('LICENSE.md')),
      false,
      '人纪精要与 LICENSE 不得进入 AI 命理解盘召回'
    );

    // 模拟服务运行中用户往目录放入全新笔记（无需手工刷新），再次提问即可自动检出
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/个人笔记/独门补充.md'),
      '# 独门紫微补充\n\n## 破军事业诀\n\n命坐廉贞破军遇官禄化权时，宜走一线开拓或军警工程，不宜安于文职守成。'
    );
    const hotHits = retrieveDynamicLibrarySnippets('请看官禄事业与破军', chart, {
      rootDir: root,
      db,
      forceScan: true,
    });
    assert.ok(
      hotHits.some(h => h.relPath.endsWith('独门补充.md')),
      '已有数据库状态下新增文档应被提问触发的增量扫描立即召回'
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('SQLite 集成验证（若 backend-sync 的 lib/server/db.ts 已合并则自动执行）', () => {
  const dbModulePath = path.join(process.cwd(), 'lib/server/db.ts');
  if (!fs.existsSync(dbModulePath)) {
    // 独立并行分支阶段 db.ts 尚未合入，纯函数与内存适配器测试已全覆盖
    return;
  }

  const req = createRequire(import.meta.url);
  const dbMod = req('../lib/server/db') as LibraryDbAdapter & {
    closeDbForTesting?: () => void;
  };
  const eventsMod = req('../lib/server/events') as LibraryEventsAdapter;

  const root = createTempWorkspace();
  const prevDbPath = process.env.ZIWEI_DB_PATH;
  const testDbPath = path.join(root, 'test-library.db');
  process.env.ZIWEI_DB_PATH = testDbPath;
  dbMod.closeDbForTesting?.();

  try {
    writeFileEnsureDir(path.join(root, 'docs/排盘口径.md'), '# 排盘口径\n\n以《天机道》为准。');
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/01_你提供的教材/笔记.md'),
      '# 紫微笔记\n\n紫微破军在丑守命，喜遇吉星。'
    );

    const scan = ensureLibraryScanned({ rootDir: root, db: dbMod, events: eventsMod });
    assert.equal(scan.added, 2);
    assert.equal(scan.libraryVersion, 1);

    const manifest = getLibraryManifest({ rootDir: root, db: dbMod, events: eventsMod });
    assert.equal(manifest.docs.length, 2);

    const bundle = getLibraryBundle(0, { rootDir: root, db: dbMod, events: eventsMod });
    assert.equal(bundle.docs.length, 2);

    const resolved = resolveLibraryFilePath(manifest.docs[0].docId, root, { db: dbMod });
    assert.ok(resolved);

    // 验证 SQLite 预切块与 FTS5 倒排索引自动落库，以及统一转译资料库分类/安全排除
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/09_统一转译资料库/转译清单.md'),
      '# 统一转译资料库清单\n\n官禄事业测试文本超过三十字但不允许进入检索。'
    );
    writeFileEnsureDir(
      path.join(root, 'docs/命理资料/09_统一转译资料库/天纪笔记/旧笔记测试_abc123.md'),
      '# 旧笔记测试\n\n## 紫微破军与官禄\n\n紫微破军同在丑宫守命时，三方见权禄则利于开创实业。'
    );
    const rescan = ensureLibraryScanned({ rootDir: root, db: dbMod, events: eventsMod });
    assert.equal(rescan.added, 2);

    const chart = generateChart({
      year: 2003,
      month: 6,
      day: 8,
      hour: 5,
      gender: 'male',
    });
    const hits = retrieveDynamicLibrarySnippets('紫微破军 官禄 开创实业', chart, {
      rootDir: root,
      db: dbMod,
      forceScan: false,
    });
    assert.ok(hits.some(h => h.relPath.endsWith('旧笔记测试_abc123.md')), 'SQLite 预切块应命中统一转译旧笔记');
    assert.equal(
      hits.some(h => h.relPath.endsWith('转译清单.md')),
      false,
      '转译清单.md 不得进入 AI 检索'
    );
    assert.equal(
      categorizeLibraryPath('docs/命理资料/09_统一转译资料库/天纪笔记/旧笔记测试_abc123.md'),
      '教材与笔记'
    );
    assert.equal(
      categorizeLibraryPath('docs/命理资料/09_统一转译资料库/地脉风水/阳宅_123456.md'),
      '旧资料库'
    );

    // 验证「天纪笔记/」内的罗盘/地脉风水书在非风水问询中被降权至 0.72，不挤占紫微原典
    assert.equal(
      isGeoOrFengshuiDoc('docs/命理资料/09_统一转译资料库/天纪笔记/罗经易解_a6b9b7.md'),
      true
    );
    assert.equal(
      getBaseWeightForDoc('docs/命理资料/09_统一转译资料库/天纪笔记/罗经易解_a6b9b7.md', '教材与笔记'),
      0.72
    );
    assert.equal(
      getBaseWeightForDoc('docs/命理资料/09_统一转译资料库/天纪笔记/天纪笔记jeff个人整理_6f355f.md', '教材与笔记'),
      1.15
    );
  } finally {
    dbMod.closeDbForTesting?.();
    if (prevDbPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevDbPath;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
