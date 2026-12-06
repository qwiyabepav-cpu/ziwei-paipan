import { matchAtomicRules, type AtomicRule } from './atomic-rules';
import { BRANCHES, SI_HUA_TABLE, STEMS } from './constants';
import { detectPatterns } from './patterns';
import { evaluateStarSystems, type StarSystemMatch } from './star-systems';
import { computeTransitInfo, formatLunarMonth, type TimeView } from './transit';
import type { DaXian, Palace, SiHua, Star, ZiweiChart } from './types';

export type { StarSystemMatch };

export interface InferenceOptions {
  view?: TimeView;
  liunianYear?: number;
  liuyueMonth?: number;
  liuriDate?: string;
  liushiHour?: number;
}

export interface ClampingInfo {
  palaceName: string;
  palaceBranch: number;
  palaceLabel: string;
  flankName: string;
  polarity: 'lucky' | 'sha';
  severity: 'high' | 'medium';
  detail: string;
}

export interface SiHuaOverlayEntry {
  layer: '本命' | '大限' | '流年';
  type: SiHua;
  starName: string;
}

export interface SiHuaOverlayItem {
  palaceName: string;
  palaceBranch: number;
  palaceLabel: string;
  kind: '重灾警报' | '强力爆发' | '吉凶交战';
  title: string;
  entries: SiHuaOverlayEntry[];
  detail: string;
}

export type DaXianVerdict = '起势大攻' | '稳中求进' | '守成避险' | '高危严防';

export interface DaXianRating {
  index: number;
  startAge: number;
  endAge: number;
  palaceName: string;
  palaceBranch: number;
  ganzhi: string;
  score: number;
  verdict: DaXianVerdict;
  reasons: string[];
  isCurrent: boolean;
}

export interface PatternAuditItem {
  name: string;
  status: '真成格' | '带瑕可用' | '破格警示';
  palaces: string[];
  detail: string;
  source?: string;
}

export interface PersonaContrast {
  outerMask: string;
  innerCore: string;
  tearPoint: string;
}

export interface HardJudgmentItem {
  tag: string;
  severity: 'high' | 'medium';
  verdict: string;
}

export interface MasterDiagnosis {
  clampings: ClampingInfo[];
  sihuaOverlays: SiHuaOverlayItem[];
  daXianTimeline: DaXianRating[];
  bestDaXians: DaXianRating[];
  riskiestDaXians: DaXianRating[];
  patternAudits: PatternAuditItem[];
  personaContrast: PersonaContrast;
  calibrationClues: string[];
  hardJudgments: HardJudgmentItem[];
  starSystemVerdicts?: StarSystemMatch[];
  atomicRulesMatched?: AtomicRule[];
}

const SI_HUA_ORDER: readonly SiHua[] = ['禄', '权', '科', '忌'];

const LUCKY_AUX_STARS = new Set(['左辅', '右弼', '天魁', '天钺', '文昌', '文曲', '禄存']);
const SHA_STARS = new Set(['擎羊', '陀罗', '火星', '铃星', '地空', '地劫']);

const BRANCH_ZANGFU_MAP: Record<number, { organs: string; trauma: string }> = {
  0: { organs: '胆、肾膀胱泌尿系统', trauma: '下肢水湿、耳鸣或泌尿发炎' },
  1: { organs: '脾胃消化与肝胆代谢', trauma: '腹部闷胀、左肩或膝踝扭挫' },
  2: { organs: '肺与呼吸系统、肝木筋脉', trauma: '右脚及筋骨关节损伤、久咳' },
  3: { organs: '肝胆疏泄、颈肩神经与四肢', trauma: '肝火目赤、颈椎及左肋拉伤' },
  4: { organs: '脾胃湿热、消化道与皮肤', trauma: '胃酸反流、肠道或湿疹过敏' },
  5: { organs: '心血循环、肝火与咽喉口腔', trauma: '熬夜心悸、烫伤或口腔溃疡' },
  6: { organs: '心脏血管、眼目与血压神经', trauma: '心律失眠、眼疾或偏头痛' },
  7: { organs: '脾胃运化、胰腺与肌肉倦怠', trauma: '饮食失节胃痛、腰腹疲乏' },
  8: { organs: '肺经、大肠排泄与骨骼', trauma: '呼吸敏感、大肠或左臂骨折跌伤' },
  9: { organs: '肺金、咽喉鼻腔与呼吸道', trauma: '扁桃体咽炎、牙齿或锐器割伤' },
  10: { organs: '命门肾气、胃部与下肢血液', trauma: '腰脊劳损、胃寒或足踝旧伤' },
  11: { organs: '肾与内分泌、生殖及泌尿', trauma: '水肿虚寒、妇科男科或熬夜伤阴' },
};

function ganzhi(p: Palace): string {
  return `${STEMS[p.stem]}${BRANCHES[p.branch]}`;
}

function isBright(star?: Star): boolean {
  if (!star) return false;
  if (star.brightnessRaw) {
    return star.brightnessRaw === '庙' || star.brightnessRaw === '旺';
  }
  return star.brightness === 'bright';
}

function isDim(star?: Star): boolean {
  if (!star) return false;
  if (star.brightnessRaw) {
    return star.brightnessRaw === '陷' || star.brightnessRaw === '地';
  }
  return star.brightness === 'dim';
}

function getEffectiveMajors(
  palace: Palace,
  palaceByBranch: Map<number, Palace>
): { stars: Star[]; borrowed: boolean; fromPalace?: Palace } {
  const own = palace.stars.filter(s => s.type === 'major');
  if (own.length > 0) return { stars: own, borrowed: false };
  const opp = palaceByBranch.get((palace.branch + 6) % 12);
  return {
    stars: opp ? opp.stars.filter(s => s.type === 'major') : [],
    borrowed: true,
    fromPalace: opp,
  };
}

function hasStarPairFlanking(prev: Palace, next: Palace, a: string, b: string): boolean {
  const prevHasA = prev.stars.some(s => s.name === a);
  const nextHasB = next.stars.some(s => s.name === b);
  const prevHasB = prev.stars.some(s => s.name === b);
  const nextHasA = next.stars.some(s => s.name === a);
  return (prevHasA && nextHasB) || (prevHasB && nextHasA);
}

/** 1. 邻宫夹拱检测 */
function detectClampings(
  chart: ZiweiChart,
  palaceByBranch: Map<number, Palace>
): ClampingInfo[] {
  const focusNames = new Set(['命宫', '财帛宫', '官禄宫', '夫妻宫', '福德宫', '田宅宫']);
  const results: ClampingInfo[] = [];

  for (const palace of chart.palaces) {
    if (!focusNames.has(palace.name) && !palace.isShenGong) continue;
    const prev = palaceByBranch.get((palace.branch + 11) % 12);
    const next = palaceByBranch.get((palace.branch + 1) % 12);
    if (!prev || !next) continue;

    const pTag = `${palace.name}${palace.isShenGong && !palace.isMingGong ? '[身]' : ''}`;
    const pLabel = `${pTag}[${ganzhi(palace)}]`;
    const opp = palaceByBranch.get((palace.branch + 6) % 12);
    const ownJi = palace.stars.find(s => s.siHua === '忌');
    const oppJi = palace.stars.every(s => s.type !== 'major')
      ? opp?.stars.find(s => s.siHua === '忌')
      : undefined;
    const effectiveJi = ownJi ?? oppJi;

    if (hasStarPairFlanking(prev, next, '太阳', '太阴')) {
      const sun = [...prev.stars, ...next.stars].find(s => s.name === '太阳');
      const moon = [...prev.stars, ...next.stars].find(s => s.name === '太阴');
      const bothBright = isBright(sun) && isBright(moon);
      const anyDim = isDim(sun) || isDim(moon);
      results.push({
        palaceName: palace.name,
        palaceBranch: palace.branch,
        palaceLabel: pLabel,
        flankName: bothBright ? '日月夹（双明）' : anyDim ? '日月夹（带陷）' : '日月夹',
        polarity: 'lucky',
        severity: bothBright ? 'high' : 'medium',
        detail: bothBright
          ? `${prev.name}[${ganzhi(prev)}]与${next.name}[${ganzhi(next)}]日月庙旺夹拱${pTag}，主贵人明助、气宇光明。`
          : `${prev.name}与${next.name}日月分夹${pTag}${anyDim ? '（惜有一星失辉，辛劳方得助力）' : ''}。`,
      });
    }

    if (hasStarPairFlanking(prev, next, '左辅', '右弼')) {
      results.push({
        palaceName: palace.name,
        palaceBranch: palace.branch,
        palaceLabel: pLabel,
        flankName: '辅弼夹',
        polarity: 'lucky',
        severity: 'high',
        detail: `左右辅弼夹拱${pTag}，实务贵人护持力强，遇波折易有人搭桥解围。`,
      });
    }

    if (hasStarPairFlanking(prev, next, '天魁', '天钺')) {
      results.push({
        palaceName: palace.name,
        palaceBranch: palace.branch,
        palaceLabel: pLabel,
        flankName: '魁钺夹',
        polarity: 'lucky',
        severity: 'high',
        detail: `天魁天钺夹拱${pTag}，主长辈上司提携、关键节点遇明师或机会敲门。`,
      });
    }

    if (hasStarPairFlanking(prev, next, '文昌', '文曲')) {
      results.push({
        palaceName: palace.name,
        palaceBranch: palace.branch,
        palaceLabel: pLabel,
        flankName: '昌曲夹',
        polarity: 'lucky',
        severity: 'medium',
        detail: `文昌文曲夹拱${pTag}，主文书名声、考运契约与专业表达加成。`,
      });
    }

    const prevHasLu = prev.stars.some(s => s.siHua === '禄' || s.name === '禄存');
    const nextHasLu = next.stars.some(s => s.siHua === '禄' || s.name === '禄存');
    const prevHasQuanKe = prev.stars.some(s => s.siHua === '权' || s.siHua === '科');
    const nextHasQuanKe = next.stars.some(s => s.siHua === '权' || s.siHua === '科');
    if ((prevHasLu && nextHasQuanKe) || (nextHasLu && prevHasQuanKe)) {
      results.push({
        palaceName: palace.name,
        palaceBranch: palace.branch,
        palaceLabel: pLabel,
        flankName: '禄权/禄科夹',
        polarity: 'lucky',
        severity: 'high',
        detail: `${prev.name}与${next.name}禄星配权/科夹拱${pTag}，主资源与名权托底。`,
      });
    }

    if (hasStarPairFlanking(prev, next, '擎羊', '陀罗')) {
      const hasLucun = palace.stars.some(s => s.name === '禄存');
      if (effectiveJi) {
        results.push({
          palaceName: palace.name,
          palaceBranch: palace.branch,
          palaceLabel: pLabel,
          flankName: '羊陀夹忌',
          polarity: 'sha',
          severity: 'high',
          detail: `擎羊陀罗紧夹${pTag}且宫内${ownJi ? `坐${ownJi.name}化忌` : `借对宫${effectiveJi.name}化忌`}${hasLucun ? '（禄存亦被羊陀忌所困）' : ''}，属硬伤夹局：进退受掣肘、易在人际/钱财上闷吃大亏。`,
        });
      } else {
        results.push({
          palaceName: palace.name,
          palaceBranch: palace.branch,
          palaceLabel: pLabel,
          flankName: hasLucun ? '羊陀夹禄' : '羊陀夹',
          polarity: 'sha',
          severity: hasLucun ? 'medium' : 'high',
          detail: hasLucun
            ? `禄存守${pTag}故天然受羊陀夹护：有积蓄底气但防守心重、不敢放手大赌，遇忌冲即化险。`
            : `擎羊陀罗夹${pTag}，防外界摩擦挤兑与明暗掣肘。`,
        });
      }
    }

    if (hasStarPairFlanking(prev, next, '火星', '铃星')) {
      results.push({
        palaceName: palace.name,
        palaceBranch: palace.branch,
        palaceLabel: pLabel,
        flankName: '火铃夹',
        polarity: 'sha',
        severity: 'high',
        detail: `火星铃星夹逼${pTag}，主节奏急躁、突发性消耗或关系骤然生变。`,
      });
    }

    if (hasStarPairFlanking(prev, next, '地空', '地劫')) {
      results.push({
        palaceName: palace.name,
        palaceBranch: palace.branch,
        palaceLabel: pLabel,
        flankName: '空劫夹',
        polarity: 'sha',
        severity: 'high',
        detail: `地空地劫夹制${pTag}，主半路截胡、账面虚耗、落空感强，忌重资产加杠杆或空想投资。`,
      });
    }
  }

  return results;
}

function collectLayerSiHua(
  stem: number,
  layer: '本命' | '大限' | '流年',
  palaces: Palace[]
): Map<number, SiHuaOverlayEntry[]> {
  const byBranch = new Map<number, SiHuaOverlayEntry[]>();
  const stars = SI_HUA_TABLE[stem];
  if (!stars) return byBranch;
  stars.forEach((starName, idx) => {
    const target = palaces.find(p => p.stars.some(s => s.name === starName));
    if (!target) return;
    const arr = byBranch.get(target.branch) ?? [];
    arr.push({ layer, type: SI_HUA_ORDER[idx], starName });
    byBranch.set(target.branch, arr);
  });
  return byBranch;
}

/** 2. 三层四化叠宫冲突表 */
function analyzeSiHuaOverlays(
  chart: ZiweiChart,
  palaceByBranch: Map<number, Palace>,
  options?: InferenceOptions
): SiHuaOverlayItem[] {
  const transit = computeTransitInfo(chart, {
    view: options?.view ?? 'mingpan',
    year: options?.liunianYear,
    lunarMonth: options?.liuyueMonth,
    solarDate: options?.liuriDate,
    hourBranch: options?.liushiHour,
  });

  const currentDx =
    chart.currentDaXianIndex >= 0 ? chart.daXians[chart.currentDaXianIndex] : undefined;
  const dxPalace = currentDx ? palaceByBranch.get(currentDx.palaceBranch) : undefined;

  const merged = new Map<number, SiHuaOverlayEntry[]>();
  const mergeLayer = (m: Map<number, SiHuaOverlayEntry[]>) => {
    for (const [b, list] of m.entries()) {
      const cur = merged.get(b) ?? [];
      cur.push(...list);
      merged.set(b, cur);
    }
  };

  mergeLayer(collectLayerSiHua(chart.lunarInfo.yearStem, '本命', chart.palaces));
  if (dxPalace) mergeLayer(collectLayerSiHua(dxPalace.stem, '大限', chart.palaces));
  mergeLayer(collectLayerSiHua(transit.yearStem, '流年', chart.palaces));

  const items: SiHuaOverlayItem[] = [];
  const keyPalaces = new Set(['命宫', '财帛宫', '官禄宫', '夫妻宫', '疾厄宫', '田宅宫', '福德宫']);

  for (const p of chart.palaces) {
    const entries = merged.get(p.branch) ?? [];
    const opp = palaceByBranch.get((p.branch + 6) % 12);
    const oppEntries = opp ? merged.get(opp.branch) ?? [] : [];

    const jisHere = entries.filter(e => e.type === '忌');
    const lusHere = entries.filter(e => e.type === '禄');
    const quansHere = entries.filter(e => e.type === '权');
    const kesHere = entries.filter(e => e.type === '科');
    const jisOpp = oppEntries.filter(e => e.type === '忌');
    const hasLucun = p.stars.some(s => s.name === '禄存');
    const hasKongJie = p.stars.some(s => s.name === '地空' || s.name === '地劫');

    const pLabel = `${p.name}[${ganzhi(p)}]`;
    const formatE = (list: SiHuaOverlayEntry[]) =>
      list.map(e => `${e.layer}${e.type}:${e.starName}`).join(' + ');

    if (jisHere.length >= 2) {
      items.push({
        palaceName: p.name,
        palaceBranch: p.branch,
        palaceLabel: pLabel,
        kind: '重灾警报',
        title: `${jisHere.length === 3 ? '三忌聚宫' : '双忌同宫'}`,
        entries,
        detail: `${pLabel}叠入 ${formatE(jisHere)}，正对冲${opp?.name ?? '对宫'}，此线当运事端集中爆破，务必严防失控与硬碰硬。`,
      });
      continue;
    }

    if (lusHere.length > 0 && (jisHere.length > 0 || jisOpp.length > 0 || hasKongJie)) {
      const attackers = [...jisHere, ...jisOpp];
      items.push({
        palaceName: p.name,
        palaceBranch: p.branch,
        palaceLabel: pLabel,
        kind: '吉凶交战',
        title: '禄逢冲破 / 禄忌交战',
        entries: [...lusHere, ...attackers],
        detail: `${pLabel}见 ${formatE(lusHere)}，却遭 ${attackers.length ? formatE(attackers) : '空劫同宫'}${jisOpp.length ? `（自${opp?.name}对冲）` : ''}破局——表面财禄有机会，实则留不住、防先赚后赔或因利生是非。`,
      });
      continue;
    }

    if (jisOpp.length > 0 && (keyPalaces.has(p.name) || p.isShenGong || jisHere.length > 0)) {
      if (jisOpp.length >= 2 || (jisHere.length >= 1 && jisOpp.length >= 1)) {
        items.push({
          palaceName: p.name,
          palaceBranch: p.branch,
          palaceLabel: pLabel,
          kind: '重灾警报',
          title: jisHere.length >= 1 ? '本对双忌对冲' : '双忌遥冲本宫',
          entries: [...jisHere, ...jisOpp],
          detail: `${opp?.name ?? '对宫'}飞来 ${formatE(jisOpp)} 直冲${p.name}，冲击面大，该宫主事防突遭阻滞、合约生变或关系撕裂。`,
        });
        continue;
      }
    }

    if (lusHere.length >= 2 || (lusHere.length >= 1 && hasLucun)) {
      items.push({
        palaceName: p.name,
        palaceBranch: p.branch,
        palaceLabel: pLabel,
        kind: '强力爆发',
        title: lusHere.length >= 2 ? '双禄叠聚' : '叠禄会禄存',
        entries: lusHere,
        detail: `${pLabel}聚入 ${formatE(lusHere)}${hasLucun ? ' + 禄存' : ''}，资源、财源与贵气叠加发力，宜趁势变现落袋。`,
      });
      continue;
    }

    if (lusHere.length >= 1 && (quansHere.length >= 1 || kesHere.length >= 1)) {
      items.push({
        palaceName: p.name,
        palaceBranch: p.branch,
        palaceLabel: pLabel,
        kind: '强力爆发',
        title: quansHere.length >= 1 ? '禄权叠会' : '禄科叠会',
        entries: [...lusHere, ...quansHere, ...kesHere],
        detail: `${pLabel}会合 ${formatE([...lusHere, ...quansHere, ...kesHere])}，主掌握实权或以专业名声生财。`,
      });
    }
  }

  // 检查限/年单忌直冲命财官夫
  const coreAttackNames = new Set(['命宫', '财帛宫', '官禄宫', '夫妻宫']);
  for (const p of chart.palaces) {
    if (!coreAttackNames.has(p.name)) continue;
    if (items.some(i => i.palaceBranch === p.branch && i.kind === '重灾警报')) continue;
    const opp = palaceByBranch.get((p.branch + 6) % 12);
    const oppEntries = opp ? merged.get(opp.branch) ?? [] : [];
    const dynamicOppJi = oppEntries.filter(e => e.type === '忌' && e.layer !== '本命');
    if (dynamicOppJi.length > 0) {
      items.push({
        palaceName: p.name,
        palaceBranch: p.branch,
        palaceLabel: `${p.name}[${ganzhi(p)}]`,
        kind: '重灾警报',
        title: `${dynamicOppJi.map(e => e.layer).join('/')}忌冲${p.name}`,
        entries: dynamicOppJi,
        detail: `${opp?.name}[${opp ? ganzhi(opp) : ''}]见 ${dynamicOppJi.map(e => `${e.layer}忌:${e.starName}`).join(' + ')} 直冲${p.name}，当期该维度忌盲动硬扛。`,
      });
    }
  }

  const priority: Record<SiHuaOverlayItem['kind'], number> = {
    重灾警报: 0,
    吉凶交战: 1,
    强力爆发: 2,
  };
  return items.sort((a, b) => priority[a.kind] - priority[b.kind]);
}

/** 3. 一生 12 步大限全周期攻守评级 */
function rateAllDaXians(
  chart: ZiweiChart,
  palaceByBranch: Map<number, Palace>
): {
  timeline: DaXianRating[];
  best: DaXianRating[];
  riskiest: DaXianRating[];
} {
  const natalJiBranches = new Set<number>();
  for (const p of chart.palaces) {
    if (p.stars.some(s => s.siHua === '忌')) natalJiBranches.add(p.branch);
  }

  const timeline: DaXianRating[] = chart.daXians.map((dx: DaXian, index: number) => {
    const dxPalace = palaceByBranch.get(dx.palaceBranch);
    if (!dxPalace) {
      return {
        index,
        startAge: dx.startAge,
        endAge: dx.endAge,
        palaceName: dx.palaceName,
        palaceBranch: dx.palaceBranch,
        ganzhi: '',
        score: 0,
        verdict: '守成避险' as const,
        reasons: ['宫位缺失'],
        isCurrent: index === chart.currentDaXianIndex,
      };
    }

    let score = 0;
    const reasons: string[] = [];

    const eff = getEffectiveMajors(dxPalace, palaceByBranch);
    const brightCount = eff.stars.filter(isBright).length;
    const dimCount = eff.stars.filter(isDim).length;
    if (brightCount > 0 && dimCount === 0) {
      score += eff.borrowed ? 8 : 14;
      reasons.push(`${eff.borrowed ? '借对宫' : '本宫'}主星庙旺(${eff.stars.map(s => s.name).join('/')})`);
    } else if (dimCount > 0 && brightCount === 0) {
      score -= eff.borrowed ? 8 : 12;
      reasons.push(`${eff.borrowed ? '借对宫' : '本宫'}主星失辉(${eff.stars.map(s => s.name).join('/')})`);
    }

    const sfBranches = [
      dx.palaceBranch,
      (dx.palaceBranch + 4) % 12,
      (dx.palaceBranch + 8) % 12,
      (dx.palaceBranch + 6) % 12,
    ];

    const ownLuckies = dxPalace.stars.filter(s => LUCKY_AUX_STARS.has(s.name));
    if (ownLuckies.length > 0) {
      score += ownLuckies.length * 6;
      reasons.push(`会吉:${ownLuckies.map(s => s.name).join('、')}`);
    }
    for (const b of sfBranches.slice(1)) {
      const sp = palaceByBranch.get(b);
      if (!sp) continue;
      score += sp.stars.filter(s => LUCKY_AUX_STARS.has(s.name)).length * 2;
    }

    const ownShas = dxPalace.stars.filter(s => SHA_STARS.has(s.name));
    for (const sha of ownShas) {
      if (isBright(sha)) {
        score -= 2; // 凶处藏吉
      } else {
        score -= 7; // 吉处藏凶
      }
    }
    if (ownShas.length > 0) {
      const dimShas = ownShas.filter(s => !isBright(s)).map(s => s.name);
      if (dimShas.length > 0) {
        reasons.push(`落陷/无辉煞星:${dimShas.join('、')}`);
      } else {
        reasons.push(`庙旺煞星(${ownShas.map(s => s.name).join('、')})明险可过`);
      }
    }

    // 生年四化落入或冲照大限宫
    const ownLu = dxPalace.stars.find(s => s.siHua === '禄');
    const ownQuan = dxPalace.stars.find(s => s.siHua === '权');
    const ownKe = dxPalace.stars.find(s => s.siHua === '科');
    const ownJi = dxPalace.stars.find(s => s.siHua === '忌');
    if (ownLu) {
      score += 12;
      reasons.push(`坐生年禄(${ownLu.name})`);
    }
    if (ownQuan) {
      score += 9;
      reasons.push(`坐生年权(${ownQuan.name})`);
    }
    if (ownKe) score += 7;
    if (ownJi) {
      score -= 14;
      reasons.push(`坐生年忌(${ownJi.name})`);
    }
    const oppBranch = (dx.palaceBranch + 6) % 12;
    if (natalJiBranches.has(oppBranch)) {
      score -= 10;
      reasons.push('对宫生年忌冲');
    }

    // 大限宫干四化飞星撞本命盘
    const dxSiHua = SI_HUA_TABLE[dxPalace.stem];
    if (dxSiHua) {
      const [luStar, quanStar, keStar, jiStar] = dxSiHua;
      const coreGainNames = new Set(['命宫', '财帛宫', '官禄宫', '田宅宫']);
      const luTarget = chart.palaces.find(p => p.stars.some(s => s.name === luStar));
      const quanTarget = chart.palaces.find(p => p.stars.some(s => s.name === quanStar));
      const keTarget = chart.palaces.find(p => p.stars.some(s => s.name === keStar));
      const jiTarget = chart.palaces.find(p => p.stars.some(s => s.name === jiStar));

      if (luTarget && (coreGainNames.has(luTarget.name) || luTarget.branch === dx.palaceBranch)) {
        score += 10;
        reasons.push(`限禄:${luStar}→${luTarget.name}`);
      }
      if (quanTarget && (coreGainNames.has(quanTarget.name) || quanTarget.branch === dx.palaceBranch)) {
        score += 7;
      }
      if (keTarget && coreGainNames.has(keTarget.name)) {
        score += 4;
      }
      if (jiTarget) {
        const hitsNatalJi = natalJiBranches.has(jiTarget.branch);
        const oppHitsNatalJi = natalJiBranches.has((jiTarget.branch + 6) % 12);
        const coreHitNames = new Set(['命宫', '财帛宫', '官禄宫', '夫妻宫', '疾厄宫', '田宅宫']);
        if (hitsNatalJi || oppHitsNatalJi) {
          score -= 18;
          reasons.push(`限忌:${jiStar}→${jiTarget.name}${hitsNatalJi ? '(叠生年忌)' : '(冲生年忌)'}`);
        } else if (coreHitNames.has(jiTarget.name) || jiTarget.branch === dx.palaceBranch) {
          score -= 11;
          reasons.push(`限忌:${jiStar}→${jiTarget.name}`);
        }
      }
    }

    const verdict: DaXianVerdict =
      score >= 22
        ? '起势大攻'
        : score >= 6
          ? '稳中求进'
          : score >= -10
            ? '守成避险'
            : '高危严防';

    return {
      index,
      startAge: dx.startAge,
      endAge: dx.endAge,
      palaceName: dx.palaceName,
      palaceBranch: dx.palaceBranch,
      ganzhi: ganzhi(dxPalace),
      score,
      verdict,
      reasons: reasons.slice(0, 4),
      isCurrent: index === chart.currentDaXianIndex,
    };
  });

  // 过滤掉 18 岁前未成运及 79 岁起才步入的超高龄大限（避免 100~121 岁占掉黄金/高危推荐名额）
  const realisticAdultPool = timeline.filter(d => d.endAge >= 18 && d.startAge <= 78);
  const fallbackAdultPool = timeline.filter(d => d.endAge >= 18);
  const pool =
    realisticAdultPool.length >= 2
      ? realisticAdultPool
      : fallbackAdultPool.length >= 2
        ? fallbackAdultPool
        : timeline;
  const best = [...pool].sort((a, b) => b.score - a.score).slice(0, 2);
  const riskiest = [...pool].sort((a, b) => a.score - b.score).slice(0, 2);

  return { timeline, best, riskiest };
}

/** 4. 格局成败与破格毒药审计 */
function auditPatterns(
  chart: ZiweiChart,
  palaceByBranch: Map<number, Palace>
): PatternAuditItem[] {
  const basePatterns = detectPatterns(chart);
  const byName = new Map<string, PatternAuditItem>();
  const palaceByName = new Map<string, Palace>(chart.palaces.map(p => [p.name, p]));

  const auditPalaces = (palaceNames: string[], baseLevel: string): {
    status: PatternAuditItem['status'];
    breakNotes: string[];
  } => {
    const breakNotes: string[] = [];
    let hasKongJie = false;
    let hasDimSha = false;
    let hasJi = false;

    for (const pName of palaceNames) {
      const p = palaceByName.get(pName);
      if (!p) continue;
      if (p.stars.some(s => s.name === '地空' || s.name === '地劫')) {
        hasKongJie = true;
        breakNotes.push(`${pName}见空劫折损虚耗`);
      }
      if (p.stars.some(s => s.siHua === '忌')) {
        hasJi = true;
        breakNotes.push(`${pName}带生年忌`);
      }
      const dimShas = p.stars.filter(s => SHA_STARS.has(s.name) && s.name !== '地空' && s.name !== '地劫' && !isBright(s));
      if (dimShas.length > 0) {
        hasDimSha = true;
        breakNotes.push(`${pName}逢失辉煞(${dimShas.map(s => s.name).join('、')})`);
      }
    }

    if (baseLevel === 'caution') {
      return { status: '破格警示', breakNotes };
    }
    if (hasKongJie && hasJi) {
      return { status: '破格警示', breakNotes };
    }
    if (hasKongJie || hasJi || hasDimSha) {
      return { status: '带瑕可用', breakNotes };
    }
    return { status: '真成格', breakNotes };
  };

  for (const pat of basePatterns) {
    const { status, breakNotes } = auditPalaces(pat.palaces, pat.level);
    byName.set(pat.name, {
      name: pat.name,
      status,
      palaces: pat.palaces,
      detail: breakNotes.length > 0 ? `${pat.description} 【破格审计：${breakNotes.join('；')}】` : pat.description,
      source: pat.source,
    });
  }

  // 补充《天机道》核心高低格局与破格检测
  const sanFangBranches = [
    chart.mingGongBranch,
    (chart.mingGongBranch + 4) % 12,
    (chart.mingGongBranch + 8) % 12,
    (chart.mingGongBranch + 6) % 12,
  ];
  const sanFangPalaces = sanFangBranches
    .map(b => palaceByBranch.get(b))
    .filter((p): p is Palace => Boolean(p));

  const findMajor = (name: string) =>
    chart.palaces.find(p => p.stars.some(s => s.type === 'major' && s.name === name));
  const findAny = (name: string) =>
    chart.palaces.find(p => p.stars.some(s => s.name === name));

  // 火贪 / 铃贪
  const tanPalace = findMajor('贪狼');
  const huoPalace = findAny('火星');
  const lingPalace = findAny('铃星');
  if (tanPalace) {
    const fireHit =
      huoPalace &&
      (huoPalace.branch === tanPalace.branch || (huoPalace.branch - tanPalace.branch + 12) % 12 === 6);
    const bellHit =
      lingPalace &&
      (lingPalace.branch === tanPalace.branch || (lingPalace.branch - tanPalace.branch + 12) % 12 === 6);
    if (fireHit || bellHit) {
      const tanStar = tanPalace.stars.find(s => s.name === '贪狼');
      const hasKongJie = [tanPalace, huoPalace, lingPalace].some(p =>
        p?.stars.some(s => s.name === '地空' || s.name === '地劫')
      );
      const tanBright = isBright(tanStar);
      const name = fireHit && bellHit ? '火铃贪格' : fireHit ? '火贪格' : '铃贪格';
      const status: PatternAuditItem['status'] =
        !tanBright || hasKongJie ? '破格警示' : '真成格';
      byName.set(name, {
        name,
        status,
        palaces: [tanPalace.name],
        detail:
          status === '真成格'
            ? `${name}落${tanPalace.name}且贪狼庙旺、无空劫截胡：主突发机遇、武贵或爆发性获利，时机到敢出手能拿大结果。`
            : `${name}虽见于${tanPalace.name}，惜${!tanBright ? '贪狼失辉' : ''}${!tanBright && hasKongJie ? '且' : ''}${hasKongJie ? '逢空劫破局' : ''}——极防暴起暴落、投机先赢后惨赔。`,
        source: '《天机道》[P09] 火贪格 / 火贵格',
      });
    }
  }

  // 半空折翅（廉贞贪狼落巳亥且失辉落入命三方四正/夫妻/身宫）
  const lianPalace = findMajor('廉贞');
  if (lianPalace && tanPalace && lianPalace.branch === tanPalace.branch && (lianPalace.branch === 5 || lianPalace.branch === 11)) {
    const lianStar = lianPalace.stars.find(s => s.name === '廉贞');
    const tanStar = tanPalace.stars.find(s => s.name === '贪狼');
    const dimBoth = isDim(lianStar) || isDim(tanStar);
    const inKeyAxis =
      sanFangBranches.includes(lianPalace.branch) ||
      lianPalace.name === '夫妻宫' ||
      lianPalace.isShenGong;
    if (dimBoth && inKeyAxis) {
      byName.set('半空折翅', {
        name: '半空折翅',
        status: '破格警示',
        palaces: [lianPalace.name],
        detail: `廉贞贪狼同落${BRANCHES[lianPalace.branch]}宫（${lianPalace.name}）失辉，主早顺中挫或因酒色财气、感情与合伙失守在高峰期骤然翻车。`,
        source: '《天机道》[P11] 廉贪落陷「半空折翅」',
      });
    }
  }

  // 日月反背
  const sunPalace = findMajor('太阳');
  const moonPalace = findMajor('太阴');
  if (sunPalace && moonPalace && isDim(sunPalace.stars.find(s => s.name === '太阳')) && isDim(moonPalace.stars.find(s => s.name === '太阴'))) {
    byName.set('日月反背', {
      name: '日月反背',
      status: '破格警示',
      palaces: [sunPalace.name, moonPalace.name],
      detail: `太阳落${BRANCHES[sunPalace.branch]}(${sunPalace.name})、太阴落${BRANCHES[moonPalace.branch]}(${moonPalace.name})双双失辉：主早年六亲少靠、披星戴月、凡事亲力亲为且性情易固执，宜离乡独立打拼。`,
      source: '《天机道》[P11] 日月反背',
    });
  }

  // 双禄交流（禄存 + 生年化禄同会命三方四正）
  const lucunPalace = findAny('禄存');
  const huaLuPalace = chart.palaces.find(p => p.stars.some(s => s.siHua === '禄'));
  if (
    lucunPalace &&
    huaLuPalace &&
    sanFangBranches.includes(lucunPalace.branch) &&
    sanFangBranches.includes(huaLuPalace.branch)
  ) {
    const luAudit = auditPalaces([lucunPalace.name, huaLuPalace.name], 'excellent');
    byName.set('双禄交流', {
      name: '双禄交流',
      status: luAudit.status,
      palaces: Array.from(new Set([lucunPalace.name, huaLuPalace.name])),
      detail:
        luAudit.status === '真成格'
          ? `禄存(${lucunPalace.name})与生年化禄(${huaLuPalace.name})会聚命三方四正，财路双向通畅、底气厚实。`
          : `禄存与化禄虽会三方，但${luAudit.breakNotes.join('；')}，财多过手虚花，须严控现金流与大额垫资。`,
      source: '《紫微斗数全书》双禄交流格',
    });
  }

  // 明珠出海（未宫空宫守命，日月旺照）
  const mingPalace = palaceByBranch.get(chart.mingGongBranch);
  if (
    mingPalace &&
    mingPalace.branch === 7 &&
    mingPalace.stars.every(s => s.type !== 'major') &&
    sanFangPalaces.some(p => p.stars.some(s => s.name === '太阳') && isBright(p.stars.find(s => s.name === '太阳'))) &&
    sanFangPalaces.some(p => p.stars.some(s => s.name === '太阴') && isBright(p.stars.find(s => s.name === '太阴')))
  ) {
    const audit = auditPalaces(['命宫'], 'excellent');
    byName.set('明珠出海', {
      name: '明珠出海',
      status: audit.status,
      palaces: ['命宫'],
      detail: `未宫空宫守命，三方会照日月并明，主少年得志或名声清贵、外力借势极强${audit.breakNotes.length ? `（留意${audit.breakNotes.join('；')}）` : ''}。`,
      source: '《天机道》[P13] 明珠出海格',
    });
  }

  return [...byName.values()];
}

/** 5. 人格反差扫描（命迁外相 vs 福疾身骨子执念） */
function buildPersonaContrast(
  chart: ZiweiChart,
  palaceByBranch: Map<number, Palace>
): PersonaContrast {
  const ming = palaceByBranch.get(chart.mingGongBranch);
  const qian = palaceByBranch.get((chart.mingGongBranch + 6) % 12);
  const fude = chart.palaces.find(p => p.name === '福德宫');
  const jie = chart.palaces.find(p => p.name === '疾厄宫');
  const shen = palaceByBranch.get(chart.shenGongBranch);

  const mingEff = ming ? getEffectiveMajors(ming, palaceByBranch) : { stars: [], borrowed: false };
  const qianMajors = qian?.stars.filter(s => s.type === 'major') ?? [];
  const outerNames = Array.from(new Set([...mingEff.stars, ...qianMajors].map(s => s.name)));

  let outerMask = '外在显露得体、擅长观风向与权衡场面';
  if (outerNames.some(n => ['紫微', '天府', '天相'].includes(n))) {
    outerMask = '外在气场稳重有分寸、爱惜羽毛体面，给人的第一印象靠谱能拿主意';
  } else if (outerNames.some(n => ['七杀', '破军', '贪狼'].includes(n))) {
    outerMask = '外在行动力极强、说话做事干脆不拖泥带水，自带冲劲与野心感';
  } else if (outerNames.some(n => ['天同', '天梁', '太阴', '天机'].includes(n))) {
    outerMask = '外在温和斯文、讲道理且看似好说话，很少当面撕破脸';
  } else if (outerNames.some(n => ['太阳', '巨门'].includes(n))) {
    outerMask = '外在热情直率、口才辨析力强，遇事爱据理力争、藏不住态度';
  }
  if (mingEff.borrowed) {
    outerMask += '（命宫空宫借对宫，极易受身边人际与环境气场带动，遇强则强）';
  }

  const fudeEff = fude ? getEffectiveMajors(fude, palaceByBranch) : { stars: [], borrowed: false };
  const fudeShas = fude?.stars.filter(s => SHA_STARS.has(s.name)) ?? [];
  const fudeJi = fude?.stars.find(s => s.siHua === '忌');
  const jieShas = jie?.stars.filter(s => SHA_STARS.has(s.name)) ?? [];
  const shenJi = shen?.stars.find(s => s.siHua === '忌');
  const shenMajors = shen?.stars.filter(s => s.type === 'major').map(s => s.name) ?? [];

  const innerParts: string[] = [];
  if (fudeJi || fudeShas.length > 0) {
    innerParts.push(
      `福德宫见${[fudeJi ? `${fudeJi.name}化忌` : '', ...fudeShas.map(s => s.name)].filter(Boolean).join('、')}：夜深或独处时极度爱钻牛角尖、翻旧账与精神内耗，心里防线筑得极高`
    );
  }
  if (fudeEff.stars.some(s => ['武曲', '天府', '七杀', '廉贞'].includes(s.name))) {
    innerParts.push('骨子里控制欲与危机感极强，不完全信任任何人的口头承诺，凡事必须攥在自己手里才踏实');
  } else if (fudeEff.stars.some(s => ['天机', '巨门', '太阴'].includes(s.name))) {
    innerParts.push('内心敏感多疑、想得比做得多，对人情冷暖和别人一句无心之言会反刍很久');
  }
  if (jieShas.length > 0 || shenJi) {
    innerParts.push(
      `${jieShas.length ? `疾厄见${jieShas.map(s => s.name).join('、')}` : ''}${shenJi ? ` 身宫见${shenJi.name}化忌` : ''}：平日能忍，但底线被踩穿时爆发力极猛或直接冷暴力彻底抽身`
    );
  }
  if (innerParts.length === 0) {
    innerParts.push(
      `身宫落${shen?.name ?? ''}（${shenMajors.join('、') || '空宫'}）：后天越来越务实执着于${shen?.name === '财帛宫' ? '真金白银' : shen?.name === '官禄宫' ? '事业地位' : shen?.name === '夫妻宫' ? '亲密归属' : '自我秩序'}`
    );
  }

  const innerCore = innerParts.join('；');
  const tearPoint =
    fudeJi || fudeShas.some(s => s.name === '陀罗' || s.name === '地空' || s.name === '地劫')
      ? '外人以为你豁达抗压，其实最致命的撕裂在于「面上越克制礼貌、心底越憋屈较劲」，一旦攒够失望会一声不吭直接翻篇。'
      : outerNames.some(n => ['七杀', '破军', '武曲'].includes(n)) && fudeEff.stars.some(s => ['天同', '太阴', '天机'].includes(s.name))
        ? '外头杀伐果断像铁人，夜里却容易因为情义或孤独感突然心软内耗，常常「硬着头皮扛完事再独自消化」。'
        : '嘴上讲究原则体面，实则后天越往中年越认死理，别人很难真正改变你的底层判断。';

  return { outerMask, innerCore, tearPoint };
}

/** 6. 前事校准线索与确定性硬断语 */
function buildCalibrationAndHardJudgments(
  chart: ZiweiChart,
  palaceByBranch: Map<number, Palace>,
  clampings: ClampingInfo[]
): {
  clues: string[];
  judgments: HardJudgmentItem[];
} {
  const clues: string[] = [];
  const judgments: HardJudgmentItem[] = [];

  const ming = palaceByBranch.get(chart.mingGongBranch);
  const fumu = chart.palaces.find(p => p.name === '父母宫');
  const fuqi = chart.palaces.find(p => p.name === '夫妻宫');
  const caibo = chart.palaces.find(p => p.name === '财帛宫');
  const guanlu = chart.palaces.find(p => p.name === '官禄宫');
  const jie = chart.palaces.find(p => p.name === '疾厄宫');
  const tianzhai = chart.palaces.find(p => p.name === '田宅宫');
  const fude = chart.palaces.find(p => p.name === '福德宫');

  // 体质与疾厄前事验盘
  if (jie) {
    const zf = BRANCH_ZANGFU_MAP[jie.branch];
    const jieShas = jie.stars.filter(s => SHA_STARS.has(s.name));
    const jieJi = jie.stars.find(s => s.siHua === '忌');
    if (zf && (jieShas.length > 0 || jieJi)) {
      clues.push(
        `【体质/旧伤验盘】疾厄宫在${BRANCHES[jie.branch]}见${[jieJi ? `${jieJi.name}化忌` : '', ...jieShas.map(s => s.name)].filter(Boolean).join('、')}：易在「${zf.organs}」与「${zf.trauma}」留下明显老毛病或童年/过往外伤印记。`
      );
    } else if (zf) {
      clues.push(
        `【脏腑底色验盘】疾厄宫在${BRANCHES[jie.branch]}，一生体质重点对应「${zf.organs}」，遇熬夜透支最先从此系统报警。`
      );
    }
  }

  // 父母与早年第一/二大限验盘
  if (fumu) {
    const fumuShas = fumu.stars.filter(s => SHA_STARS.has(s.name));
    const fumuJi = fumu.stars.find(s => s.siHua === '忌');
    const fumuSun = fumu.stars.find(s => s.name === '太阳');
    const fumuMoon = fumu.stars.find(s => s.name === '太阴');
    if (fumuJi || fumuShas.length > 0 || (fumuSun && isDim(fumuSun)) || (fumuMoon && isDim(fumuMoon))) {
      clues.push(
        `【早年家境/父母缘验盘】父母宫[${ganzhi(fumu)}]见${[fumuJi ? `${fumuJi.name}化忌` : '', ...fumuShas.map(s => s.name), fumuSun && isDim(fumuSun) ? '太阳陷' : '', fumuMoon && isDim(fumuMoon) ? '太阴陷' : ''].filter(Boolean).join('、')}：早年与长辈沟通易带压力、聚少离多或少得现成助力，学业/初入社会曾有凭文书、契约或长辈决定吃亏之象。`
      );
    }
  }

  const dx1 = chart.daXians[1];
  if (dx1) {
    const p1 = palaceByBranch.get(dx1.palaceBranch);
    const p1Sha = p1?.stars.filter(s => SHA_STARS.has(s.name)) ?? [];
    const p1Ji = p1?.stars.find(s => s.siHua === '忌');
    if (p1 && (p1Ji || p1Sha.length >= 2)) {
      clues.push(
        `【早年运势验盘】第二大限（${dx1.startAge}~${dx1.endAge}岁·${dx1.palaceName}[${ganzhi(p1)}]）煞忌聚集，少年向青年过渡期学业/家庭/初恋必有一次明显颠簸或转折。`
      );
    }
  }

  // 确定性硬断语直查
  if (ming) {
    const mingEff = getEffectiveMajors(ming, palaceByBranch);
    const mingSha = ming.stars.filter(s => SHA_STARS.has(s.name));
    if (mingEff.stars.some(s => s.name === '紫微') && !mingEff.stars.some(s => s.name === '天府') && !ming.stars.some(s => s.name === '左辅' || s.name === '右弼')) {
      const hasFlank = clampings.some(c => c.palaceBranch === ming.branch && c.flankName === '辅弼夹');
      if (!hasFlank) {
        judgments.push({
          tag: '命宫·紫微无辅弼',
          severity: 'high',
          verdict: '紫微坐命而不见左辅右弼同宫或夹命，属于「孤君格」：主心气高、亲力亲为、手下难得真正顶用的得力副手，最忌一意孤行拍板。',
        });
      }
    }
    if (mingSha.some(s => s.name === '地空' || s.name === '地劫')) {
      judgments.push({
        tag: `命宫·逢${mingSha.filter(s => s.name === '地空' || s.name === '地劫').map(s => s.name).join('')}`,
        severity: 'high',
        verdict: '空劫入命，人生必有「半空踩空」时刻：想法跑得比资源快，越追短线暴富越容易赔光；唯有靠硬技术、宗教哲学或冷门专业立身反而出奇制胜。',
      });
    }
  }

  if (fuqi) {
    const fqEff = getEffectiveMajors(fuqi, palaceByBranch);
    const fqSha = fuqi.stars.filter(s => SHA_STARS.has(s.name));
    const fqJi = fuqi.stars.find(s => s.siHua === '忌') ?? (fqEff.borrowed ? fqEff.fromPalace?.stars.find(s => s.siHua === '忌') : undefined);
    const fqHard = fqEff.stars.some(s => ['七杀', '破军', '武曲', '巨门', '廉贞', '天机'].includes(s.name));
    if (fqJi || fqSha.length > 0 || fqEff.borrowed || fqHard) {
      judgments.push({
        tag: `夫妻宫·${fqEff.borrowed ? '空宫借星' : fqEff.stars.map(s => s.name).join('')}${fqJi ? '+化忌' : ''}`,
        severity: fqJi || fqSha.length >= 2 ? 'high' : 'medium',
        verdict:
          fqJi || fqSha.length > 0
            ? '夫妻宫见煞忌冲扰（或空宫借凶）：绝对宜晚婚或聚少离多，早婚极易因控制欲、脾气或财务账目拉锯收场；择偶宜选年长/异地/独立忙事业者化解。'
            : '夫妻宫星性带刚烈/变动/空宫借星：婚恋主权意识强、难容敷衍将就，忌情绪冷战与财务混用。',
      });
    }
  }

  if (caibo) {
    const cbEff = getEffectiveMajors(caibo, palaceByBranch);
    const cbKongJie = caibo.stars.filter(s => s.name === '地空' || s.name === '地劫');
    const cbJi = caibo.stars.find(s => s.siHua === '忌');
    if (cbKongJie.length > 0 || cbJi) {
      judgments.push({
        tag: `财帛宫·${cbJi ? `${cbJi.name}化忌` : ''}${cbKongJie.map(s => s.name).join('')}`,
        severity: 'high',
        verdict: '财帛见空劫或化忌：过手财大但留存率低，绝不可碰「替人担保借贷、盲目合伙垫资、高杠杆炒作」三件死穴；到手利润必须强制转为硬资产或分账隔离。',
      });
    } else if (cbEff.stars.some(s => ['武曲', '天府', '太阴'].includes(s.name) && isBright(s))) {
      judgments.push({
        tag: `财帛宫·${cbEff.stars.map(s => s.name).join('')}`,
        severity: 'medium',
        verdict: '财星庙旺入财帛：靠实体资产、长期专业壁垒或稳健现金流滚雪球最稳，忌嫌慢去追快钱。',
      });
    }
  }

  if (guanlu) {
    const glEff = getEffectiveMajors(guanlu, palaceByBranch);
    const glQuan = guanlu.stars.find(s => s.siHua === '权');
    const glJi = guanlu.stars.find(s => s.siHua === '忌');
    if (glQuan) {
      judgments.push({
        tag: `官禄宫·${glQuan.name}化权`,
        severity: 'high',
        verdict: '化权坐官禄：天生不甘久居平庸人下，给别人打工极易憋屈或顶撞平庸上司；事业正途是独当一面带团队、做主理人或靠硬核专精掌印权。',
      });
    }
    if (glJi) {
      judgments.push({
        tag: `官禄宫·${glJi.name}化忌`,
        severity: 'high',
        verdict: '化忌入官禄：事业忌多头铺摊子或死磕靠关系升迁的体制路径，必须靠「单一硬技术/冷门深耕」熬过早年是非与返工阻滞。',
      });
    } else if (glEff.stars.some(s => ['天机', '天梁', '太阳', '天相'].includes(s.name))) {
      judgments.push({
        tag: `官禄宫·${glEff.stars.map(s => s.name).join('')}`,
        severity: 'medium',
        verdict: '官禄偏文教企划、大平台专业岗或顾问幕僚象，宜依托大平台规则借势，忌轻率重资产压身单干。',
      });
    }
  }

  if (tianzhai) {
    const tzJi = tianzhai.stars.find(s => s.siHua === '忌');
    const tzKongJie = tianzhai.stars.some(s => s.name === '地空' || s.name === '地劫');
    if (tzJi || tzKongJie) {
      judgments.push({
        tag: `田宅宫·${tzJi ? `${tzJi.name}化忌` : '空劫'}`,
        severity: 'medium',
        verdict: '田宅见忌或空劫：置业极防期房烂尾、产权不清或家人房产债务拖累；买房宜选现房、避开厨厕压本命/夫妻吉位，且不与亲友共有产权。',
      });
    }
  }

  if (fude) {
    const fdJi = fude.stars.find(s => s.siHua === '忌');
    if (fdJi) {
      judgments.push({
        tag: `福德宫·${fdJi.name}化忌`,
        severity: 'high',
        verdict: '福德化忌冲财帛：越闲越想得多、越内耗越易冲动破财或情绪消费；心态破局必须靠「规律体力消耗 + 有事可专注的实操目标」。',
      });
    }
  }

  return { clues: clues.slice(0, 3), judgments: judgments.slice(0, 10) };
}

/**
 * 执行《天机道》全盘确定性深度推理，提前算死夹宫、三层叠化、12大限评级、破格审计、人格反差与硬断语。
 */
export function analyzeChartDeep(chart: ZiweiChart, options?: InferenceOptions): MasterDiagnosis {
  const palaceByBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));

  const clampings = detectClampings(chart, palaceByBranch);
  const sihuaOverlays = analyzeSiHuaOverlays(chart, palaceByBranch, options);
  const { timeline, best, riskiest } = rateAllDaXians(chart, palaceByBranch);
  const patternAudits = auditPatterns(chart, palaceByBranch);
  const personaContrast = buildPersonaContrast(chart, palaceByBranch);
  const { clues, judgments } = buildCalibrationAndHardJudgments(chart, palaceByBranch, clampings);
  const starSystemVerdicts = evaluateStarSystems(chart);
  const atomicRulesMatched = matchAtomicRules(chart, undefined, { limit: 5 });

  return {
    clampings,
    sihuaOverlays,
    daXianTimeline: timeline,
    bestDaXians: best,
    riskiestDaXians: riskiest,
    patternAudits,
    personaContrast,
    calibrationClues: clues,
    hardJudgments: judgments,
    starSystemVerdicts,
    atomicRulesMatched,
  };
}

/** 格式化输出《宗师确定性推理底稿》，供上下文注入与一键复制使用 */
export function formatMasterDiagnosis(diag: MasterDiagnosis): string {
  const lines: string[] = [];

  lines.push('1. 邻宫夹拱：');
  if (diag.clampings.length > 0) {
    for (const c of diag.clampings) {
      const icon = c.polarity === 'sha' ? '凶夹' : '吉夹';
      lines.push(`   - [${icon}·${c.flankName}] ${c.palaceLabel}：${c.detail}`);
    }
  } else {
    lines.push('   - 重点宫位未见显著双星夹拱');
  }

  lines.push('2. 三层四化叠宫冲突（本命 + 当前大限 + 当前流年）：');
  if (diag.sihuaOverlays.length > 0) {
    for (const o of diag.sihuaOverlays) {
      lines.push(`   - [${o.kind}·${o.title}] ${o.detail}`);
    }
  } else {
    lines.push('   - 本/限/年三层四化分散未叠冲');
  }

  lines.push('3. 格局成败与破格审计：');
  if (diag.patternAudits.length > 0) {
    for (const p of diag.patternAudits) {
      lines.push(`   - [${p.status}] ${p.name}（${p.palaces.join('、')}）：${p.detail}`);
    }
  } else {
    lines.push('   - 无成套特殊格局，直取命身三方主星四化断');
  }

  lines.push('4. 十二大限全周期攻守评级：');
  if (diag.bestDaXians.length > 0) {
    lines.push(
      `   - 一生最起势黄金限：${diag.bestDaXians
        .map(d => `${d.startAge}~${d.endAge}岁 ${d.ganzhi}${d.palaceName}(${d.verdict}/${d.score}分:${d.reasons.join('、') || '吉星托底'})`)
        .join('；')}`
    );
  }
  if (diag.riskiestDaXians.length > 0) {
    lines.push(
      `   - 一生最易翻车高危限：${diag.riskiestDaXians
        .map(d => `${d.startAge}~${d.endAge}岁 ${d.ganzhi}${d.palaceName}(${d.verdict}/${d.score}分:${d.reasons.join('、') || '煞忌偏重'})`)
        .join('；')}`
    );
  }
  const cur = diag.daXianTimeline.find(d => d.isCurrent);
  if (cur) {
    if (cur.index > 0) {
      const prev = diag.daXianTimeline[cur.index - 1];
      lines.push(
        `   - 上一步大限（前事验盘）：${prev.startAge}~${prev.endAge}岁 ${prev.ganzhi}${prev.palaceName} → 【${prev.verdict}】(${prev.score}分｜${prev.reasons.join('、') || '平稳'})`
      );
    }
    lines.push(
      `   - 当前正在行运：${cur.startAge}~${cur.endAge}岁 ${cur.ganzhi}${cur.palaceName} → 【${cur.verdict}】(${cur.score}分｜${cur.reasons.join('、') || '平稳'})`
    );
    if (cur.index + 1 < diag.daXianTimeline.length) {
      const next = diag.daXianTimeline[cur.index + 1];
      lines.push(
        `   - 紧接下一大限（严禁跳过）：${next.startAge}~${next.endAge}岁 ${next.ganzhi}${next.palaceName} → 【${next.verdict}】(${next.score}分｜${next.reasons.join('、') || '平稳'})`
      );
    }
  } else if (diag.daXianTimeline.length > 0) {
    const first = diag.daXianTimeline[0];
    lines.push(
      `   - 将入首步大限：${first.startAge}~${first.endAge}岁 ${first.ganzhi}${first.palaceName} → 【${first.verdict}】(${first.score}分｜${first.reasons.join('、') || '平稳'})`
    );
  }

  lines.push('5. 人设反差（命迁外显 vs 福疾身骨子）：');
  lines.push(`   - 外在面具：${diag.personaContrast.outerMask}`);
  lines.push(`   - 内里执念：${diag.personaContrast.innerCore}`);
  lines.push(`   - 致命撕裂点：${diag.personaContrast.tearPoint}`);

  lines.push('6. 前事与体质验盘线索（用于开头顺口点破校准）：');
  for (const clue of diag.calibrationClues) {
    lines.push(`   - ${clue}`);
  }

  lines.push('7. 核心硬断语直查（必吃关键信号）：');
  if (diag.hardJudgments.length > 0) {
    for (const j of diag.hardJudgments) {
      lines.push(`   - [${j.tag}] ${j.verdict}`);
    }
  } else {
    lines.push('   - 三方主星平稳，重看大限流年四化引动');
  }

  lines.push('8. 【天机道星系断语】（十四主星/双星/煞星/男女庙陷专条）：');
  if (diag.starSystemVerdicts && diag.starSystemVerdicts.length > 0) {
    for (const m of diag.starSystemVerdicts.slice(0, 10)) {
      const polLabel = m.polarity === 'warning' ? '警示' : m.polarity === 'auspicious' ? '吉格' : '中性';
      lines.push(
        `   - [${polLabel}·${m.name}] ${m.palaceName}[${m.ganzhi}]${m.borrowed ? '(借对宫)' : ''}：${m.verdict}（${m.source}）`
      );
    }
  } else {
    lines.push('   - 三方未触及特例专条，直取命身三方主星庙陷与四化叠宫断');
  }

  lines.push('9. 【原典原子规则直查】（离线高速倒排命中）：');
  if (diag.atomicRulesMatched && diag.atomicRulesMatched.length > 0) {
    for (const r of diag.atomicRulesMatched.slice(0, 5)) {
      lines.push(`   - [${r.source}] ${r.title}：${r.verdict}`);
    }
  } else {
    lines.push('   - 未命中额外原子规则条目');
  }

  return lines.join('\n');
}

interface ParsedMonthCue {
  solarDate: string;
  label: string;
}

function parseCnDayOffset(text: string): number {
  const m = text.match(/(前|后)\s*(\d+|十|五|七|八|九|三|二|两|一)\s*天/);
  if (!m) return 0;
  const cnMap: Record<string, number> = {
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    五: 5,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
  };
  const num = /^\d+$/.test(m[2]) ? Number(m[2]) : cnMap[m[2]] ?? 0;
  return m[1] === '前' ? -num : num;
}

function normalizeCnMonth(raw: string): number | null {
  const num = Number(raw);
  if (Number.isInteger(num) && num >= 1 && num <= 12) return num;
  const map: Record<string, number> = {
    正: 1,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
    十一: 11,
    冬: 11,
    十二: 12,
    腊: 12,
  };
  return map[raw] ?? null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addUtcDays(
  year: number,
  month: number,
  day: number,
  offsetDays: number
): { year: number; month: number; day: number } {
  const dt = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

/**
 * 解析用户提问中出现的多流年/具体月份事件节点，并叠加前后四年滚动窗口，
 * 确定性回溯每年大限、流年命/夫/官/财/田、四化飞星及关键月份流月宫位。
 */
export function buildMultiYearTransitTimeline(
  chart: ZiweiChart,
  options?: { anchorYear?: number; queryTexts?: string[] }
): string {
  const anchorYear = options?.anchorYear || new Date().getFullYear();
  const minYear = Math.max(chart.birthInfo.year, 1940);
  const maxYear = anchorYear + 12;
  const joined = (options?.queryTexts ?? []).join('\n');

  const yearSet = new Set<number>([
    anchorYear - 1,
    anchorYear,
    anchorYear + 1,
    anchorYear + 2,
  ]);
  const monthCues = new Map<number, ParsedMonthCue[]>();

  const addCue = (yr: number, cue: ParsedMonthCue) => {
    const list = monthCues.get(yr) ?? [];
    if (!list.some(item => item.solarDate === cue.solarDate && item.label === cue.label)) {
      list.push(cue);
      monthCues.set(yr, list);
    }
  };

  if (joined) {
    // 相对年份词
    if (/前年/.test(joined)) yearSet.add(anchorYear - 2);
    if (/去年/.test(joined)) yearSet.add(anchorYear - 1);
    if (/今年/.test(joined)) yearSet.add(anchorYear);
    if (/明年/.test(joined)) yearSet.add(anchorYear + 1);
    if (/后年/.test(joined)) yearSet.add(anchorYear + 2);

    // 显式年份 + 紧随的月/节日线索
    const yearRegex = /(?:^|[^\d])((?:19[4-9]\d|20[0-4]\d|2050)|(\d{2}))(?:\s*年)/g;
    let match: RegExpExecArray | null;
    while ((match = yearRegex.exec(joined)) !== null) {
      let yr = Number(match[1]);
      if (match[2]) {
        yr = yr <= 49 ? 2000 + yr : 1900 + yr;
      }
      if (yr < minYear || yr > maxYear) continue;
      yearSet.add(yr);

      const tail = joined.slice(match.index, Math.min(joined.length, match.index + 32));
      const offsetDays = parseCnDayOffset(tail);

      let anchorSolar: { year: number; month: number; day: number } | null = null;
      let cueLabel = '';
      if (/劳动节|五一/.test(tail)) {
        anchorSolar = addUtcDays(yr, 5, 1, offsetDays);
        cueLabel = offsetDays === 0 ? '劳动节' : `劳动节${offsetDays > 0 ? `+${offsetDays}` : offsetDays}天`;
      } else if (/国庆|十一/.test(tail)) {
        anchorSolar = addUtcDays(yr, 10, 1, offsetDays);
        cueLabel = offsetDays === 0 ? '国庆' : `国庆${offsetDays > 0 ? `+${offsetDays}` : offsetDays}天`;
      } else if (/元旦/.test(tail)) {
        anchorSolar = addUtcDays(yr, 1, 1, offsetDays);
        cueLabel = '元旦';
      } else if (/春节|过年/.test(tail)) {
        anchorSolar = { year: yr, month: 2, day: 10 };
        cueLabel = '春节前后';
      } else {
        const mMatch = tail.match(/(?:年\s*)(\d{1,2}|[正一二三四五六七八九十冬腊]{1,2})\s*月/);
        if (mMatch) {
          const mm = normalizeCnMonth(mMatch[1]);
          if (mm) {
            anchorSolar = addUtcDays(yr, mm, 15, offsetDays);
            cueLabel = `${mm}月`;
          }
        }
      }

      if (anchorSolar) {
        addCue(anchorSolar.year, {
          solarDate: `${anchorSolar.year}-${pad2(anchorSolar.month)}-${pad2(anchorSolar.day)}`,
          label: cueLabel,
        });
        // 若同句或紧后提及「半年」，同步补 +183 天节点（例如恋爱半年同居）
        const wideTail = joined.slice(match.index, Math.min(joined.length, match.index + 64));
        if (/半年|六个月|6个月/.test(wideTail)) {
          const halfLater = addUtcDays(anchorSolar.year, anchorSolar.month, anchorSolar.day, 183);
          addCue(halfLater.year, {
            solarDate: `${halfLater.year}-${pad2(halfLater.month)}-${pad2(halfLater.day)}`,
            label: `${cueLabel}约半年后`,
          });
        }
      }
    }
  }

  const years = Array.from(yearSet)
    .filter(y => y >= minYear && y <= maxYear)
    .sort((a, b) => a - b)
    .slice(0, 8);

  const palaceByBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));
  const starToPalace = new Map<string, Palace>();
  for (const p of chart.palaces) {
    for (const s of p.stars) {
      if (!starToPalace.has(s.name)) starToPalace.set(s.name, p);
    }
  }
  const natalJiBranchSet = new Set<number>(
    chart.palaces.filter(p => p.stars.some(s => s.siHua === '忌')).map(p => p.branch)
  );

  const formatFourHuaTargets = (stem: number, focusSet: Set<string>): string => {
    const table = SI_HUA_TABLE[stem];
    if (!table) return '';
    const labels = ['禄', '权', '科', '忌'];
    return table
      .map((star, idx) => {
        const target = starToPalace.get(star);
        return target && (focusSet.has(target.name) || idx === 3 || idx === 0)
          ? `${labels[idx]}:${star}→${target.name}`
          : null;
      })
      .filter(Boolean)
      .join(' / ');
  };

  const focusPalaceNames = new Set(['命宫', '夫妻宫', '官禄宫', '财帛宫', '田宅宫', '福德宫']);
  const out: string[] = [
    '【多流年时间轴与历史事件确定性回溯】',
    '说明：以下为程序按公历年份与安斗君诀精确推算的多流年/流月骨架，谈及过往经历与未来年份必须严格据此对齐：',
  ];

  for (const yr of years) {
    const nominalAge = yr - chart.birthInfo.year + 1;
    const dx = chart.daXians.find(d => nominalAge >= d.startAge && nominalAge <= d.endAge);
    const dxPalace = dx ? palaceByBranch.get(dx.palaceBranch) : undefined;
    const yStem = ((yr - 4) % 10 + 10) % 10;
    const yBranch = ((yr - 4) % 12 + 12) % 12;

    const lnMing = palaceByBranch.get(yBranch);
    const lnFuQi = palaceByBranch.get((yBranch + 10) % 12);
    const lnGuan = palaceByBranch.get((yBranch + 4) % 12);
    const lnTian = palaceByBranch.get((yBranch + 3) % 12);
    if (!lnMing || !lnFuQi || !lnGuan || !lnTian) continue;

    const alerts: string[] = [];
    // 红鸾/天喜会照流年夫妻
    const fqSanFang = [
      lnFuQi.branch,
      (lnFuQi.branch + 6) % 12,
      (lnFuQi.branch + 4) % 12,
      (lnFuQi.branch + 8) % 12,
    ];
    const hasLuanXi = fqSanFang.some(b =>
      palaceByBranch.get(b)?.stars.some(s => s.name === '红鸾' || s.name === '天喜')
    );
    if (hasLuanXi) alerts.push('鸾喜会流年夫妻(动情/婚居象)');

    // 统计当年叠忌
    const jiByBranch = new Map<number, string[]>();
    const pushJi = (b: number, tag: string) => {
      const list = jiByBranch.get(b) ?? [];
      list.push(tag);
      jiByBranch.set(b, list);
    };
    for (const b of natalJiBranchSet) pushJi(b, '本忌');
    const dxJiStar = dxPalace ? SI_HUA_TABLE[dxPalace.stem]?.[3] : undefined;
    if (dxJiStar && starToPalace.has(dxJiStar)) pushJi(starToPalace.get(dxJiStar)!.branch, `限忌(${dxJiStar})`);
    const yrJiStar = SI_HUA_TABLE[yStem]?.[3];
    if (yrJiStar && starToPalace.has(yrJiStar)) pushJi(starToPalace.get(yrJiStar)!.branch, `年忌(${yrJiStar})`);

    for (const [b, tags] of jiByBranch.entries()) {
      const p = palaceByBranch.get(b);
      if (!p) continue;
      if (tags.length >= 2) {
        alerts.push(`叠忌(${tags.join('+')})→${p.name}(冲${palaceByBranch.get((b + 6) % 12)?.name})`);
      } else if (tags.length === 1 && !tags[0].startsWith('本忌')) {
        if (b === lnFuQi.branch || b === (lnFuQi.branch + 6) % 12 || p.name === '夫妻宫' || p.isShenGong) {
          alerts.push(`${tags[0]}触及夫妻/身宫线(${p.name})`);
        }
      }
    }

    const dxText = dx && dxPalace ? `${dx.startAge}~${dx.endAge} ${ganzhi(dxPalace)}${dxPalace.name}` : '未入限';
    const yrTag = yr === anchorYear ? ' · 当前主审年' : '';
    out.push(
      `- **${yr} ${STEMS[yStem]}${BRANCHES[yBranch]}（虚岁${nominalAge}${yrTag}｜大限:${dxText}）**：` +
        `流年命→${lnMing.name}、流年夫→${lnFuQi.name}、流年官→${lnGuan.name}、流年田→${lnTian.name}`
    );
    out.push(
      `  四化：流年(${STEMS[yStem]}干) ${formatFourHuaTargets(yStem, focusPalaceNames)}` +
        (dxPalace ? ` ｜ 大限(${STEMS[dxPalace.stem]}干) ${formatFourHuaTargets(dxPalace.stem, focusPalaceNames)}` : '') +
        (alerts.length > 0 ? ` ｜ **关键信号：${alerts.join('；')}**` : '')
    );

    const cues = monthCues.get(yr) ?? [];
    for (const cue of cues.slice(0, 2)) {
      const tr = computeTransitInfo(chart, { view: 'liuri', solarDate: cue.solarDate });
      const lmMing = palaceByBranch.get(tr.liuYueBranch);
      const lmFuQi = palaceByBranch.get((tr.liuYueBranch + 10) % 12);
      if (lmMing && lmFuQi) {
        out.push(
          `  ↳ 锚点「${cue.label}」(${cue.solarDate} / ${tr.lunarDateLabel})：${formatLunarMonth(tr.lunarMonth, tr.isLeapMonth)}流月命→${lmMing.name}[${ganzhi(lmMing)}]、流月夫→${lmFuQi.name}[${ganzhi(lmFuQi)}]`
        );
      }
    }
  }

  return out.join('\n');
}
