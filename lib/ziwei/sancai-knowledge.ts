import dimaiJson from './dimai-index.json';
import renjianJson from './renjian-index.json';
import { BRANCHES } from './constants';
import {
  FastInvertedIndex,
  FastLruCache,
  computeChartFingerprint,
  countSortedOverlap,
  extractBigramHashes,
} from './fast-search';
import type { ChartViewMode } from './context';
import type { KnowledgeEntry, KnowledgeTags } from './knowledge';
import {
  analyzeSancai,
  type DimaiHexagramEntry,
  type DimaiPrincipleEntry,
  type GeoProfile,
  type HumanProfile,
  type SancaiAnalysis,
} from './sancai';
import type { ZiweiChart } from './types';

interface RenjianEntryRaw {
  id: string;
  number: number;
  hexagram: string;
  symbol: string;
  section: string;
  content: string;
  topics: string[];
}

interface OrganEntryRaw {
  id: string;
  branch: string;
  organ: string;
  element: string;
  section: string;
  content: string;
  topics: string[];
}

interface DimaiIndexData {
  principles: DimaiPrincipleEntry[];
  hexagrams: DimaiHexagramEntry[];
}

interface RenjianIndexData {
  renjianEntries: RenjianEntryRaw[];
  organEntries: OrganEntryRaw[];
}

const DIMAI_INDEX = dimaiJson as DimaiIndexData;
const RENJIAN_INDEX = renjianJson as RenjianIndexData;

const DIMAI_TRIGGER_RE =
  /阳宅|风水|地脉|搬家|租房|买房|卧室|房间|床位|书桌|朝向|方位|厨房|厕所|卫生间|外地|离乡|城市|三才|人地|化解|催婚/;

const TOPIC_MATCHERS: Array<[string, RegExp]> = [
  ['health', /健康|疾厄|身体|疾病|手术|生病|体检|脏腑|肝|胆|胃|脾|肾|肺|心|乳腺|睡眠|熬夜|作息|疲倦|车祸|血光/],
  ['love', /感情|婚姻|夫妻|结婚|配偶|桃花|离婚|婚恋|另一半|伴侣|催婚|同性|克夫|克妻/],
  ['career', /事业|官禄|工作|换工作|创业|公职|职业|升职|老板|仕途|上班|跳槽|职场|霸凌|领导|考试|考编/],
  ['wealth', /财运|财帛|赚钱|发财|钱财|投资|理财|合伙|买房|破财|收入|存款/],
  ['partnership', /合伙|股东|朋友|交友|小人|官司|纠纷|诉讼|背叛|同事/],
  ['family', /父母|妈妈|爸爸|母亲|父亲|家里|家庭|吵架|独居|同住|子女|原生家庭/],
  ['personality', /性格|特质|个性|脾气|相貌|长相|面相|心性|内耗|敏感|死穴/],
];

const EMPTY_TAGS = (topics: string[]): KnowledgeTags => ({
  ziweiBranches: [],
  stars: [],
  palaces: [],
  sihua: [],
  patterns: [],
  topics,
});

function getBigrams(text: string): Set<string> {
  const clean = text.replace(/[\s，。；：！？、“”‘’（）()\[\]【】「」]/g, '');
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

function bigramOverlapCount(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const bg of a) {
    if (b.has(bg)) count += 1;
  }
  return count;
}

function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastPeriod = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('；'));
  if (lastPeriod >= Math.floor(maxChars * 0.55)) {
    return slice.slice(0, lastPeriod + 1);
  }
  return `${slice}…`;
}

function extractTopics(text: string): Set<string> {
  const topics = new Set<string>();
  for (const [topic, re] of TOPIC_MATCHERS) {
    if (re.test(text)) topics.add(topic);
  }
  return topics;
}

function toDimaiHexEntry(hex: DimaiHexagramEntry, maxChars = 760): KnowledgeEntry {
  return {
    id: `dm-hex-${hex.number}`,
    episode: '地脉道',
    episodeTitle: '倪海厦《天纪·地脉道》',
    section: `${hex.name} ${hex.symbol}`,
    tier: 'dimai',
    question: `名位「${hex.roleLabel}」居${hex.directionLabel}位（${hex.name}）如何断？`,
    content: clipText(hex.content, maxChars),
    tags: EMPTY_TAGS(hex.topics),
  };
}

function toDimaiPrincipleEntry(p: DimaiPrincipleEntry): KnowledgeEntry {
  return {
    id: p.id,
    episode: '地脉道',
    episodeTitle: '倪海厦《天纪·地脉道》',
    section: '地脉总纲',
    tier: 'dimai',
    question: p.title,
    content: p.content,
    tags: EMPTY_TAGS(p.topics),
  };
}

function toRenjianKnowledgeEntry(raw: RenjianEntryRaw, maxChars = 360): KnowledgeEntry {
  return {
    id: raw.id,
    episode: '人间道',
    episodeTitle: '倪海厦《天纪·人间道》',
    section: raw.section,
    tier: 'renjian',
    question: `《人间道》${raw.hexagram}有何处世指引？`,
    content: clipText(raw.content, maxChars),
    tags: EMPTY_TAGS(raw.topics),
  };
}

function toOrganKnowledgeEntry(raw: OrganEntryRaw): KnowledgeEntry {
  return {
    id: raw.id,
    episode: '脏腑常识',
    episodeTitle: '十二地支脏腑与作息情志科普',
    section: raw.section,
    tier: 'organ',
    question: `${raw.branch}宫（${raw.organ}）日常作息与体检留意什么？`,
    content: raw.content,
    tags: EMPTY_TAGS(raw.topics),
  };
}

export interface RetrieveSancaiOptions {
  query?: string;
  view?: ChartViewMode;
  human?: HumanProfile;
  geo?: GeoProfile;
  analysis?: SancaiAnalysis;
  useLinearBaseline?: boolean;
}

interface SancaiFastState {
  dimaiHexByNum: Map<number, DimaiHexagramEntry>;
  dimaiPrincipleIndex: FastInvertedIndex;
  dimaiHexIndex: FastInvertedIndex;
  organIndex: FastInvertedIndex;
  renjianIndex: FastInvertedIndex;
  lruCache: FastLruCache<KnowledgeEntry[]>;
}

let cachedSancaiFastState: SancaiFastState | null = null;

function getSancaiFastState(): SancaiFastState {
  if (cachedSancaiFastState) return cachedSancaiFastState;

  const dimaiHexByNum = new Map<number, DimaiHexagramEntry>();
  for (const h of DIMAI_INDEX.hexagrams) {
    dimaiHexByNum.set(h.number, h);
  }

  const dimaiPrincipleIndex = new FastInvertedIndex(
    DIMAI_INDEX.principles.map(p => ({
      topics: p.topics,
      tiers: ['dimai'],
      keywords: [p.id],
      bigramHashes: extractBigramHashes(`${p.title} ${p.content}`),
    })),
  );

  const dimaiHexIndex = new FastInvertedIndex(
    DIMAI_INDEX.hexagrams.map(h => ({
      topics: h.topics,
      tiers: ['dimai'],
      keywords: [h.name, `hex-${h.number}`],
      bigramHashes: extractBigramHashes(`${h.name} ${h.content}`),
    })),
  );

  const organIndex = new FastInvertedIndex(
    RENJIAN_INDEX.organEntries.map(org => ({
      topics: org.topics,
      tiers: ['organ'],
      keywords: [org.branch, org.organ, org.id],
      bigramHashes: extractBigramHashes(`${org.branch} ${org.organ} ${org.content}`),
    })),
  );

  const renjianIndex = new FastInvertedIndex(
    RENJIAN_INDEX.renjianEntries.map(raw => ({
      topics: raw.topics,
      tiers: ['renjian'],
      keywords: [raw.hexagram, `hex-${raw.number}`],
      bigramHashes: extractBigramHashes(`${raw.hexagram} ${raw.content}`),
    })),
  );

  cachedSancaiFastState = {
    dimaiHexByNum,
    dimaiPrincipleIndex,
    dimaiHexIndex,
    organIndex,
    renjianIndex,
    lruCache: new FastLruCache<KnowledgeEntry[]>(256),
  };
  return cachedSancaiFastState;
}

function buildSancaiCacheKey(chart: ZiweiChart, options?: RetrieveSancaiOptions): string {
  const query = options?.query ?? '';
  const view = options?.view ?? '';
  const human = options?.human;
  const geo = options?.geo;
  const a = options?.analysis;
  const humanKey = human
    ? `${human.occupation ?? ''}|${human.maritalStatus ?? ''}|${human.livingArrangement ?? ''}|${human.familyRole ?? ''}|${human.currentConcern ?? ''}|${human.pastMilestones ?? ''}|${human.hairWhorl ?? ''}|${human.bodyType ?? ''}|${human.complexion ?? ''}`
    : '';
  const geoKey = geo
    ? `${geo.currentProvince ?? ''}|${geo.currentCity ?? ''}|${geo.bedroomDir ?? ''}|${geo.kitchenDir ?? ''}|${geo.toiletDir ?? ''}|${geo.doorDir ?? ''}|${geo.deskFacing ?? ''}|${geo.bedHeadDir ?? ''}`
    : '';
  const analysisKey = a
    ? `${a.hasGeoInput ? 1 : 0}|${a.hasHumanInput ? 1 : 0}|${a.yangzhaiHexagram?.number ?? ''}|${a.yangzhaiHexagram?.isCenter ? 1 : 0}|${a.yangzhaiHexagram?.isAligned ? 1 : 0}|${a.kitchenToiletAlerts.length}|${a.cityMigration ? 1 : 0}`
    : '-';
  return `${computeChartFingerprint(chart)}||${view}||${query}||${humanKey}||${geoKey}||${analysisKey}`;
}

function retrieveSancaiKnowledgeLinear(
  chart: ZiweiChart,
  options?: RetrieveSancaiOptions,
): KnowledgeEntry[] {
  const query = options?.query ?? '';
  const human = options?.human;
  const geo = options?.geo;
  const analysis = options?.analysis ?? analyzeSancai(chart, { human, geo });

  const combinedText = `${query} ${human?.currentConcern ?? ''} ${human?.occupation ?? ''} ${human?.pastMilestones ?? ''}`.trim();
  const queryTopics = extractTopics(combinedText);
  const queryBigrams = getBigrams(combinedText);

  const dimaiSelected: KnowledgeEntry[] = [];
  const renjianSelected: KnowledgeEntry[] = [];

  // ── 1. 地库按需召回（0–3 条，预算 <= 1100 字）──────────────────────
  const dimaiTriggered = analysis.hasGeoInput || DIMAI_TRIGGER_RE.test(query);
  if (dimaiTriggered) {
    let dimaiChars = 0;
    const DIMAI_BUDGET = 1100;

    const hz = analysis.yangzhaiHexagram;
    if (hz && !hz.isCenter && hz.number) {
      const hex = DIMAI_INDEX.hexagrams.find(h => h.number === hz.number);
      if (hex) {
        const entry = toDimaiHexEntry(hex, 720);
        dimaiSelected.push(entry);
        dimaiChars += entry.content.length;
      }
    } else {
      for (const hex of DIMAI_INDEX.hexagrams) {
        if (query.includes(hex.name)) {
          const entry = toDimaiHexEntry(hex, 680);
          dimaiSelected.push(entry);
          dimaiChars += entry.content.length;
          break;
        }
      }
    }

    const scoredPrinciples = DIMAI_INDEX.principles
      .map(p => {
        let score = 1;
        for (const t of p.topics) {
          if (queryTopics.has(t)) score += 6;
        }
        if (analysis.kitchenToiletAlerts.length > 0 && p.id === 'dimai-p6') score += 10;
        if (analysis.cityMigration && p.id === 'dimai-p1') score += 8;
        if (hz && !hz.isCenter && !hz.isAligned && p.id === 'dimai-p3') score += 9;
        if (/催婚|结婚|未婚/.test(combinedText) && p.id === 'dimai-p3') score += 8;
        score += bigramOverlapCount(queryBigrams, getBigrams(`${p.title} ${p.content}`)) * 0.5;
        return { p, score };
      })
      .sort((a, b) => b.score - a.score);

    for (const { p } of scoredPrinciples) {
      if (dimaiSelected.length >= 3) break;
      const entry = toDimaiPrincipleEntry(p);
      if (dimaiSelected.length > 0 && dimaiChars + entry.content.length > DIMAI_BUDGET) continue;
      dimaiSelected.push(entry);
      dimaiChars += entry.content.length;
    }
  }

  // ── 2. 人库按需召回（0–3 条，预算 <= 900 字）──────────────────────
  const RENJIAN_BUDGET = 900;
  let renjianChars = 0;

  if (queryTopics.has('health')) {
    const jiPalace = chart.palaces.find(p => p.name === '疾厄宫');
    const jiBranchName = jiPalace ? BRANCHES[jiPalace.branch] : '';
    const jiSiHuaPalace = chart.palaces.find(p => p.stars.some(s => s.siHua === '忌'));
    const jiSiHuaBranchName = jiSiHuaPalace ? BRANCHES[jiSiHuaPalace.branch] : '';

    const scoredOrgans = RENJIAN_INDEX.organEntries
      .map((org, idx) => {
        let score = 0;
        if (org.branch === jiBranchName) score += 18;
        if (org.branch === jiSiHuaBranchName) score += 15;
        if (combinedText.includes(org.organ) || combinedText.includes(`${org.branch}宫`)) score += 12;
        if (org.id === 'org-emotion-liver' && /憋气|吵架|内耗|乳腺|结节|郁/.test(combinedText)) score += 11;
        if (org.id === 'org-sleep-blood' && /熬夜|倒班|夜班|护士|失眠|睡眠/.test(combinedText)) score += 11;
        if (org.id === 'org-trauma-guard' && /车祸|手术|外伤|血光|交通/.test(combinedText)) score += 11;
        return { org, score, idx };
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || a.idx - b.idx);

    for (const { org } of scoredOrgans.slice(0, 2)) {
      const entry = toOrganKnowledgeEntry(org);
      if (renjianChars + entry.content.length > RENJIAN_BUDGET && renjianSelected.length > 0) continue;
      renjianSelected.push(entry);
      renjianChars += entry.content.length;
    }
  }

  const isSancaiOrSpecific =
    analysis.hasHumanInput ||
    queryTopics.size > 0 ||
    /三才|人地|人间道|处世|格局|总览|大限/.test(query);

  if (isSancaiOrSpecific) {
    const matchedHexNum =
      analysis.yangzhaiHexagram && !analysis.yangzhaiHexagram.isCenter
        ? analysis.yangzhaiHexagram.number
        : undefined;

    const scoredRj = RENJIAN_INDEX.renjianEntries
      .map((raw, idx) => {
        let score = 0;
        for (const t of raw.topics) {
          if (queryTopics.has(t)) score += 6;
        }
        if (matchedHexNum && raw.number === matchedHexNum) score += 8;
        if (combinedText.includes(raw.hexagram)) score += 16;
        if (queryTopics.has('partnership') && ['天水讼', '地山谦', '火泽睽', '泽水困'].includes(raw.hexagram)) score += 5;
        if (queryTopics.has('family') && ['风火家人', '火泽睽', '山风蛊'].includes(raw.hexagram)) score += 5;
        if (queryTopics.has('career') && ['乾为天', '地山谦', '火天大有', '地风升', '水山蹇'].includes(raw.hexagram)) score += 4;
        if (queryTopics.has('love') && ['风火家人', '泽山咸', '雷风恒', '雷泽归妹', '泽雷随'].includes(raw.hexagram)) score += 5;
        score += bigramOverlapCount(queryBigrams, getBigrams(`${raw.hexagram} ${raw.content}`)) * 0.45;
        return { raw, score, idx };
      })
      .filter(x => x.score >= 3)
      .sort((a, b) => b.score - a.score || a.idx - b.idx);

    const maxRjTotal = 3;
    for (const { raw } of scoredRj) {
      if (renjianSelected.length >= maxRjTotal) break;
      const entry = toRenjianKnowledgeEntry(raw, 340);
      if (renjianSelected.length > 0 && renjianChars + entry.content.length > RENJIAN_BUDGET) continue;
      renjianSelected.push(entry);
      renjianChars += entry.content.length;
    }
  } else {
    const topMatch = RENJIAN_INDEX.renjianEntries
      .map(raw => ({
        raw,
        score: bigramOverlapCount(queryBigrams, getBigrams(`${raw.hexagram} ${raw.content}`)),
      }))
      .filter(x => x.score >= 4)
      .sort((a, b) => b.score - a.score)[0];
    if (topMatch) {
      renjianSelected.push(toRenjianKnowledgeEntry(topMatch.raw, 300));
    }
  }

  return [...dimaiSelected, ...renjianSelected];
}

/**
 * 分域检索《地脉道》（地库）与《人间道》+ 十二地支脏腑常识（人库）。
 * 严格按需触发、控制字符预算，不干扰主线《天机道》检索纯度。
 */
export function retrieveSancaiKnowledge(
  chart: ZiweiChart,
  options?: RetrieveSancaiOptions,
): KnowledgeEntry[] {
  if (options?.useLinearBaseline) {
    return retrieveSancaiKnowledgeLinear(chart, options);
  }

  const state = getSancaiFastState();
  const cacheKey = buildSancaiCacheKey(chart, options);
  const cached = state.lruCache.get(cacheKey);
  if (cached) {
    return cached.slice();
  }

  const query = options?.query ?? '';
  const human = options?.human;
  const geo = options?.geo;
  const analysis = options?.analysis ?? analyzeSancai(chart, { human, geo });

  const combinedText = `${query} ${human?.currentConcern ?? ''} ${human?.occupation ?? ''} ${human?.pastMilestones ?? ''}`.trim();
  const queryTopics = extractTopics(combinedText);
  const queryBigramHashes = extractBigramHashes(combinedText);

  const dimaiSelected: KnowledgeEntry[] = [];
  const renjianSelected: KnowledgeEntry[] = [];

  // ── 1. 地库按需召回（0–3 条，预算 <= 1100 字）──────────────────────
  const dimaiTriggered = analysis.hasGeoInput || DIMAI_TRIGGER_RE.test(query);
  if (dimaiTriggered) {
    let dimaiChars = 0;
    const DIMAI_BUDGET = 1100;

    const hz = analysis.yangzhaiHexagram;
    if (hz && !hz.isCenter && hz.number) {
      const hex = state.dimaiHexByNum.get(hz.number);
      if (hex) {
        const entry = toDimaiHexEntry(hex, 720);
        dimaiSelected.push(entry);
        dimaiChars += entry.content.length;
      }
    } else {
      for (const hex of DIMAI_INDEX.hexagrams) {
        if (query.includes(hex.name)) {
          const entry = toDimaiHexEntry(hex, 680);
          dimaiSelected.push(entry);
          dimaiChars += entry.content.length;
          break;
        }
      }
    }

    const scoredPrinciples = DIMAI_INDEX.principles
      .map((p, idx) => {
        let score = 1;
        for (const t of p.topics) {
          if (queryTopics.has(t)) score += 6;
        }
        if (analysis.kitchenToiletAlerts.length > 0 && p.id === 'dimai-p6') score += 10;
        if (analysis.cityMigration && p.id === 'dimai-p1') score += 8;
        if (hz && !hz.isCenter && !hz.isAligned && p.id === 'dimai-p3') score += 9;
        if (/催婚|结婚|未婚/.test(combinedText) && p.id === 'dimai-p3') score += 8;
        score += countSortedOverlap(queryBigramHashes, state.dimaiPrincipleIndex.getDocBigrams(idx)) * 0.5;
        return { p, score };
      })
      .sort((a, b) => b.score - a.score);

    for (const { p } of scoredPrinciples) {
      if (dimaiSelected.length >= 3) break;
      const entry = toDimaiPrincipleEntry(p);
      if (dimaiSelected.length > 0 && dimaiChars + entry.content.length > DIMAI_BUDGET) continue;
      dimaiSelected.push(entry);
      dimaiChars += entry.content.length;
    }
  }

  // ── 2. 人库按需召回（0–3 条，预算 <= 900 字）──────────────────────
  const RENJIAN_BUDGET = 900;
  let renjianChars = 0;

  if (queryTopics.has('health')) {
    const jiPalace = chart.palaces.find(p => p.name === '疾厄宫');
    const jiBranchName = jiPalace ? BRANCHES[jiPalace.branch] : '';
    const jiSiHuaPalace = chart.palaces.find(p => p.stars.some(s => s.siHua === '忌'));
    const jiSiHuaBranchName = jiSiHuaPalace ? BRANCHES[jiSiHuaPalace.branch] : '';

    const organKeywords: string[] = [];
    if (jiBranchName) organKeywords.push(jiBranchName);
    if (jiSiHuaBranchName) organKeywords.push(jiSiHuaBranchName);
    if (/憋气|吵架|内耗|乳腺|结节|郁/.test(combinedText)) organKeywords.push('org-emotion-liver');
    if (/熬夜|倒班|夜班|护士|失眠|睡眠/.test(combinedText)) organKeywords.push('org-sleep-blood');
    if (/车祸|手术|外伤|血光|交通/.test(combinedText)) organKeywords.push('org-trauma-guard');
    for (const org of RENJIAN_INDEX.organEntries) {
      if (combinedText.includes(org.organ) || combinedText.includes(`${org.branch}宫`)) {
        organKeywords.push(org.id);
      }
    }

    const organCandidateIndices = state.organIndex.collectCandidates({ keywords: organKeywords });
    const scoredOrgans = organCandidateIndices
      .map(idx => {
        const org = RENJIAN_INDEX.organEntries[idx];
        let score = 0;
        if (org.branch === jiBranchName) score += 18;
        if (org.branch === jiSiHuaBranchName) score += 15;
        if (combinedText.includes(org.organ) || combinedText.includes(`${org.branch}宫`)) score += 12;
        if (org.id === 'org-emotion-liver' && /憋气|吵架|内耗|乳腺|结节|郁/.test(combinedText)) score += 11;
        if (org.id === 'org-sleep-blood' && /熬夜|倒班|夜班|护士|失眠|睡眠/.test(combinedText)) score += 11;
        if (org.id === 'org-trauma-guard' && /车祸|手术|外伤|血光|交通/.test(combinedText)) score += 11;
        return { org, score, idx };
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || a.idx - b.idx);

    for (const { org } of scoredOrgans.slice(0, 2)) {
      const entry = toOrganKnowledgeEntry(org);
      if (renjianChars + entry.content.length > RENJIAN_BUDGET && renjianSelected.length > 0) continue;
      renjianSelected.push(entry);
      renjianChars += entry.content.length;
    }
  }

  const isSancaiOrSpecific =
    analysis.hasHumanInput ||
    queryTopics.size > 0 ||
    /三才|人地|人间道|处世|格局|总览|大限/.test(query);

  if (isSancaiOrSpecific) {
    const matchedHexNum =
      analysis.yangzhaiHexagram && !analysis.yangzhaiHexagram.isCenter
        ? analysis.yangzhaiHexagram.number
        : undefined;

    const rjKeywords: string[] = [];
    if (matchedHexNum) rjKeywords.push(`hex-${matchedHexNum}`);
    if (queryTopics.has('partnership')) rjKeywords.push('天水讼', '地山谦', '火泽睽', '泽水困');
    if (queryTopics.has('family')) rjKeywords.push('风火家人', '火泽睽', '山风蛊');
    if (queryTopics.has('career')) rjKeywords.push('乾为天', '地山谦', '火天大有', '地风升', '水山蹇');
    if (queryTopics.has('love')) rjKeywords.push('风火家人', '泽山咸', '雷风恒', '雷泽归妹', '泽雷随');
    for (const raw of RENJIAN_INDEX.renjianEntries) {
      if (combinedText.includes(raw.hexagram)) rjKeywords.push(raw.hexagram);
    }

    const candIndices = state.renjianIndex.collectCandidates({
      topics: queryTopics,
      keywords: rjKeywords,
      bigramHashes: queryBigramHashes,
    });

    const scoredRj = candIndices
      .map(idx => {
        const raw = RENJIAN_INDEX.renjianEntries[idx];
        let score = 0;
        for (const t of raw.topics) {
          if (queryTopics.has(t)) score += 6;
        }
        if (matchedHexNum && raw.number === matchedHexNum) score += 8;
        if (combinedText.includes(raw.hexagram)) score += 16;
        if (queryTopics.has('partnership') && ['天水讼', '地山谦', '火泽睽', '泽水困'].includes(raw.hexagram)) score += 5;
        if (queryTopics.has('family') && ['风火家人', '火泽睽', '山风蛊'].includes(raw.hexagram)) score += 5;
        if (queryTopics.has('career') && ['乾为天', '地山谦', '火天大有', '地风升', '水山蹇'].includes(raw.hexagram)) score += 4;
        if (queryTopics.has('love') && ['风火家人', '泽山咸', '雷风恒', '雷泽归妹', '泽雷随'].includes(raw.hexagram)) score += 5;
        score += countSortedOverlap(queryBigramHashes, state.renjianIndex.getDocBigrams(idx)) * 0.45;
        return { raw, score, idx };
      })
      .filter(x => x.score >= 3)
      .sort((a, b) => b.score - a.score || a.idx - b.idx);

    const maxRjTotal = 3;
    for (const { raw } of scoredRj) {
      if (renjianSelected.length >= maxRjTotal) break;
      const entry = toRenjianKnowledgeEntry(raw, 340);
      if (renjianSelected.length > 0 && renjianChars + entry.content.length > RENJIAN_BUDGET) continue;
      renjianSelected.push(entry);
      renjianChars += entry.content.length;
    }
  } else {
    const candIndices = state.renjianIndex.collectCandidates({
      bigramHashes: queryBigramHashes,
    });
    const topMatch = candIndices
      .map(idx => ({
        idx,
        raw: RENJIAN_INDEX.renjianEntries[idx],
        score: countSortedOverlap(queryBigramHashes, state.renjianIndex.getDocBigrams(idx)),
      }))
      .filter(x => x.score >= 4)
      .sort((a, b) => b.score - a.score || a.idx - b.idx)[0];
    if (topMatch) {
      renjianSelected.push(toRenjianKnowledgeEntry(topMatch.raw, 300));
    }
  }

  const result = [...dimaiSelected, ...renjianSelected];
  state.lruCache.set(cacheKey, result);
  return result.slice();
}

export function formatSancaiKnowledgeForPrompt(entries: KnowledgeEntry[]): string {
  if (entries.length === 0) return '';
  return entries
    .map((entry, idx) => {
      const tag =
        entry.tier === 'dimai'
          ? '地脉道'
          : entry.tier === 'organ'
            ? '脏腑常识'
            : '人间道';
      const header = `${idx + 1}. [${tag} · ${entry.section}]`;
      const qPrefix = entry.question ? `主题：${entry.question}\n` : '';
      return `${header}\n${qPrefix}${entry.content}`;
    })
    .join('\n\n');
}
