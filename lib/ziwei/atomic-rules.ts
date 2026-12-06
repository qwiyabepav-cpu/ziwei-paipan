import rulesJson from './atomic-rules.json';
import {
  FastLruCache,
  computeChartFingerprint,
} from './fast-search';
import type { BrightnessRaw, Palace, ZiweiChart } from './types';

export interface AtomicRuleCondition {
  mingStars?: string[];
  anyPalaceStars?: string[];
  targetPalace?: string;
  sihua?: string[];
  shaPresent?: boolean;
  brightness?: BrightnessRaw[];
  topics?: string[];
}

export interface AtomicRule {
  id: string;
  title: string;
  condition: AtomicRuleCondition;
  verdict: string;
  quote: string;
  source: string;
  tier: 'rule' | 'oral' | 'wisdom' | 'classic';
  weight: number;
}

export interface MatchAtomicRulesOptions {
  limit?: number;
  topics?: string[];
  targetPalace?: string;
  minScore?: number;
  skipCache?: boolean;
}

export const ATOMIC_RULES: AtomicRule[] = rulesJson as AtomicRule[];

const QUERY_TOPIC_MATCHERS: Array<[string, RegExp]> = [
  ['love', /感情|婚姻|夫妻|结婚|配偶|桃花|离婚|二婚|死别|生离|克夫|克妻|伴侣/],
  ['career', /官禄|事业|工作|当官|做官|公职|武职|文职|创业|老板|仕途|职场|跳槽|升职/],
  ['wealth', /财帛|财运|赚钱|发财|钱财|禄存|禄马|化禄|破财|田宅|置产|合伙|经商|买房|投资/],
  ['health', /疾厄|健康|生病|手术|脏腑|经络|中风|眼|胃|肝|心|肺|肾|脾|胆|大肠|血光|身体/],
  ['personality', /性格|个性|性情|脾气|心性|刚强|固执|孤僻|聪明|才艺|长相|外貌/],
  ['family', /父母|兄弟|子女|六亲|儿子|女儿|父亲|母亲|祖业|家庭/],
  ['daxian', /大限|大运|流年|十年|斗君|流月|流日|闰月|定生时|运势/],
  ['overview', /命格|总览|格局|三方四正|空宫|三合|庙旺|落陷/],
];

const QUERY_PALACE_NAMES = [
  '命宫', '身宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫',
  '疾厄宫', '迁移宫', '交友宫', '官禄宫', '田宅宫', '福德宫', '父母宫',
];

const QUERY_STAR_NAMES = [
  '紫微', '天机', '太阳', '武曲', '天同', '廉贞',
  '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
  '左辅', '右弼', '文昌', '文曲', '天魁', '天钺',
  '擎羊', '陀罗', '火星', '铃星', '地空', '地劫',
  '禄存', '天马', '红鸾', '天喜', '天刑', '天姚', '孤辰', '寡宿', '天哭', '天虚',
];

interface AtomicRuleIndex {
  mingStarPostings: Map<string, Uint32Array>;
  palaceStarPostings: Map<string, Map<string, Uint32Array>>;
  palaceOnlyPostings: Map<string, Uint32Array>;
  anyStarPostings: Map<string, Uint32Array>;
  sihuaOnlyPostings: Map<string, Uint32Array>;
  generalPostings: Uint32Array;
  seenGen: Uint32Array;
  candidatesBuf: Uint32Array;
  currentGen: number;
  lruCache: FastLruCache<AtomicRule[]>;
  factsCache: FastLruCache<ChartMatchFacts>;
}

let cachedAtomicIndex: AtomicRuleIndex | null = null;

function freezePostingMap(src: Map<string, number[]>): Map<string, Uint32Array> {
  const out = new Map<string, Uint32Array>();
  for (const [k, arr] of src) {
    out.set(k, Uint32Array.from(arr));
  }
  return out;
}

function pushPosting(map: Map<string, number[]>, key: string, idx: number): void {
  let list = map.get(key);
  if (!list) {
    list = [idx];
    map.set(key, list);
  } else if (list[list.length - 1] !== idx) {
    list.push(idx);
  }
}

function getAtomicRuleIndex(): AtomicRuleIndex {
  if (cachedAtomicIndex) return cachedAtomicIndex;

  const tmpMing = new Map<string, number[]>();
  const tmpPalaceStar = new Map<string, Map<string, number[]>>();
  const tmpPalaceOnly = new Map<string, number[]>();
  const tmpAnyStar = new Map<string, number[]>();
  const tmpSihuaOnly = new Map<string, number[]>();
  const tmpGeneral: number[] = [];

  for (let i = 0; i < ATOMIC_RULES.length; i += 1) {
    const cond = ATOMIC_RULES[i].condition;
    if (cond.mingStars && cond.mingStars.length > 0) {
      pushPosting(tmpMing, cond.mingStars[0], i);
    } else if (cond.targetPalace && cond.anyPalaceStars && cond.anyPalaceStars.length > 0) {
      let inner = tmpPalaceStar.get(cond.targetPalace);
      if (!inner) {
        inner = new Map<string, number[]>();
        tmpPalaceStar.set(cond.targetPalace, inner);
      }
      pushPosting(inner, cond.anyPalaceStars[0], i);
    } else if (cond.targetPalace) {
      pushPosting(tmpPalaceOnly, cond.targetPalace, i);
    } else if (cond.anyPalaceStars && cond.anyPalaceStars.length > 0) {
      pushPosting(tmpAnyStar, cond.anyPalaceStars[0], i);
    } else if (cond.sihua && cond.sihua.length > 0) {
      pushPosting(tmpSihuaOnly, cond.sihua[0], i);
    } else {
      tmpGeneral.push(i);
    }
  }

  const frozenPalaceStar = new Map<string, Map<string, Uint32Array>>();
  for (const [pal, inner] of tmpPalaceStar) {
    frozenPalaceStar.set(pal, freezePostingMap(inner));
  }

  cachedAtomicIndex = {
    mingStarPostings: freezePostingMap(tmpMing),
    palaceStarPostings: frozenPalaceStar,
    palaceOnlyPostings: freezePostingMap(tmpPalaceOnly),
    anyStarPostings: freezePostingMap(tmpAnyStar),
    sihuaOnlyPostings: freezePostingMap(tmpSihuaOnly),
    generalPostings: Uint32Array.from(tmpGeneral),
    seenGen: new Uint32Array(ATOMIC_RULES.length),
    candidatesBuf: new Uint32Array(ATOMIC_RULES.length),
    currentGen: 0,
    lruCache: new FastLruCache<AtomicRule[]>(256),
    factsCache: new FastLruCache<ChartMatchFacts>(64),
  };
  return cachedAtomicIndex;
}

interface ChartMatchFacts {
  palaceByName: Map<string, Palace>;
  palaceEffectiveStars: Map<string, Set<string>>;
  palaceEffectiveStarArrays: Array<[string, string[]]>;
  palaceShaPresent: Map<string, boolean>;
  palaceSiHua: Map<string, Set<string>>;
  palaceBrightness: Map<string, Map<string, BrightnessRaw>>;
  sanFangStars: Set<string>;
  allStarPalaces: Map<string, Palace[]>;
  allStarsArray: string[];
  allSiHua: Set<string>;
}

function extractChartMatchFacts(chart: ZiweiChart): ChartMatchFacts {
  const palaceByBranch = new Map<number, Palace>();
  const palaceByName = new Map<string, Palace>();
  for (let i = 0; i < chart.palaces.length; i += 1) {
    const p = chart.palaces[i];
    palaceByBranch.set(p.branch, p);
    palaceByName.set(p.name, p);
    if (p.branch === chart.shenGongBranch) {
      palaceByName.set('身宫', p);
    }
  }

  const palaceEffectiveStars = new Map<string, Set<string>>();
  const palaceShaPresent = new Map<string, boolean>();
  const palaceSiHua = new Map<string, Set<string>>();
  const palaceBrightness = new Map<string, Map<string, BrightnessRaw>>();
  const allStarPalaces = new Map<string, Palace[]>();
  const allSiHua = new Set<string>();

  for (let i = 0; i < chart.palaces.length; i += 1) {
    const p = chart.palaces[i];
    const effStars = new Set<string>();
    const shSet = new Set<string>();
    const brMap = new Map<string, BrightnessRaw>();
    let hasMajor = false;
    let hasSha = false;

    for (let j = 0; j < p.stars.length; j += 1) {
      const s = p.stars[j];
      if (s.type === 'major') hasMajor = true;
      if (s.type === 'sha') hasSha = true;
      effStars.add(s.name);
      if (s.siHua) {
        const shName = `化${s.siHua}`;
        shSet.add(shName);
        allSiHua.add(shName);
      }
      if (s.brightnessRaw) {
        brMap.set(s.name, s.brightnessRaw);
      }
      let pList = allStarPalaces.get(s.name);
      if (!pList) {
        pList = [p];
        allStarPalaces.set(s.name, pList);
      } else {
        pList.push(p);
      }
    }

    // 空宫借对宫主星（含对宫主星四化与亮度参考）
    if (!hasMajor) {
      const opp = palaceByBranch.get((p.branch + 6) % 12);
      if (opp) {
        for (let j = 0; j < opp.stars.length; j += 1) {
          const s = opp.stars[j];
          if (s.type !== 'major') continue;
          effStars.add(s.name);
          if (s.siHua) shSet.add(`化${s.siHua}`);
          if (s.brightnessRaw && !brMap.has(s.name)) brMap.set(s.name, s.brightnessRaw);
        }
      }
    }

    palaceEffectiveStars.set(p.name, effStars);
    palaceShaPresent.set(p.name, hasSha);
    palaceSiHua.set(p.name, shSet);
    palaceBrightness.set(p.name, brMap);
    if (p.branch === chart.shenGongBranch) {
      palaceEffectiveStars.set('身宫', effStars);
      palaceShaPresent.set('身宫', hasSha);
      palaceSiHua.set('身宫', shSet);
      palaceBrightness.set('身宫', brMap);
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
    const p = palaceByBranch.get(b);
    if (!p) continue;
    const eff = palaceEffectiveStars.get(p.name);
    if (eff) {
      for (const st of eff) sanFangStars.add(st);
    }
  }

  return {
    palaceByName,
    palaceEffectiveStars,
    palaceEffectiveStarArrays: Array.from(palaceEffectiveStars.entries()).map(([k, s]) => [k, Array.from(s)]),
    palaceShaPresent,
    palaceSiHua,
    palaceBrightness,
    sanFangStars,
    allStarPalaces,
    allStarsArray: Array.from(allStarPalaces.keys()),
    allSiHua,
  };
}

function evaluateRuleMatch(
  rule: AtomicRule,
  facts: ChartMatchFacts,
  queryTopics: Set<string>,
  queryPalaces: Set<string>,
  queryStars: Set<string>,
  querySiHua: Set<string>,
  preferredPalace?: string
): number {
  const cond = rule.condition;
  let bonus = 0;

  // 1. Check mingStars
  if (cond.mingStars && cond.mingStars.length > 0) {
    const mingEff = facts.palaceEffectiveStars.get('命宫');
    if (!mingEff) return -1;
    for (let i = 0; i < cond.mingStars.length; i += 1) {
      if (!mingEff.has(cond.mingStars[i])) return -1;
    }
    bonus += 3.2;
  }

  // 2. Check targetPalace
  if (cond.targetPalace) {
    const tp = facts.palaceByName.get(cond.targetPalace);
    const tpStars = facts.palaceEffectiveStars.get(cond.targetPalace);
    if (!tp || !tpStars) return -1;

    if (cond.anyPalaceStars && cond.anyPalaceStars.length > 0) {
      for (let i = 0; i < cond.anyPalaceStars.length; i += 1) {
        if (!tpStars.has(cond.anyPalaceStars[i])) return -1;
      }
      bonus += 2.2 + cond.anyPalaceStars.length * 1.1;
    }

    if (cond.sihua && cond.sihua.length > 0) {
      const tpSiHua = facts.palaceSiHua.get(cond.targetPalace);
      if (!tpSiHua) return -1;
      const hitSh = cond.sihua.some(sh => tpSiHua.has(sh));
      if (!hitSh) return -1;
      bonus += 2.2;
    }

    if (cond.shaPresent !== undefined) {
      const hasSha = facts.palaceShaPresent.get(cond.targetPalace) ?? false;
      if (hasSha !== cond.shaPresent) return -1;
      bonus += 1.0;
    }

    if (cond.brightness && cond.brightness.length > 0) {
      const brMap = facts.palaceBrightness.get(cond.targetPalace);
      if (!brMap) return -1;
      const checkStars = cond.mingStars ?? cond.anyPalaceStars;
      let brOk = false;
      if (checkStars && checkStars.length > 0) {
        for (const st of checkStars) {
          const br = brMap.get(st);
          if (br && cond.brightness.includes(br)) {
            brOk = true;
            break;
          }
        }
      } else {
        for (const br of brMap.values()) {
          if (cond.brightness.includes(br)) {
            brOk = true;
            break;
          }
        }
      }
      if (!brOk) return -1;
      bonus += 1.5;
    }

    bonus += 1.6;
    if (preferredPalace === cond.targetPalace || queryPalaces.has(cond.targetPalace)) {
      bonus += 3.5;
    }
  } else if (cond.anyPalaceStars && cond.anyPalaceStars.length > 0) {
    // No targetPalace: check star co-occurrence in a single palace OR in 命宫三方四正
    const reqStars = cond.anyPalaceStars;
    let matchedPalace: Palace | undefined;

    if (reqStars.length === 1) {
      const candidates = facts.allStarPalaces.get(reqStars[0]);
      if (!candidates || candidates.length === 0) return -1;
      matchedPalace = candidates.find(p => {
        if (cond.sihua && cond.sihua.length > 0) {
          const stObj = p.stars.find(s => s.name === reqStars[0]);
          if (!stObj?.siHua || !cond.sihua.includes(`化${stObj.siHua}`)) return false;
        }
        if (cond.brightness && cond.brightness.length > 0) {
          const stObj = p.stars.find(s => s.name === reqStars[0]);
          if (!stObj?.brightnessRaw || !cond.brightness.includes(stObj.brightnessRaw)) return false;
        }
        if (cond.shaPresent !== undefined) {
          const hasSha = facts.palaceShaPresent.get(p.name) ?? false;
          if (hasSha !== cond.shaPresent) return false;
        }
        return true;
      });
      if (!matchedPalace) return -1;
      bonus += 1.2;
    } else {
      // Multi-star: check co-location in any single palace first, or all in 命宫三方四正
      const firstPalaces = facts.allStarPalaces.get(reqStars[0]) ?? [];
      matchedPalace = firstPalaces.find(p => {
        const eff = facts.palaceEffectiveStars.get(p.name);
        if (!eff || !reqStars.every(st => eff.has(st))) return false;
        if (cond.brightness && cond.brightness.length > 0) {
          const brMap = facts.palaceBrightness.get(p.name);
          if (!brMap || !reqStars.some(st => {
            const br = brMap.get(st);
            return br !== undefined && cond.brightness!.includes(br);
          })) {
            return false;
          }
        }
        if (cond.sihua && cond.sihua.length > 0) {
          const shSet = facts.palaceSiHua.get(p.name);
          if (!shSet || !cond.sihua.some(sh => shSet.has(sh))) return false;
        }
        return true;
      });

      const inSanFang = !matchedPalace && reqStars.every(st => facts.sanFangStars.has(st));
      if (!matchedPalace && !inSanFang) return -1;
      bonus += matchedPalace ? 2.6 : 1.8;
    }
  } else if (cond.sihua && cond.sihua.length > 0) {
    if (!cond.sihua.some(sh => facts.allSiHua.has(sh))) return -1;
    bonus += 1.0;
  }

  // Query signal alignment boosts
  if (cond.topics && queryTopics.size > 0) {
    for (let i = 0; i < cond.topics.length; i += 1) {
      const t = cond.topics[i];
      if (queryTopics.has(t)) bonus += t === 'overview' ? 0.6 : 2.5;
    }
  }
  if (queryStars.size > 0) {
    if (cond.mingStars) {
      for (let i = 0; i < cond.mingStars.length; i += 1) {
        if (queryStars.has(cond.mingStars[i])) bonus += 2.2;
      }
    }
    if (cond.anyPalaceStars) {
      for (let i = 0; i < cond.anyPalaceStars.length; i += 1) {
        if (queryStars.has(cond.anyPalaceStars[i])) bonus += 2.2;
      }
    }
  }
  if (cond.sihua && querySiHua.size > 0) {
    for (let i = 0; i < cond.sihua.length; i += 1) {
      if (querySiHua.has(cond.sihua[i])) bonus += 2.2;
    }
  }

  return rule.weight + bonus;
}

/**
 * Matches deterministic《天机道》& classic atomic rules against a `ZiweiChart` and optional query
 * in < 0.1 ms using inverted posting lists and a 256-entry LRU cache.
 */
export function matchAtomicRules(
  chart: ZiweiChart,
  query = '',
  opts?: MatchAtomicRulesOptions
): AtomicRule[] {
  const limit = Math.max(1, Math.min(30, opts?.limit ?? 10));
  const minScore = opts?.minScore ?? 0;
  const idx = getAtomicRuleIndex();

  const topicsKey = opts?.topics?.length ? opts.topics.join(',') : '';
  const targetPalKey = opts?.targetPalace ?? '';
  const chartFp = computeChartFingerprint(chart);

  if (!opts?.skipCache) {
    const cacheKey = `${limit}|${minScore}|${targetPalKey}|${topicsKey}|${query}|${chartFp}`;
    const cached = idx.lruCache.get(cacheKey);
    if (cached) return cached.slice();

    const result = runIndexedAtomicMatch(idx, chart, chartFp, query, limit, minScore, opts);
    idx.lruCache.set(cacheKey, result);
    return result.slice();
  }

  return runIndexedAtomicMatch(idx, chart, chartFp, query, limit, minScore, opts);
}

function runIndexedAtomicMatch(
  idx: AtomicRuleIndex,
  chart: ZiweiChart,
  chartFp: string,
  query: string,
  limit: number,
  minScore: number,
  opts?: MatchAtomicRulesOptions
): AtomicRule[] {
  let facts = idx.factsCache.get(chartFp);
  if (!facts) {
    facts = extractChartMatchFacts(chart);
    idx.factsCache.set(chartFp, facts);
  }

  const queryTopics = new Set<string>(opts?.topics ?? []);
  if (query) {
    for (let i = 0; i < QUERY_TOPIC_MATCHERS.length; i += 1) {
      const [topic, re] = QUERY_TOPIC_MATCHERS[i];
      if (re.test(query)) queryTopics.add(topic);
    }
  }
  const queryPalaces = new Set<string>();
  if (opts?.targetPalace) queryPalaces.add(opts.targetPalace);
  if (query) {
    for (let i = 0; i < QUERY_PALACE_NAMES.length; i += 1) {
      if (query.includes(QUERY_PALACE_NAMES[i])) queryPalaces.add(QUERY_PALACE_NAMES[i]);
    }
  }
  const queryStars = new Set<string>();
  if (query) {
    for (let i = 0; i < QUERY_STAR_NAMES.length; i += 1) {
      if (query.includes(QUERY_STAR_NAMES[i])) queryStars.add(QUERY_STAR_NAMES[i]);
    }
  }
  const querySiHua = new Set<string>();
  if (query) {
    if (query.includes('化禄')) querySiHua.add('化禄');
    if (query.includes('化权')) querySiHua.add('化权');
    if (query.includes('化科')) querySiHua.add('化科');
    if (query.includes('化忌')) querySiHua.add('化忌');
  }

  idx.currentGen += 1;
  if (idx.currentGen >= 0xffffffff) {
    idx.seenGen.fill(0);
    idx.currentGen = 1;
  }
  const gen = idx.currentGen;
  const seen = idx.seenGen;
  const candidates = idx.candidatesBuf;
  let candidateCount = 0;

  const collect = (list: Uint32Array | undefined) => {
    if (!list) return;
    for (let i = 0; i < list.length; i += 1) {
      const ruleIdx = list[i];
      if (seen[ruleIdx] !== gen) {
        seen[ruleIdx] = gen;
        candidates[candidateCount] = ruleIdx;
        candidateCount += 1;
      }
    }
  };

  // 1. Ming stars
  const mingStars = facts.palaceEffectiveStars.get('命宫');
  if (mingStars) {
    for (const st of mingStars) {
      collect(idx.mingStarPostings.get(st));
    }
  }

  // 2. Palace + Star & Palace-only
  const palArrays = facts.palaceEffectiveStarArrays;
  for (let i = 0; i < palArrays.length; i += 1) {
    const [palName, effStars] = palArrays[i];
    collect(idx.palaceOnlyPostings.get(palName));
    const starMap = idx.palaceStarPostings.get(palName);
    if (starMap) {
      for (let j = 0; j < effStars.length; j += 1) {
        collect(starMap.get(effStars[j]));
      }
    }
  }

  // 3. Any-palace stars
  const allStars = facts.allStarsArray;
  for (let i = 0; i < allStars.length; i += 1) {
    collect(idx.anyStarPostings.get(allStars[i]));
  }

  // 4. SiHua-only & General
  for (const sh of facts.allSiHua) {
    collect(idx.sihuaOnlyPostings.get(sh));
  }
  collect(idx.generalPostings);

  const scoredIdx: number[] = [];
  const scoredVal: number[] = [];
  for (let i = 0; i < candidateCount; i += 1) {
    const ruleIdx = candidates[i];
    const rule = ATOMIC_RULES[ruleIdx];
    const score = evaluateRuleMatch(
      rule,
      facts,
      queryTopics,
      queryPalaces,
      queryStars,
      querySiHua,
      opts?.targetPalace
    );
    if (score >= minScore) {
      scoredIdx.push(ruleIdx);
      scoredVal.push(score);
    }
  }

  // Top-K selection / partial sort without allocating 300 wrapper objects
  const order = new Array<number>(scoredIdx.length);
  for (let i = 0; i < scoredIdx.length; i += 1) order[i] = i;
  order.sort((a, b) => scoredVal[b] - scoredVal[a] || scoredIdx[a] - scoredIdx[b]);

  const out: AtomicRule[] = [];
  for (let i = 0; i < order.length && out.length < limit; i += 1) {
    out.push(ATOMIC_RULES[scoredIdx[order[i]]]);
  }
  return out;
}

/**
 * Formats matched atomic rules into crisp, traceable citations for AI prompts or CLI output.
 */
export function formatAtomicRulesForPrompt(rules: AtomicRule[]): string {
  if (rules.length === 0) return '';
  return rules
    .map((rule, i) => `${i + 1}. ${rule.source} ${rule.title}\n   断语：${rule.verdict}\n   原文：「${rule.quote}」`)
    .join('\n');
}
