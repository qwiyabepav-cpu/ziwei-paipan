import indexJson from './knowledge-index.json';
import { BRANCHES } from './constants';
import {
  FastInvertedIndex,
  FastLruCache,
  bigramHashSimilarity,
  computeChartFingerprint,
  extractBigramHashes,
} from './fast-search';
import { detectPatterns } from './patterns';
import type { ChartViewMode } from './context';
import type { ZiweiChart } from './types';

export type KnowledgeTier = 'rule' | 'oral' | 'wisdom' | 'case' | 'dimai' | 'renjian' | 'organ';

export interface KnowledgeTags {
  ziweiBranches: string[];
  stars: string[];
  palaces: string[];
  sihua: string[];
  patterns: string[];
  topics: string[];
}

export interface KnowledgeEntry {
  id: string;
  episode: string;
  episodeTitle: string;
  section: string;
  tier: KnowledgeTier;
  question?: string;
  content: string;
  timestamp?: string;
  bilibiliUrl?: string;
  tags: KnowledgeTags;
}

export interface KnowledgeIndex {
  generatedAt: string;
  sourceEpisodes: Array<{ episode: string; title: string; count: number }>;
  counts: {
    total: number;
    rule: number;
    oral: number;
    wisdom: number;
    case: number;
  };
  entries: KnowledgeEntry[];
}

export interface KnowledgeCitation {
  id: string;
  episode: string;
  section: string;
  tier: KnowledgeTier;
  title: string;
  excerpt: string;
  timestamp?: string;
  bilibiliUrl?: string;
}

export interface RetrieveOptions {
  query?: string;
  view?: ChartViewMode;
  limit?: number;
  maxChars?: number;
  useLinearBaseline?: boolean;
}

const KNOWLEDGE_INDEX = indexJson as KnowledgeIndex;

const TIER_LABELS: Record<KnowledgeTier, string> = {
  rule: '通用规则',
  oral: '口述原话',
  wisdom: '处世心法',
  case: '参考命例',
  dimai: '地脉道',
  renjian: '人间道',
  organ: '脏腑常识',
};

const ALL_STAR_NAMES = [
  '紫微', '天机', '太阳', '武曲', '天同', '廉贞',
  '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
  '左辅', '右弼', '文昌', '文曲', '天魁', '天钺',
  '擎羊', '陀罗', '火星', '铃星', '地空', '地劫',
  '禄存', '天马', '红鸾', '天喜', '天刑', '天姚',
];

const PALACE_NAMES = [
  '命宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫', '疾厄宫',
  '迁移宫', '交友宫', '官禄宫', '田宅宫', '福德宫', '父母宫', '身宫',
];

const QUERY_TOPIC_MATCHERS: Array<[string, RegExp]> = [
  ['love', /感情|婚姻|夫妻|结婚|配偶|桃花|离婚|婚恋|另一半|伴侣|克夫|克妻|合婚/],
  ['career', /事业|官禄|工作|换工作|创业|公职|职业|升职|老板|仕途|上班|跳槽/],
  ['wealth', /财运|财帛|赚钱|发财|钱财|投资|理财|合伙|买房|田宅|破财|收入/],
  ['health', /健康|疾厄|身体|疾病|手术|生病|寿|伤病|病症/],
  ['personality', /性格|特质|个性|脾气|长相|外貌|相貌|心性/],
  ['daxian', /大限|大运|流年|流月|今年|明年|今年运势|\d{4}年|运势/],
  ['overview', /命格总览|总览|整体|格局/],
];

const QUERY_PATTERN_MATCHERS = [
  '半空折翅', '杀破狼', '日月反背', '日月并明', '紫府同宫', '紫府朝垣',
  '紫府作垣', '紫府坐垣', '七杀朝斗', '机月同梁', '巨日', '火贪', '铃贪',
  '禄马交驰', '空宫', '武曲七杀', '武杀', '廉贪', '孤鸾', '英星入庙',
  '偏房', '月朗天门', '日照雷门', '明珠出海', '雄宿朝元', '日丽中天',
  '水澄桂萼', '魁钺夹命', '辅弼夹命',
];

function getBigrams(text: string): Set<string> {
  const clean = text.replace(/[\s，。；：！？、“”‘’（）()\[\]【】「」]/g, '');
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) {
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

interface ChartSignals {
  ziweiBranch: string;
  mingStars: Set<string>;
  shenStars: Set<string>;
  sanFangStars: Set<string>;
  jiStarNames: Set<string>;
  jiPalaceNames: Set<string>;
  emptyPalaceNames: Set<string>;
  hasEmptyMing: boolean;
  patternSignals: Set<string>;
  gender: 'male' | 'female';
}

function extractChartSignals(chart: ZiweiChart): ChartSignals {
  const ziweiBranch = BRANCHES[chart.ziweiPos] ?? '';
  const palaceMap = new Map(chart.palaces.map(p => [p.branch, p]));

  const mingPalace = palaceMap.get(chart.mingGongBranch);
  const shenPalace = palaceMap.get(chart.shenGongBranch);

  const mingStars = new Set((mingPalace?.stars ?? []).map(s => s.name));
  const shenStars = new Set((shenPalace?.stars ?? []).map(s => s.name));
  const hasEmptyMing = !!mingPalace && mingPalace.stars.every(s => s.type !== 'major');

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

  const jiStarNames = new Set<string>();
  const jiPalaceNames = new Set<string>();
  const emptyPalaceNames = new Set<string>();
  const patternSignals = new Set<string>();

  for (const p of chart.palaces) {
    const majors = p.stars.filter(s => s.type === 'major').map(s => s.name);
    if (majors.length === 0) emptyPalaceNames.add(p.name);
    if (majors.includes('廉贞') && majors.includes('贪狼')) {
      patternSignals.add('廉贪');
      if (p.branch === 5 || p.branch === 11) {
        patternSignals.add('半空折翅');
      }
    }
    if (majors.includes('武曲') && majors.includes('七杀')) {
      patternSignals.add('武杀');
      patternSignals.add('武曲七杀');
    }
    for (const s of p.stars) {
      if (s.siHua === '忌') {
        jiStarNames.add(s.name);
        jiPalaceNames.add(p.name);
      }
    }
  }

  if (hasEmptyMing) {
    patternSignals.add('空宫');
    const opp = palaceMap.get((chart.mingGongBranch + 6) % 12);
    const oppMajors = opp?.stars.filter(s => s.type === 'major').map(s => s.name) ?? [];
    if (oppMajors.includes('廉贞') && oppMajors.includes('贪狼')) {
      patternSignals.add('廉贪');
      patternSignals.add('半空折翅');
    }
  }

  for (const pat of detectPatterns(chart)) {
    patternSignals.add(pat.name);
    if (pat.name === '紫府朝垣' || pat.name === '紫府同宫') {
      patternSignals.add('紫府作垣');
      patternSignals.add('紫府坐垣');
    }
  }

  return {
    ziweiBranch,
    mingStars,
    shenStars,
    sanFangStars,
    jiStarNames,
    jiPalaceNames,
    emptyPalaceNames,
    hasEmptyMing,
    patternSignals,
    gender: chart.birthInfo.gender,
  };
}

interface QuerySignals {
  topics: Set<string>;
  palaces: Set<string>;
  stars: Set<string>;
  sihua: Set<string>;
  patterns: Set<string>;
  raw: string;
  view?: ChartViewMode;
}

function extractQuerySignals(query: string, view?: ChartViewMode): QuerySignals {
  const topics = new Set<string>();
  for (const [topic, re] of QUERY_TOPIC_MATCHERS) {
    if (re.test(query)) topics.add(topic);
  }
  if (view === 'daxian' || view === 'liunian' || view === 'liuyue' || view === 'liuri' || view === 'liushi') {
    topics.add('daxian');
  }

  const palaces = new Set(PALACE_NAMES.filter(p => query.includes(p)));
  const stars = new Set(ALL_STAR_NAMES.filter(s => query.includes(s)));
  const sihua = new Set(['化禄', '化权', '化科', '化忌'].filter(sh => query.includes(sh)));
  const patterns = new Set(QUERY_PATTERN_MATCHERS.filter(p => query.includes(p)));

  return { topics, palaces, stars, sihua, patterns, raw: query, view };
}

function scoreEntry(entry: KnowledgeEntry, chartSig: ChartSignals, querySig: QuerySignals): {
  score: number;
  eligibleCase: boolean;
} {
  let score = 0;
  let chartStarMatches = 0;

  // 1. 命盘硬特征匹配（对多星罗列条目做去饱和缩放，避免单条因列举十颗星刷分）
  if (entry.tags.ziweiBranches.includes(chartSig.ziweiBranch)) {
    score += entry.section.includes(`紫微在${chartSig.ziweiBranch}`) ? 16 : 10;
  }

  let rawStarScore = 0;
  for (const star of entry.tags.stars) {
    if (chartSig.mingStars.has(star)) {
      rawStarScore += entry.tags.palaces.includes('命宫') ? 10 : 7;
      chartStarMatches += 1;
    } else if (chartSig.shenStars.has(star)) {
      rawStarScore += 5;
      chartStarMatches += 1;
    } else if (chartSig.sanFangStars.has(star)) {
      rawStarScore += 4;
      chartStarMatches += 1;
    }
  }
  const starScale = entry.tags.stars.length > 3 ? 3 / entry.tags.stars.length : 1;
  score += Math.min(20, rawStarScore * starScale);

  for (const pat of entry.tags.patterns) {
    if (chartSig.patternSignals.has(pat)) {
      score += 14;
    }
  }

  if (chartSig.hasEmptyMing && entry.tags.patterns.includes('空宫') && entry.tags.palaces.includes('命宫')) {
    score += 10;
  }

  if (entry.tags.sihua.includes('化忌')) {
    const hitsJiStar = entry.tags.stars.some(s => chartSig.jiStarNames.has(s));
    const hitsJiPalace = entry.tags.palaces.some(p => chartSig.jiPalaceNames.has(p));
    if (hitsJiStar && hitsJiPalace) score += 14;
    else if (hitsJiStar || hitsJiPalace) score += 7;
  }

  // 2. 提问/专题/聚焦信号匹配（确保不同提问动态倾斜）
  let queryMatched = false;
  for (const p of entry.tags.palaces) {
    if (querySig.palaces.has(p)) {
      score += entry.question?.includes(p) ? 20 : 14;
      queryMatched = true;
    }
  }
  // 感情提问按倪师口诀自动关联夫妻宫与福德宫
  if (querySig.topics.has('love') && (entry.tags.palaces.includes('夫妻宫') || entry.tags.palaces.includes('福德宫'))) {
    score += 12;
    queryMatched = true;
  }
  // 事业/财运提问关联官禄宫与财帛宫
  if (querySig.topics.has('career') && entry.tags.palaces.includes('官禄宫')) {
    score += 10;
    queryMatched = true;
  }
  if (querySig.topics.has('wealth') && (entry.tags.palaces.includes('财帛宫') || entry.tags.palaces.includes('田宅宫'))) {
    score += 10;
    queryMatched = true;
  }

  for (const s of entry.tags.stars) {
    if (querySig.stars.has(s)) {
      score += entry.question?.includes(s) ? 18 : 13;
      queryMatched = true;
    }
  }
  for (const pat of entry.tags.patterns) {
    if (querySig.patterns.has(pat)) {
      score += 18;
      queryMatched = true;
    }
  }
  for (const sh of entry.tags.sihua) {
    if (querySig.sihua.has(sh)) {
      score += 10;
      queryMatched = true;
    }
  }
  for (const t of entry.tags.topics) {
    if (querySig.topics.has(t)) {
      score += t === 'overview' ? 6 : 18;
      if (t !== 'overview') queryMatched = true;
    }
  }
  if (
    (querySig.view === 'liuyue' || querySig.view === 'liuri' || querySig.view === 'liushi') &&
    /斗君|流月|流日/.test(`${entry.section} ${entry.question ?? ''} ${entry.content}`)
  ) {
    score += 14;
    queryMatched = true;
  }

  // 若用户在问具体专题（非泛泛总览），未命中任何提问信号的泛泛条目适当降权
  const hasSpecificTopic = [...querySig.topics].some(t => t !== 'overview') || querySig.palaces.size > 0 || querySig.stars.size > 0;
  if (hasSpecificTopic && !queryMatched && entry.tier !== 'wisdom') {
    score *= 0.6;
  }

  // 3. 过滤不相关、纯个案流水账或性别相反的内容
  if (entry.content.includes('发旋') && !querySig.raw.includes('发旋') && !querySig.raw.includes('时辰')) {
    score -= 24;
  }
  if (/本例|例[一二三四五]/.test(entry.question ?? '') && !/通用|原则|什么叫|为何|为什么/.test(entry.question ?? '')) {
    score -= 12;
  } else if (/^例[一二三四五]/.test(entry.section)) {
    score -= 4;
  }
  const hasFemaleOnly = /女命|女孩|女人/.test(entry.content) && !/男命|男人|男性/.test(entry.content);
  const hasMaleOnly = /男命|男人/.test(entry.content) && !/女命|女孩|女人/.test(entry.content);
  if (chartSig.gender === 'male' && hasFemaleOnly && !querySig.topics.has('love')) {
    score -= 8;
  }
  if (chartSig.gender === 'female' && hasMaleOnly && !querySig.topics.has('love')) {
    score -= 8;
  }

  // 4. 层级权重与内容饱满度微调
  const tierMultiplier: Record<KnowledgeTier, number> = {
    rule: 1.35,
    oral: 1.05,
    wisdom: 1.0,
    case: 0.65,
    dimai: 1.0,
    renjian: 1.0,
    organ: 1.0,
  };
  score *= tierMultiplier[entry.tier];

  if (entry.content.length >= 70 && entry.content.length <= 360) score += 2.5;
  if (entry.content.length < 30) score -= 3;
  if (entry.content.length > 420) score -= 2;

  const eligibleCase =
    entry.tier !== 'case' ||
    entry.tags.ziweiBranches.includes(chartSig.ziweiBranch) ||
    chartStarMatches >= 2;

  return { score, eligibleCase };
}

export function getKnowledgeIndex(): KnowledgeIndex {
  return KNOWLEDGE_INDEX;
}

const TRANSIT_KEYWORD_RE = /斗君|流月|流日/;
const TRANSIT_KEYWORD_TAG = '斗君流月流日';

interface KnowledgeFastSearchState {
  index: FastInvertedIndex;
  lruCache: FastLruCache<KnowledgeEntry[]>;
  chartSigCache: FastLruCache<ChartSignals>;
}

let cachedKnowledgeSearchState: KnowledgeFastSearchState | null = null;

function getKnowledgeSearchState(): KnowledgeFastSearchState {
  if (cachedKnowledgeSearchState) return cachedKnowledgeSearchState;

  const docs = KNOWLEDGE_INDEX.entries.map(entry => ({
    stars: entry.tags.stars,
    palaces: entry.tags.palaces,
    sihua: entry.tags.sihua,
    topics: entry.tags.topics,
    tiers: [entry.tier],
    patterns: entry.tags.patterns,
    ziweiBranch: entry.tags.ziweiBranches,
    keywords: TRANSIT_KEYWORD_RE.test(`${entry.section} ${entry.question ?? ''} ${entry.content}`)
      ? [TRANSIT_KEYWORD_TAG]
      : undefined,
    bigramHashes: extractBigramHashes(entry.content),
  }));

  cachedKnowledgeSearchState = {
    index: new FastInvertedIndex(docs),
    lruCache: new FastLruCache<KnowledgeEntry[]>(256),
    chartSigCache: new FastLruCache<ChartSignals>(64),
  };
  return cachedKnowledgeSearchState;
}

function retrieveKnowledgeLinear(
  chart: ZiweiChart,
  limit: number,
  maxChars: number,
  query: string,
  view?: ChartViewMode,
): KnowledgeEntry[] {
  const chartSig = extractChartSignals(chart);
  const querySig = extractQuerySignals(query, view);

  const scored = KNOWLEDGE_INDEX.entries
    .map(entry => {
      const { score, eligibleCase } = scoreEntry(entry, chartSig, querySig);
      return { entry, score, eligibleCase };
    })
    .filter(item => item.eligibleCase && item.score > 2)
    .sort((a, b) => b.score - a.score);

  const selected: KnowledgeEntry[] = [];
  const selectedIds = new Set<string>();
  const selectedBigrams: Set<string>[] = [];
  const sectionCounts = new Map<string, number>();
  const episodeCounts = new Map<string, number>();
  let caseCount = 0;
  let totalChars = 0;

  const canPick = (entry: KnowledgeEntry, enforceBudget: boolean): boolean => {
    if (selectedIds.has(entry.id)) return false;
    if (entry.tier === 'case' && caseCount >= 2) return false;
    const secKey = `${entry.episode}::${entry.section}`;
    if ((sectionCounts.get(secKey) ?? 0) >= 2) return false;
    if ((episodeCounts.get(entry.episode) ?? 0) >= 5) return false;

    const entryCost = entry.content.length + (entry.question?.length ?? 0);
    if (enforceBudget && selected.length >= 12 && totalChars + entryCost > maxChars) {
      return false;
    }

    const bg = getBigrams(entry.content);
    for (const prevBg of selectedBigrams) {
      if (bigramSimilarity(bg, prevBg) > 0.65) return false;
    }
    return true;
  };

  const commit = (entry: KnowledgeEntry) => {
    selected.push(entry);
    selectedIds.add(entry.id);
    selectedBigrams.push(getBigrams(entry.content));
    const secKey = `${entry.episode}::${entry.section}`;
    sectionCounts.set(secKey, (sectionCounts.get(secKey) ?? 0) + 1);
    episodeCounts.set(entry.episode, (episodeCounts.get(entry.episode) ?? 0) + 1);
    if (entry.tier === 'case') caseCount += 1;
    totalChars += entry.content.length + (entry.question?.length ?? 0);
  };

  let wisdomReserved = 0;
  for (const item of scored) {
    if (item.entry.tier !== 'wisdom') continue;
    if (!canPick(item.entry, false)) continue;
    commit(item.entry);
    wisdomReserved += 1;
    if (wisdomReserved >= 2) break;
  }

  for (const item of scored) {
    if (selected.length >= limit) break;
    if (!canPick(item.entry, true)) continue;
    commit(item.entry);
  }

  if (selected.length < 12) {
    for (const item of scored) {
      if (selected.length >= 12) break;
      if (!canPick(item.entry, false)) continue;
      commit(item.entry);
    }
  }

  return selected;
}

/**
 * 基于当前命盘特征与提问意图，从康奈尔笔记知识库中检索 12–18 条高纯度倪师原话与相似命例。
 */
export function retrieveKnowledge(chart: ZiweiChart, options?: RetrieveOptions): KnowledgeEntry[] {
  const limit = Math.max(12, Math.min(18, options?.limit ?? 15));
  const maxChars = options?.maxChars ?? 4600;
  const query = options?.query ?? '';
  const view = options?.view;

  if (options?.useLinearBaseline) {
    return retrieveKnowledgeLinear(chart, limit, maxChars, query, view);
  }

  const state = getKnowledgeSearchState();
  const chartFp = computeChartFingerprint(chart);
  const cacheKey = `${limit}|${maxChars}|${view ?? ''}|${query}|${chartFp}`;
  const cached = state.lruCache.get(cacheKey);
  if (cached) {
    return cached.slice();
  }

  let chartSig = state.chartSigCache.get(chartFp);
  if (!chartSig) {
    chartSig = extractChartSignals(chart);
    state.chartSigCache.set(chartFp, chartSig);
  }
  const querySig = extractQuerySignals(query, view);

  const candidateStars = new Set<string>([
    ...chartSig.mingStars,
    ...chartSig.shenStars,
    ...chartSig.sanFangStars,
    ...chartSig.jiStarNames,
    ...querySig.stars,
  ]);
  const candidatePalaces = new Set<string>([
    ...querySig.palaces,
    ...chartSig.jiPalaceNames,
  ]);
  if (querySig.topics.has('love')) {
    candidatePalaces.add('夫妻宫');
    candidatePalaces.add('福德宫');
  }
  if (querySig.topics.has('career')) {
    candidatePalaces.add('官禄宫');
  }
  if (querySig.topics.has('wealth')) {
    candidatePalaces.add('财帛宫');
    candidatePalaces.add('田宅宫');
  }
  if (chartSig.hasEmptyMing) {
    candidatePalaces.add('命宫');
  }

  const candidateSiHua = new Set<string>(querySig.sihua);
  if (chartSig.jiStarNames.size > 0 || chartSig.jiPalaceNames.size > 0) {
    candidateSiHua.add('化忌');
  }

  const candidatePatterns = new Set<string>([
    ...chartSig.patternSignals,
    ...querySig.patterns,
  ]);

  const keywords =
    view === 'liuyue' || view === 'liuri' || view === 'liushi'
      ? [TRANSIT_KEYWORD_TAG]
      : undefined;

  const candidateIndices = state.index.collectCandidates({
    tiers: ['wisdom'],
    ziweiBranch: chartSig.ziweiBranch,
    stars: candidateStars,
    palaces: candidatePalaces,
    sihua: candidateSiHua,
    topics: querySig.topics,
    patterns: candidatePatterns,
    keywords,
  });

  const entries = KNOWLEDGE_INDEX.entries;
  const scored: Array<{ docIdx: number; entry: KnowledgeEntry; score: number }> = [];
  for (let i = 0; i < candidateIndices.length; i += 1) {
    const docIdx = candidateIndices[i];
    const entry = entries[docIdx];
    const { score, eligibleCase } = scoreEntry(entry, chartSig, querySig);
    if (eligibleCase && score > 2) {
      scored.push({ docIdx, entry, score });
    }
  }

  // Fallback for sparse synthetic charts if fewer than 12 candidates cleared score > 2
  if (scored.length < 12) {
    const seen = new Set(candidateIndices);
    for (let docIdx = 0; docIdx < entries.length; docIdx += 1) {
      if (seen.has(docIdx)) continue;
      const entry = entries[docIdx];
      const { score, eligibleCase } = scoreEntry(entry, chartSig, querySig);
      if (eligibleCase && score > 2) {
        scored.push({ docIdx, entry, score });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || a.docIdx - b.docIdx);

  const selected: KnowledgeEntry[] = [];
  const selectedIds = new Set<string>();
  const selectedBigramHashes: Uint32Array[] = [];
  const sectionCounts = new Map<string, number>();
  const episodeCounts = new Map<string, number>();
  let caseCount = 0;
  let totalChars = 0;

  const canPick = (docIdx: number, entry: KnowledgeEntry, enforceBudget: boolean): boolean => {
    if (selectedIds.has(entry.id)) return false;
    if (entry.tier === 'case' && caseCount >= 2) return false;
    const secKey = `${entry.episode}::${entry.section}`;
    if ((sectionCounts.get(secKey) ?? 0) >= 2) return false;
    if ((episodeCounts.get(entry.episode) ?? 0) >= 5) return false;

    const entryCost = entry.content.length + (entry.question?.length ?? 0);
    if (enforceBudget && selected.length >= 12 && totalChars + entryCost > maxChars) {
      return false;
    }

    const bg = state.index.getDocBigrams(docIdx);
    for (let i = 0; i < selectedBigramHashes.length; i += 1) {
      if (bigramHashSimilarity(bg, selectedBigramHashes[i]) > 0.65) return false;
    }
    return true;
  };

  const commit = (docIdx: number, entry: KnowledgeEntry) => {
    selected.push(entry);
    selectedIds.add(entry.id);
    selectedBigramHashes.push(state.index.getDocBigrams(docIdx));
    const secKey = `${entry.episode}::${entry.section}`;
    sectionCounts.set(secKey, (sectionCounts.get(secKey) ?? 0) + 1);
    episodeCounts.set(entry.episode, (episodeCounts.get(entry.episode) ?? 0) + 1);
    if (entry.tier === 'case') caseCount += 1;
    totalChars += entry.content.length + (entry.question?.length ?? 0);
  };

  // 先保底选入 1–2 条高相关「处世心法」支撑建议段
  let wisdomReserved = 0;
  for (const item of scored) {
    if (item.entry.tier !== 'wisdom') continue;
    if (!canPick(item.docIdx, item.entry, false)) continue;
    commit(item.docIdx, item.entry);
    wisdomReserved += 1;
    if (wisdomReserved >= 2) break;
  }

  // 主循环填充到 limit，兼顾字符预算与至少 12 条的保底数量
  for (const item of scored) {
    if (selected.length >= limit) break;
    if (!canPick(item.docIdx, item.entry, true)) continue;
    commit(item.docIdx, item.entry);
  }

  // 若高分条目预算略紧导致不足 12 条，放宽预算限制补足至 12 条
  if (selected.length < 12) {
    for (const item of scored) {
      if (selected.length >= 12) break;
      if (!canPick(item.docIdx, item.entry, false)) continue;
      commit(item.docIdx, item.entry);
    }
  }

  state.lruCache.set(cacheKey, selected);
  return selected.slice();
}

export function toKnowledgeCitations(entries: KnowledgeEntry[]): KnowledgeCitation[] {
  return entries.map(entry => ({
    id: entry.id,
    episode: entry.episode,
    section: entry.section,
    tier: entry.tier,
    title:
      entry.question ??
      (entry.content.length > 34 ? `${entry.content.slice(0, 34)}…` : entry.content),
    excerpt: entry.content.length > 180 ? `${entry.content.slice(0, 180)}…` : entry.content,
    ...(entry.timestamp ? { timestamp: entry.timestamp } : {}),
    ...(entry.bilibiliUrl ? { bilibiliUrl: entry.bilibiliUrl } : {}),
  }));
}

export function formatKnowledgeForPrompt(entries: KnowledgeEntry[]): string {
  if (entries.length === 0) return '（暂无匹配的原话条目）';
  return entries
    .map((entry, idx) => {
      const tierLabel = TIER_LABELS[entry.tier];
      const header = `${idx + 1}. [${entry.episode} · ${tierLabel} · ${entry.section}]`;
      const qPrefix = entry.question ? `问：${entry.question}｜` : '';
      const caseWarn =
        entry.tier === 'case' ? '（注意：此条为特定命例断语，仅作类比参考，不可直接套作普适通则）' : '';
      return `${header}\n${qPrefix}${entry.content}${caseWarn}`;
    })
    .join('\n\n');
}
