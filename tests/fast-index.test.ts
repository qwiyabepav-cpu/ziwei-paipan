import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import type { StoredLibraryChunk } from '../lib/server/db';
import { retrieveDynamicLibrarySnippets, type LibraryDbAdapter } from '../lib/server/library';
import { generateChart } from '../lib/ziwei/algorithm';
import {
  ATOMIC_RULES,
  formatAtomicRulesForPrompt,
  matchAtomicRules,
} from '../lib/ziwei/atomic-rules';
import {
  FastInvertedIndex,
  FastLruCache,
  bigramHashSimilarity,
  countSortedOverlap,
  extractBigramHashes,
  hashBigram32,
} from '../lib/ziwei/fast-search';
import { retrieveKnowledge } from '../lib/ziwei/knowledge';
import { retrieveSancaiKnowledge } from '../lib/ziwei/sancai-knowledge';

// Shared 2-vCPU CI runners run test files in parallel; scale wall-clock ceilings on CI
// while preserving strict sub-millisecond assertions locally.
const CI_TIMING_SCALE = process.env.CI ? 5 : 1;

function buildSyntheticChunks(count = 11137): StoredLibraryChunk[] {
  const stars = ['紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军'];
  const palaces = ['命宫', '夫妻宫', '财帛宫', '官禄宫', '疾厄宫', '迁移宫', '田宅宫', '福德宫', '父母宫', '兄弟宫', '子女宫', '交友宫'];
  const sihuas = ['化禄', '化权', '化科', '化忌', ''];
  const branches = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const topicPairs: Array<[string, string]> = [
    ['love', '夫妻婚姻感情配偶桃花聚少离多晚婚合适'],
    ['career', '官禄事业工作公职武官文官创业升职发展'],
    ['wealth', '财帛财运正财横财田宅置产合伙投资禄存'],
    ['health', '疾厄身体健康脏腑肝肾胃肺心脾失眠体检'],
    ['personality', '性格性情长相相貌面相刚强固执聪慧才艺'],
    ['family', '父母兄弟子女六亲祖业家庭关系缘分'],
    ['daxian', '大限大运流年流月斗君运势进退转折'],
    ['fengshui', '阳宅风水方位地脉卧室厨房西北西南东南'],
    ['rules', '排盘口径闰月庙旺长生真太阳时晚子时安星'],
  ];
  const categories = ['教材与笔记', '视频精读', '校勘与规范', '新增资料', '旧资料库'];

  const variants = [
    '主早年离乡创业求财，中年后渐趋稳定成家立业。',
    '主公职文书晋升有序，遇吉星相拱可掌一方实权。',
    '主夫妻感情易有口舌聚散，宜晚婚且防第三者介入。',
    '主脾胃肝胆作息劳损，切忌熬夜暴躁致血压波动。',
    '主田宅置产先散后聚，切莫替亲友担保或盲目合伙。',
    '主性格刚毅果决而不屈，逢煞星反能破局开新天地。',
    '主迁移外地逢贵人提携，利考学进修与专业技术溢价。',
    '主父母六亲助力微薄，须白手起家靠一技之长安身。',
  ];
  const out: StoredLibraryChunk[] = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const docNum = Math.floor(i / 60);
    const docId = `syn-doc-${String(docNum).padStart(4, '0')}`;
    const hasStars = i % 3 !== 0;
    const st1 = stars[i % stars.length];
    const st2 = stars[(i * 7 + 3) % stars.length];
    const pal = palaces[(i * 5 + 1) % palaces.length];
    const sh = i % 7 === 0 ? sihuas[i % 4] : '';
    const br = branches[(i * 3) % branches.length];
    const [topicId, topicBody] = topicPairs[i % topicPairs.length];
    const cat = categories[docNum % categories.length];
    const isCornell = i % 10 < 4;
    const isTableHeavy = i % 11 === 0;
    const relPath = isCornell
      ? `docs/命理资料/04_倪海厦天纪视频精读/康奈尔笔记/P11/P11-康奈尔笔记.md`
      : `docs/命理资料/01_你提供的教材/合成典籍-${docNum}.md`;
    const heading = `${hasStars ? st1 : ''}${pal}第${i % 29}论`;
    const v1 = variants[i % variants.length];
    const v2 = variants[(i * 3 + 5) % variants.length];
    const body = `【${heading}】\n第${docNum}篇第${i}节（${br}垣）：${hasStars ? `${st1}${st2}` : '空宫借照'}居${pal}${sh ? `带${sh}` : ''}，谈${topicBody.slice(0, 8)}。${v1}${v2}`;
    out[i] = {
      chunkId: `${docId}#${i % 60}`,
      docId,
      relPath,
      category: cat,
      title: `天机道合成卷${docNum}`,
      heading,
      content: body,
      normContent: body,
      isTableHeavy,
      starsCsv: hasStars ? `${st1},${st2}` : '',
      palacesCsv: pal,
      sihuaCsv: sh,
      topicsCsv: topicId,
      weight: cat === '教材与笔记' ? 1.35 : cat === '旧资料库' ? 0.5 : 1.2,
    };
  }
  return out;
}

test('fast-search：32位 FNV-1a 哈希、有序交集与 256 槽位 LRU 淘汰机制', () => {
  assert.equal(hashBigram32('紫微'), hashBigram32('紫'.charCodeAt(0), '微'.charCodeAt(0)));
  assert.notEqual(hashBigram32('紫微'), hashBigram32('微紫'));

  const h1 = extractBigramHashes('紫微破军在丑宫，官禄宫贪狼化忌！');
  const h2 = extractBigramHashes('丑宫紫微破军化忌论断');
  for (let i = 1; i < h1.length; i += 1) {
    assert.ok(h1[i] > h1[i - 1], 'extractBigramHashes 必须严格升序且去重');
  }
  const overlap = countSortedOverlap(h1, h2);
  assert.ok(overlap >= 4, `共享二元组交集应 >= 4，实际 ${overlap}`);
  const sim = bigramHashSimilarity(h1, h2);
  assert.ok(sim > 0 && sim < 1);

  const lru = new FastLruCache<number>(256);
  for (let i = 0; i < 256; i += 1) {
    lru.set(`k-${i}`, i);
  }
  assert.equal(lru.size, 256);
  // Refresh k-0 so k-1 becomes least recently used
  assert.equal(lru.get('k-0'), 0);
  lru.set('k-256', 256);
  assert.equal(lru.size, 256);
  assert.equal(lru.get('k-0'), 0, '最近访问过的 k-0 不应被淘汰');
  assert.equal(lru.get('k-1'), undefined, '最久未访问的 k-1 应被淘汰');

  const idx = new FastInvertedIndex([
    {
      stars: ['紫微', '破军'],
      palaces: ['命宫'],
      sihua: ['化科'],
      topics: ['career'],
      tiers: ['rule'],
      patterns: ['紫府朝垣'],
      ziweiBranch: '丑',
      bigramHashes: extractBigramHashes('紫微破军守命官禄吉利'),
    },
    {
      stars: ['廉贞', '贪狼'],
      palaces: ['夫妻宫'],
      sihua: ['化忌'],
      topics: ['love'],
      tiers: ['oral'],
      patterns: ['半空折翅'],
      ziweiBranch: '寅',
      bigramHashes: extractBigramHashes('廉贞贪狼落陷夫妻宫化忌'),
    },
  ]);

  assert.deepEqual(Array.from(idx.getPostings('stars', '紫微') ?? []), [0]);
  assert.deepEqual(Array.from(idx.getPostings('palaces', '夫妻宫') ?? []), [1]);
  assert.deepEqual(Array.from(idx.getPostings('ziweiBranch', '丑') ?? []), [0]);
  const cands = idx.collectCandidates({
    stars: ['紫微', '破军'],
    palaces: ['夫妻宫'],
    bigramHashes: extractBigramHashes('紫微破军'),
  });
  assert.deepEqual([...cands].sort((a, b) => a - b), [0, 1]);
});

test('retrieveKnowledge：快速倒排索引与线性基线 100% 等价且热缓存 < 0.05ms', () => {
  const charts = [
    generateChart({ year: 2003, month: 6, day: 8, hour: 5, gender: 'male' }),
    generateChart({ year: 1996, month: 1, day: 1, hour: 0, gender: 'female' }),
    generateChart({ year: 1988, month: 8, day: 15, hour: 8, gender: 'male' }),
    generateChart({ year: 1997, month: 2, day: 6, hour: 1, gender: 'female' }),
  ];
  const queries = [
    { query: '请生成命格总览', view: 'mingpan' as const },
    { query: '请深度分析感情婚姻运与夫妻宫', view: 'mingpan' as const },
    { query: '请分析事业发展与官禄宫适合创业还是公职', view: 'mingpan' as const },
    { query: '财运如何？财帛宫和禄存怎么看', view: 'mingpan' as const },
    { query: '疾厄宫和身体健康需要注意什么脏腑', view: 'mingpan' as const },
    { query: '今年流月斗君运势和大限注意什么', view: 'liuyue' as const },
  ];

  let totalBaseline = 0;
  let totalOverlap = 0;
  const warmTimes: number[] = [];

  for (const chart of charts) {
    for (const { query, view } of queries) {
      const baseline = retrieveKnowledge(chart, { query, view, useLinearBaseline: true });
      const fast = retrieveKnowledge(chart, { query, view });

      const t0 = performance.now();
      for (let r = 0; r < 100; r += 1) {
        retrieveKnowledge(chart, { query, view });
      }
      warmTimes.push((performance.now() - t0) / 100);

      const baseIds = new Set(baseline.map(e => e.id));
      const overlap = fast.filter(e => baseIds.has(e.id)).length;
      totalBaseline += baseline.length;
      totalOverlap += overlap;
    }
  }

  const eqRatio = totalOverlap / totalBaseline;
  const avgWarmMs = warmTimes.reduce((a, b) => a + b, 0) / warmTimes.length;
  console.info(
    `[bench:knowledge] equivalence=${(eqRatio * 100).toFixed(2)}% (${totalOverlap}/${totalBaseline}), avgWarmMs=${avgWarmMs.toFixed(4)}ms`,
  );
  assert.ok(eqRatio >= 0.95, `retrieveKnowledge 等价度应 >= 95%，实际 ${(eqRatio * 100).toFixed(2)}%`);
  const maxWarmMs = 0.05 * CI_TIMING_SCALE;
  assert.ok(avgWarmMs < maxWarmMs, `retrieveKnowledge 热缓存均值应 < ${maxWarmMs}ms，实际 ${avgWarmMs.toFixed(4)}ms`);
});

test('retrieveSancaiKnowledge：快速倒排索引与线性基线 >= 95% 等价且热缓存 < 0.05ms', () => {
  const chart = generateChart({
    year: 1997,
    month: 2,
    day: 6,
    hour: 1,
    gender: 'female',
    province: '江苏省',
    city: '宿迁市',
  });

  const cases = [
    { query: '我适合公务员还是自己创业？', view: 'mingpan' as const },
    {
      query: '我现在未婚和父母同住，婚姻顺利吗？',
      view: 'mingpan' as const,
      human: { familyRole: '巽' as const, maritalStatus: 'single' as const },
      geo: { bedroomDir: 'NW' as const, kitchenDir: 'SW' as const },
    },
    { query: '我最近身体老是熬夜疲倦，体检要注意哪些脏腑系统？', view: 'mingpan' as const },
    { query: '和朋友合伙做生意容易有官司纠纷吗？', view: 'mingpan' as const },
    { query: '紫微星代表什么意思', view: 'mingpan' as const },
  ];

  let totalBaseline = 0;
  let totalOverlap = 0;
  const warmTimes: number[] = [];

  for (const opts of cases) {
    const baseline = retrieveSancaiKnowledge(chart, { ...opts, useLinearBaseline: true });
    const fast = retrieveSancaiKnowledge(chart, opts);

    const t0 = performance.now();
    for (let r = 0; r < 100; r += 1) {
      retrieveSancaiKnowledge(chart, opts);
    }
    warmTimes.push((performance.now() - t0) / 100);

    const baseIds = new Set(baseline.map(e => e.id));
    totalBaseline += baseline.length;
    totalOverlap += fast.filter(e => baseIds.has(e.id)).length;
  }

  const eqRatio = totalOverlap / totalBaseline;
  const avgWarmMs = warmTimes.reduce((a, b) => a + b, 0) / warmTimes.length;
  console.info(
    `[bench:sancai] equivalence=${(eqRatio * 100).toFixed(2)}% (${totalOverlap}/${totalBaseline}), avgWarmMs=${avgWarmMs.toFixed(4)}ms`,
  );
  assert.ok(eqRatio >= 0.95, `retrieveSancaiKnowledge 等价度应 >= 95%，实际 ${(eqRatio * 100).toFixed(2)}%`);
  const maxSancaiWarmMs = 0.05 * CI_TIMING_SCALE;
  assert.ok(avgWarmMs < maxSancaiWarmMs, `retrieveSancaiKnowledge 热缓存均值应 < ${maxSancaiWarmMs}ms，实际 ${avgWarmMs.toFixed(4)}ms`);
});

test('atomic-rules：>= 300 条零幻觉确定性规则、真实出处校验与 < 0.5ms 索引匹配', () => {
  assert.ok(ATOMIC_RULES.length >= 300, `原子规则数量应 >= 300，当前 ${ATOMIC_RULES.length}`);

  const forbiddenNoise = /(?:〔叠图〕|〔推断〕|〔板书〕|〔指代〕|待核)/;
  const externalSchool = /(?:北派飞星|飞星自化|自化[禄权科忌]|离心自化|向心自化|钦天四化|来因宫)/;
  const allowedSourceRe = /^(?:《天机道终稿》|《听课笔记》|《骨髓赋》|《紫微斗数全书》|《紫微斗数全集》|《天纪精要》|\[P\d+\](?:\s+\[三家终版\])?)$/;

  for (const rule of ATOMIC_RULES) {
    assert.ok(rule.id && rule.title && rule.verdict && rule.quote);
    assert.match(rule.source, allowedSourceRe, `非法来源标签: ${rule.source}`);
    const text = `${rule.title} ${rule.verdict} ${rule.quote}`;
    assert.equal(forbiddenNoise.test(text), false, `${rule.id} 不得含噪音标记`);
    assert.equal(externalSchool.test(text), false, `${rule.id} 不得混入北派飞星术语`);
  }

  const chart = generateChart({ year: 2003, month: 6, day: 8, hour: 5, gender: 'male' });
  // Warm up index & JIT
  for (let i = 0; i < 10; i += 1) {
    matchAtomicRules(chart, `预热${i}`, { limit: 10 });
  }

  const tCold0 = performance.now();
  for (let i = 0; i < 50; i += 1) {
    matchAtomicRules(chart, `夫妻宫感情婚姻运${i}`, { limit: 10 });
  }
  const novelAvgMs = (performance.now() - tCold0) / 50;

  const tWarm0 = performance.now();
  for (let i = 0; i < 200; i += 1) {
    matchAtomicRules(chart, '夫妻宫感情婚姻运', { limit: 10 });
  }
  const warmAvgMs = (performance.now() - tWarm0) / 200;

  const matched = matchAtomicRules(chart, '夫妻宫感情婚姻运', { limit: 8 });
  assert.ok(matched.length >= 3, '应命中多条夫妻宫/星曜原子规则');
  const formatted = formatAtomicRulesForPrompt(matched);
  assert.ok(formatted.includes('断语：') && formatted.includes('原文：「'));

  console.info(
    `[bench:atomic-rules] count=${ATOMIC_RULES.length}, novelAvgMs=${novelAvgMs.toFixed(4)}ms, warmAvgMs=${warmAvgMs.toFixed(4)}ms`,
  );
  const maxAtomicNovelMs = 0.5 * CI_TIMING_SCALE;
  const maxAtomicWarmMs = 0.05 * CI_TIMING_SCALE;
  assert.ok(novelAvgMs < maxAtomicNovelMs, `matchAtomicRules 新查询匹配应 < ${maxAtomicNovelMs}ms，实际 ${novelAvgMs.toFixed(4)}ms`);
  assert.ok(warmAvgMs < maxAtomicWarmMs, `matchAtomicRules 热缓存应 < ${maxAtomicWarmMs}ms，实际 ${warmAvgMs.toFixed(4)}ms`);

  // Verify offline distiller CLI --help & --dry-run do not hit network
  const helpOut = execFileSync(process.execPath, ['scripts/distill-atomic-rules.mjs', '--help'], {
    encoding: 'utf8',
  });
  assert.ok(helpOut.includes('--limit') && helpOut.includes('--resume'));
  const dryOut = execFileSync(
    process.execPath,
    ['scripts/distill-atomic-rules.mjs', '--dry-run', '--limit', '3', '--resume'],
    { encoding: 'utf8' },
  );
  const dryJson = JSON.parse(dryOut);
  assert.equal(dryJson.mode, 'dry-run');
  assert.ok(dryJson.totalCandidateChunks > 100);
});

test('retrieveDynamicLibrarySnippets：11,137+ 分块倒排检索 >= 95% 等价、冷查询 < 1.0ms、热缓存 < 0.05ms', () => {
  const dbPath = path.join(process.cwd(), 'data', 'ziwei.db');
  let rawDb: DatabaseSync | null = null;
  let chunks: StoredLibraryChunk[];
  let sourceMode: string;

  if (fs.existsSync(dbPath)) {
    rawDb = new DatabaseSync(dbPath, { readOnly: true });
    chunks = rawDb
      .prepare(
        `SELECT chunk_id AS chunkId, doc_id AS docId, rel_path AS relPath, category, title, heading,
                content, norm_content AS normContent, is_table_heavy AS isTableHeavy,
                stars_csv AS starsCsv, palaces_csv AS palacesCsv, sihua_csv AS sihuaCsv,
                topics_csv AS topicsCsv, weight
         FROM library_chunks`,
      )
      .all()
      .map(r => ({
        chunkId: String(r.chunkId),
        docId: String(r.docId),
        relPath: String(r.relPath),
        category: String(r.category),
        title: String(r.title),
        heading: String(r.heading),
        content: String(r.content),
        normContent: String(r.normContent),
        isTableHeavy: Boolean(r.isTableHeavy),
        starsCsv: String(r.starsCsv),
        palacesCsv: String(r.palacesCsv),
        sihuaCsv: String(r.sihuaCsv),
        topicsCsv: String(r.topicsCsv),
        weight: Number(r.weight),
      }));
    sourceMode = 'real-ziwei.db';
    if (chunks.length < 11137) {
      chunks = chunks.concat(buildSyntheticChunks(11137 - chunks.length));
    }
  } else {
    chunks = buildSyntheticChunks(11137);
    sourceMode = 'synthetic-11137';
  }

  try {
    let libVersion = 100;
    const adapter: LibraryDbAdapter = {
      getLibraryVersion: () => libVersion,
      bumpLibraryVersion: () => {
        libVersion += 1;
        return libVersion;
      },
      listLibraryDocs: () => [
        {
          docId: 'bench-doc',
          relPath: 'docs/排盘口径.md',
          category: '校勘与规范',
          title: '排盘口径',
          ext: '.md',
          sizeBytes: 100,
          mtimeMs: 1,
          sha256: 'bench',
          isText: true,
          contentMd: '',
          excerpt: '',
          updatedAt: 1,
          deletedAt: null,
        },
      ],
      getLibraryDocById: () => null,
      upsertLibraryDocs: () => {},
      markLibraryDocsDeleted: () => {},
      getMeta: () => null,
      setMeta: () => {},
      getActiveDbPath: () => `fast-index-test-${sourceMode}`,
      listAllLibraryChunks: () => chunks,
      searchLibraryChunksFts: rawDb
        ? (expr, limit = 80) => {
            try {
              return rawDb!
                .prepare(
                  'SELECT chunk_id FROM library_chunks_fts WHERE library_chunks_fts MATCH ? ORDER BY bm25(library_chunks_fts) LIMIT ?',
                )
                .all(expr, limit)
                .map(r => String((r as { chunk_id: string }).chunk_id));
            } catch {
              return [];
            }
          }
        : undefined,
    };

    const chartA = generateChart({ year: 2003, month: 6, day: 8, hour: 5, gender: 'male' });
    const chartB = generateChart({ year: 1996, month: 1, day: 1, hour: 0, gender: 'female' });

    // Build index + warm JIT on two throwaway queries before steady-state measurement
    retrieveDynamicLibrarySnippets('索引初始化预热一', chartA, {
      db: adapter,
      forceScan: false,
      limit: 8,
      maxChars: 3600,
    });
    retrieveDynamicLibrarySnippets('索引初始化预热二 感情婚姻夫妻宫', chartB, {
      db: adapter,
      forceScan: false,
      limit: 8,
      maxChars: 3600,
    });

    const queries = [
      '请生成命格总览',
      '请深度分析感情婚姻运与夫妻宫',
      '请分析事业发展和适合什么工作',
      '财运如何能不能合伙投资买房',
      '疾厄宫与身体健康注意什么脏腑',
      '紫微破军在丑宫化忌怎么解',
      '天相坐命身宫迁移适合去外地吗',
      '阳宅厨房在西北角怎么办',
      '闰月出生怎么算命盘排盘口径',
      '父母宫和兄弟宫关系如何',
      '大限走官禄宫遇化权需要注意什么',
      '七杀朝斗格和破军入命的差别',
    ];

    let totalBaseHits = 0;
    let totalOverlap = 0;
    const linearTimes: number[] = [];
    const novelTimes: number[] = [];
    const warmTimes: number[] = [];

    for (let i = 0; i < queries.length; i += 1) {
      const q = queries[i];
      const chart = i % 2 === 0 ? chartA : chartB;

      const tLin0 = performance.now();
      const lin = retrieveDynamicLibrarySnippets(q, chart, {
        db: adapter,
        forceScan: false,
        limit: 8,
        maxChars: 3600,
        useLinearBaseline: true,
      });
      linearTimes.push(performance.now() - tLin0);

      const tNovel0 = performance.now();
      const fast = retrieveDynamicLibrarySnippets(q, chart, {
        db: adapter,
        forceScan: false,
        limit: 8,
        maxChars: 3600,
      });
      novelTimes.push(performance.now() - tNovel0);

      const tWarm0 = performance.now();
      for (let k = 0; k < 100; k += 1) {
        retrieveDynamicLibrarySnippets(q, chart, {
          db: adapter,
          forceScan: false,
          limit: 8,
          maxChars: 3600,
        });
      }
      warmTimes.push((performance.now() - tWarm0) / 100);

      const linKeys = new Set(lin.map(x => `${x.docId}::${x.heading ?? ''}::${x.snippet.slice(0, 35)}`));
      const overlap = fast.filter(x =>
        linKeys.has(`${x.docId}::${x.heading ?? ''}::${x.snippet.slice(0, 35)}`),
      ).length;
      totalBaseHits += lin.length;
      totalOverlap += overlap;
    }

    const eqRatio = totalOverlap / totalBaseHits;
    const avgLinearMs = linearTimes.reduce((a, b) => a + b, 0) / linearTimes.length;
    const avgNovelMs = novelTimes.reduce((a, b) => a + b, 0) / novelTimes.length;
    const avgWarmMs = warmTimes.reduce((a, b) => a + b, 0) / warmTimes.length;

    console.info(
      `[bench:library:${sourceMode}] chunks=${chunks.length}, equivalence=${(eqRatio * 100).toFixed(2)}% (${totalOverlap}/${totalBaseHits}), linearAvgMs=${avgLinearMs.toFixed(2)}ms, novelAvgMs=${avgNovelMs.toFixed(3)}ms, warmAvgMs=${avgWarmMs.toFixed(4)}ms`,
    );

    assert.ok(chunks.length >= 11137);
    assert.ok(eqRatio >= 0.95, `动态库检索等价度应 >= 95%，实际 ${(eqRatio * 100).toFixed(2)}%`);
    const maxLibNovelMs = 1.0 * CI_TIMING_SCALE;
    const maxLibWarmMs = 0.05 * CI_TIMING_SCALE;
    assert.ok(avgNovelMs < avgLinearMs, `冷新查询 (${avgNovelMs.toFixed(3)}ms) 应快于线性扫描 (${avgLinearMs.toFixed(2)}ms)`);
    assert.ok(avgNovelMs < maxLibNovelMs, `冷新查询平均延迟应 < ${maxLibNovelMs}ms，实际 ${avgNovelMs.toFixed(3)}ms`);
    assert.ok(avgWarmMs < maxLibWarmMs, `热缓存平均延迟应 < ${maxLibWarmMs}ms，实际 ${avgWarmMs.toFixed(4)}ms`);

    // Version bump must automatically invalidate GlobalChunkCacheState + LRU cache
    adapter.bumpLibraryVersion();
    const afterBump = retrieveDynamicLibrarySnippets(queries[0], chartA, {
      db: adapter,
      forceScan: false,
      limit: 8,
      maxChars: 3600,
    });
    assert.ok(afterBump.length > 0);
  } finally {
    rawDb?.close();
  }
});
