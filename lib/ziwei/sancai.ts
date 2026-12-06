import dimaiJson from './dimai-index.json';
import { PROVINCES } from './cities';
import { BRANCHES, SI_HUA_TABLE, STEMS } from './constants';
import type { Palace, ZiweiChart } from './types';

export type TrigramKey = '乾' | '坤' | '震' | '巽' | '坎' | '离' | '艮' | '兑';
export type Direction8 = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export type Direction9 = Direction8 | 'CENTER';

export type MaritalStatus = 'single' | 'dating' | 'married' | 'divorced' | 'widowed';
export type LivingArrangement = 'alone' | 'with_parents' | 'with_partner' | 'shared';
export type HairWhorlType = 'center_left' | 'right' | 'double';
export type BodyTypeElement = 'wood' | 'fire' | 'earth' | 'metal' | 'water';
export type ComplexionType = 'bright' | 'normal' | 'dull';

export interface HumanProfile {
  occupation?: string;
  maritalStatus?: MaritalStatus | '';
  livingArrangement?: LivingArrangement | '';
  familyRole?: TrigramKey | '';
  currentConcern?: string;
  pastMilestones?: string;
  hairWhorl?: HairWhorlType | '';
  bodyType?: BodyTypeElement | '';
  complexion?: ComplexionType | '';
}

export interface GeoProfile {
  currentProvince?: string;
  currentCity?: string;
  bedroomDir?: Direction9 | '';
  kitchenDir?: Direction9 | '';
  toiletDir?: Direction9 | '';
  doorDir?: Direction9 | '';
  deskFacing?: Direction8 | '';
  bedHeadDir?: Direction8 | '';
}

export interface SancaiInput {
  human?: HumanProfile;
  geo?: GeoProfile;
}

export interface DimaiHexagramEntry {
  number: number;
  name: string;
  symbol: string;
  upperTrigram: TrigramKey;
  lowerTrigram: TrigramKey;
  roleLabel: string;
  directionLabel: string;
  isAligned: boolean;
  summary: string;
  content: string;
  topics: string[];
}

export interface DimaiPrincipleEntry {
  id: string;
  title: string;
  content: string;
  topics: string[];
}

interface DimaiIndexData {
  generatedAt: string;
  source: string;
  principles: DimaiPrincipleEntry[];
  hexagrams: DimaiHexagramEntry[];
}

const DIMAI_DATA = dimaiJson as DimaiIndexData;

export const DIRECTION_LABELS: Record<Direction9, string> = {
  N: '正北',
  NE: '东北',
  E: '正东',
  SE: '东南',
  S: '正南',
  SW: '西南',
  W: '正西',
  NW: '西北',
  CENTER: '中宫',
};

export const DIR8_TO_TRIGRAM: Record<Direction8, TrigramKey> = {
  NW: '乾',
  SW: '坤',
  E: '震',
  SE: '巽',
  N: '坎',
  S: '离',
  NE: '艮',
  W: '兑',
};

export const TRIGRAM_TO_DIR8: Record<TrigramKey, Direction8> = {
  乾: 'NW',
  坤: 'SW',
  震: 'E',
  巽: 'SE',
  坎: 'N',
  离: 'S',
  艮: 'NE',
  兑: 'W',
};

export const TRIGRAM_ROLE_OPTIONS: Array<{ key: TrigramKey; label: string; hint: string }> = [
  { key: '乾', label: '乾 · 父亲 / 已婚夫', hint: '本位：西北' },
  { key: '坤', label: '坤 · 母亲 / 已婚妻', hint: '本位：西南' },
  { key: '震', label: '震 · 未婚长子', hint: '本位：正东' },
  { key: '巽', label: '巽 · 未婚长女', hint: '本位：东南' },
  { key: '坎', label: '坎 · 未婚次子', hint: '本位：正北' },
  { key: '离', label: '离 · 未婚次女', hint: '本位：正南' },
  { key: '艮', label: '艮 · 未婚三子/少男', hint: '本位：东北' },
  { key: '兑', label: '兑 · 未婚三女/少女', hint: '本位：正西' },
];

/** 《天纪》[P11] 十二地支方位映射：子正北、丑寅东北、卯正东、辰巳东南、午正南、未申西南、酉正西、戌亥西北 */
export const BRANCH_TO_DIR8: Record<number, Direction8> = {
  0: 'N',
  1: 'NE',
  2: 'NE',
  3: 'E',
  4: 'SE',
  5: 'SE',
  6: 'S',
  7: 'SW',
  8: 'SW',
  9: 'W',
  10: 'NW',
  11: 'NW',
};

export const DIR8_TO_BRANCHES: Record<Direction8, number[]> = {
  N: [0],
  NE: [1, 2],
  E: [3],
  SE: [4, 5],
  S: [6],
  SW: [7, 8],
  W: [9],
  NW: [10, 11],
};

// 中国 34 省级行政区省会/核心代表点经纬度（lat, lon），供大地理方位角与离乡距离推算
const PROVINCE_COORDS: Record<string, { lat: number; lon: number }> = {
  '北京市': { lat: 39.9, lon: 116.4 },
  '天津市': { lat: 39.1, lon: 117.2 },
  '上海市': { lat: 31.2, lon: 121.5 },
  '重庆市': { lat: 29.6, lon: 106.6 },
  '河北省': { lat: 38.0, lon: 114.5 },
  '山西省': { lat: 37.9, lon: 112.6 },
  '内蒙古自治区': { lat: 40.8, lon: 111.7 },
  '辽宁省': { lat: 41.8, lon: 123.4 },
  '吉林省': { lat: 43.9, lon: 125.3 },
  '黑龙江省': { lat: 45.8, lon: 126.6 },
  '江苏省': { lat: 32.1, lon: 118.8 },
  '浙江省': { lat: 30.3, lon: 120.2 },
  '安徽省': { lat: 31.8, lon: 117.3 },
  '福建省': { lat: 26.1, lon: 119.3 },
  '江西省': { lat: 28.7, lon: 115.9 },
  '山东省': { lat: 36.7, lon: 117.0 },
  '河南省': { lat: 34.8, lon: 113.6 },
  '湖北省': { lat: 30.6, lon: 114.3 },
  '湖南省': { lat: 28.2, lon: 113.0 },
  '广东省': { lat: 23.1, lon: 113.3 },
  '广西壮族自治区': { lat: 22.8, lon: 108.3 },
  '海南省': { lat: 20.0, lon: 110.3 },
  '四川省': { lat: 30.7, lon: 104.1 },
  '贵州省': { lat: 26.6, lon: 106.7 },
  '云南省': { lat: 25.0, lon: 102.7 },
  '西藏自治区': { lat: 29.7, lon: 91.1 },
  '陕西省': { lat: 34.3, lon: 108.9 },
  '甘肃省': { lat: 36.1, lon: 103.8 },
  '青海省': { lat: 36.6, lon: 101.8 },
  '宁夏回族自治区': { lat: 38.5, lon: 106.3 },
  '新疆维吾尔自治区': { lat: 43.8, lon: 87.6 },
  '香港特别行政区': { lat: 22.3, lon: 114.2 },
  '澳门特别行政区': { lat: 22.2, lon: 113.5 },
  '台湾省': { lat: 25.0, lon: 121.5 },
};

// 常见重点城市精确纬度与经度补全（cities.ts 已有经度，此处补纬度并兜底直辖/副省级/热门迁移地）
const CITY_LAT_LON: Record<string, { lat: number; lon: number }> = {
  '北京': { lat: 39.9, lon: 116.4 },
  '上海': { lat: 31.2, lon: 121.5 },
  '天津': { lat: 39.1, lon: 117.2 },
  '重庆': { lat: 29.6, lon: 106.6 },
  '广州': { lat: 23.1, lon: 113.3 },
  '深圳': { lat: 22.5, lon: 114.1 },
  '珠海': { lat: 22.3, lon: 113.6 },
  '东莞': { lat: 23.0, lon: 113.8 },
  '佛山': { lat: 23.0, lon: 113.1 },
  '杭州': { lat: 30.3, lon: 120.2 },
  '宁波': { lat: 29.9, lon: 121.5 },
  '温州': { lat: 28.0, lon: 120.7 },
  '南京': { lat: 32.1, lon: 118.8 },
  '苏州': { lat: 31.3, lon: 120.6 },
  '无锡': { lat: 31.5, lon: 120.3 },
  '徐州': { lat: 34.3, lon: 117.2 },
  '合肥': { lat: 31.8, lon: 117.3 },
  '福州': { lat: 26.1, lon: 119.3 },
  '厦门': { lat: 24.5, lon: 118.1 },
  '泉州': { lat: 24.9, lon: 118.6 },
  '武汉': { lat: 30.6, lon: 114.3 },
  '长沙': { lat: 28.2, lon: 113.0 },
  '成都': { lat: 30.7, lon: 104.1 },
  '西安': { lat: 34.3, lon: 108.9 },
  '郑州': { lat: 34.8, lon: 113.6 },
  '济南': { lat: 36.7, lon: 117.0 },
  '青岛': { lat: 36.1, lon: 120.4 },
  '烟台': { lat: 37.5, lon: 121.4 },
  '沈阳': { lat: 41.8, lon: 123.4 },
  '大连': { lat: 38.9, lon: 121.6 },
  '长春': { lat: 43.9, lon: 125.3 },
  '哈尔滨': { lat: 45.8, lon: 126.6 },
  '昆明': { lat: 25.0, lon: 102.7 },
  '贵阳': { lat: 26.6, lon: 106.7 },
  '南宁': { lat: 22.8, lon: 108.3 },
  '海口': { lat: 20.0, lon: 110.3 },
  '三亚': { lat: 18.3, lon: 109.5 },
  '拉萨': { lat: 29.7, lon: 91.1 },
  '乌鲁木齐': { lat: 43.8, lon: 87.6 },
  '喀什': { lat: 39.5, lon: 75.9 },
  '香港': { lat: 22.3, lon: 114.2 },
  '澳门': { lat: 22.2, lon: 113.5 },
  '台北': { lat: 25.0, lon: 121.5 },
  '高雄': { lat: 22.6, lon: 120.3 },
};

export interface YangzhaiHexagramResult {
  isCenter: boolean;
  centeredWarning?: string;
  number?: number;
  name?: string;
  symbol?: string;
  upperTrigram?: TrigramKey;
  lowerTrigram?: TrigramKey;
  roleLabel?: string;
  directionLabel?: string;
  isAligned?: boolean;
  summary?: string;
  advice: string;
  topics?: string[];
}

export interface KitchenToiletAlert {
  area: 'kitchen' | 'toilet' | 'bedroom';
  direction: Direction9;
  level: 'high' | 'warn';
  title: string;
  detail: string;
}

export interface ChartDirectionItem {
  direction: Direction8;
  directionLabel: string;
  branch: number;
  branchLabel: string;
  palaceName: string;
  reason: string;
  hasJiInSamePalace?: boolean;
}

export interface ChartDirectionsResult {
  keDirection: ChartDirectionItem | null;
  luDirections: ChartDirectionItem[];
  filteredLuDueToJi: ChartDirectionItem[];
  yannianDirections: ChartDirectionItem[];
  jiDirections: ChartDirectionItem[];
  geoCrossChecks: string[];
}

export interface CityMigrationResult {
  birthLocation: string;
  currentLocation: string;
  distanceKm: number;
  bearingDeg: number;
  bearingDir: Direction8;
  bearingLabel: string;
  isAwayFromHometown: boolean;
  mappedPalaces: string[];
  chartEffect: 'beneficial' | 'pressure' | 'neutral';
  effectSummary: string;
}

export interface HairWhorlCheckResult {
  matched: boolean;
  hourBranchLabel: string;
  expectedGroup: string;
  actualLabel: string;
  message: string;
}

export interface SancaiAnalysis {
  hasHumanInput: boolean;
  hasGeoInput: boolean;
  yangzhaiHexagram: YangzhaiHexagramResult | null;
  kitchenToiletAlerts: KitchenToiletAlert[];
  chartDirections: ChartDirectionsResult;
  cityMigration: CityMigrationResult | null;
  hairWhorlCheck: HairWhorlCheckResult | null;
}

function buildYangzhaiAdvice(hex: DimaiHexagramEntry): string {
  if (hex.isAligned) {
    return `名位与方位合一（${hex.name}正局），气场端正稳固，宜安守本位。`;
  }
  const ownDirLabel = DIRECTION_LABELS[TRIGRAM_TO_DIR8[hex.upperTrigram]];
  const isUnmarriedFemale = hex.upperTrigram === '巽' || hex.upperTrigram === '离' || hex.upperTrigram === '兑';
  const isUnmarriedMale = hex.upperTrigram === '震' || hex.upperTrigram === '坎' || hex.upperTrigram === '艮';

  if (isUnmarriedFemale && (hex.lowerTrigram === '乾' || hex.lowerTrigram === '坤')) {
    return `未婚女性居${hex.directionLabel}（${hex.lowerTrigram}）正位易令心性过刚或偏向孤守、拖延正缘婚配；若欲舒缓沟通或助动良缘，宜调回本人名位（${ownDirLabel}）或东南巽位卧室。`;
  }
  if (isUnmarriedMale && (hex.lowerTrigram === '乾' || hex.lowerTrigram === '坤')) {
    return `未婚男性提前占据${hex.directionLabel}（${hex.lowerTrigram}）父母主位，易过早背压或婚恋节律偏离；若需顺畅本位发展，宜参考${ownDirLabel}定位。`;
  }
  if (hex.name === '天地否') {
    return `名位正而所居成「天地否」闭塞之象，易致男女/内外气场不通；宜调回乾位（西北）或改用旺位化解。`;
  }
  if (hex.name === '地天泰') {
    return `虽非坤正位而得「地天泰」通达之象，但妻子长期压占乾位仍须防丈夫气弱、事必躬亲；若欲夫妻各安其分，宜兼顾坤位（西南）。`;
  }
  return `当前名位（${hex.upperTrigram}·${hex.roleLabel}）居${hex.directionLabel}（${hex.lowerTrigram}）成「${hex.name}」局，心念与行运会随该卦象偏移；若卦意与当下诉求不合，可调整回本位（${ownDirLabel}）或命盘延年吉方。`;
}

/**
 * 依据《地脉道》上卦（家庭名位）× 下卦（卧室八方）定出唯一 64 卦。
 */
export function resolveYangzhaiHexagram(
  familyRole?: TrigramKey | '',
  bedroomDir?: Direction9 | '',
): YangzhaiHexagramResult | null {
  if (!bedroomDir) return null;
  if (bedroomDir === 'CENTER') {
    return {
      isCenter: true,
      centeredWarning: '中宫不属八方定位，建议按卧室实际偏落八方选定',
      advice: '中宫不属八方定位，建议按卧室实际偏落八方（正东/东南/正南/西南/正西/西北/正北/东北）选定后再推演地脉卦象。',
    };
  }
  if (!familyRole) return null;

  const lowerTrigram = DIR8_TO_TRIGRAM[bedroomDir];
  const hex = DIMAI_DATA.hexagrams.find(
    h => h.upperTrigram === familyRole && h.lowerTrigram === lowerTrigram,
  );
  if (!hex) return null;

  return {
    isCenter: false,
    number: hex.number,
    name: hex.name,
    symbol: hex.symbol,
    upperTrigram: hex.upperTrigram,
    lowerTrigram: hex.lowerTrigram,
    roleLabel: hex.roleLabel,
    directionLabel: hex.directionLabel,
    isAligned: hex.isAligned,
    summary: hex.summary,
    advice: buildYangzhaiAdvice(hex),
    topics: hex.topics,
  };
}

/**
 * 检查厨房、卫生间与卧室的阳宅九宫禁忌（《天纪·地脉道》及听课笔记口径）。
 */
export function analyzeKitchenToilet(
  kitchenDir?: Direction9 | '',
  toiletDir?: Direction9 | '',
  bedroomDir?: Direction9 | '',
): KitchenToiletAlert[] {
  const alerts: KitchenToiletAlert[] = [];

  if (kitchenDir === 'NW') {
    alerts.push({
      area: 'kitchen',
      direction: 'NW',
      level: 'high',
      title: '厨房压西北乾位（火烧天门）',
      detail: '西北乾位主父亲与男主人、亦主肺与心血管；厨房燥火压乾位，易伤家中男主人事业决策与心肺血压健康，且易起口角是非。',
    });
  } else if (kitchenDir === 'SW') {
    alerts.push({
      area: 'kitchen',
      direction: 'SW',
      level: 'high',
      title: '厨房压西南坤位（火灼母位）',
      detail: '西南坤位主母亲与女主人、亦主脾胃腹腔；厨房压坤位，女主人易急躁操劳、内耗生郁，并多见脾胃与妇科困扰。',
    });
  } else if (kitchenDir === 'CENTER') {
    alerts.push({
      area: 'kitchen',
      direction: 'CENTER',
      level: 'warn',
      title: '厨房居中宫（火扰宅心）',
      detail: '中宫为全宅枢纽，油烟火气直冲宅心，易令家人脾气急躁、消化不适，务必加强抽排油烟与通风。',
    });
  }

  if (toiletDir === 'NW') {
    alerts.push({
      area: 'toilet',
      direction: 'NW',
      level: 'high',
      title: '卫生间压西北乾位（浊水损乾）',
      detail: '西北乾位被污浊水气占据，易削弱父亲/男主人权威贵人运与头部呼吸健康，也易在家里形成“男方少主见或长辈压抑”之局。',
    });
  } else if (toiletDir === 'SW') {
    alerts.push({
      area: 'toilet',
      direction: 'SW',
      level: 'high',
      title: '卫生间压西南坤位（湿浊伤坤）',
      detail: '西南坤位逢卫生间，女主人或母亲易常年受妇科、泌尿湿邪或情绪憋闷困扰，家庭聚气偏弱。',
    });
  } else if (toiletDir === 'CENTER') {
    alerts.push({
      area: 'toilet',
      direction: 'CENTER',
      level: 'high',
      title: '卫生间落中宫（浊气散宅）',
      detail: '宅心设厕属明显格局瑕疵，浊湿易向四周散逸，主家人心神不宁、肠胃泌尿偏弱，务必保持强力换气、干湿分离与常闭厕门。',
    });
  }

  if (bedroomDir && bedroomDir !== 'CENTER') {
    if (bedroomDir === kitchenDir) {
      alerts.push({
        area: 'bedroom',
        direction: bedroomDir,
        level: 'warn',
        title: `卧室与厨房同落${DIRECTION_LABELS[bedroomDir]}`,
        detail: '火气燥扰睡眠区，易多梦浅眠、情绪起急，床头务必避开灶台同墙面。',
      });
    }
    if (bedroomDir === toiletDir) {
      alerts.push({
        area: 'bedroom',
        direction: bedroomDir,
        level: 'warn',
        title: `卧室与卫生间同落${DIRECTION_LABELS[bedroomDir]}`,
        detail: '湿气重且易生浊味扰神，睡床绝不可紧贴排污管道或湿墙，平时保持卫生间门常关干燥。',
      });
    }
  }

  return alerts;
}

function getPalaceDirectionItem(palace: Palace, reason: string, hasJiInSamePalace: boolean): ChartDirectionItem {
  const dir = BRANCH_TO_DIR8[palace.branch];
  return {
    direction: dir,
    directionLabel: DIRECTION_LABELS[dir],
    branch: palace.branch,
    branchLabel: BRANCHES[palace.branch],
    palaceName: palace.name,
    reason,
    hasJiInSamePalace,
  };
}

/**
 * 依据命盘生年四化、禄存、庙旺紫府相梁与当前大限化忌，推算本命科甲书桌方、求财禄方、延年方与避忌方。
 */
export function analyzeChartDirections(chart: ZiweiChart, geo?: GeoProfile): ChartDirectionsResult {
  const natalJiBranches = new Set<number>();
  for (const p of chart.palaces) {
    if (p.stars.some(s => s.siHua === '忌')) {
      natalJiBranches.add(p.branch);
    }
  }

  const currentDx =
    chart.currentDaXianIndex >= 0 ? chart.daXians[chart.currentDaXianIndex] : undefined;
  const dxPalace = currentDx ? chart.palaces.find(p => p.branch === currentDx.palaceBranch) : undefined;
  const dxSiHua = dxPalace ? SI_HUA_TABLE[dxPalace.stem] : undefined;
  const dxJiStarName = dxSiHua?.[3];
  const dxJiPalace = dxJiStarName
    ? chart.palaces.find(p => p.stars.some(s => s.name === dxJiStarName))
    : undefined;

  // 1. 科甲书桌方（生年化科）
  let keDirection: ChartDirectionItem | null = null;
  for (const p of chart.palaces) {
    const keStar = p.stars.find(s => s.siHua === '科');
    if (keStar) {
      const hasJi = natalJiBranches.has(p.branch);
      const hasDxJi = dxJiPalace?.branch === p.branch;
      keDirection = getPalaceDirectionItem(
        p,
        hasJi
          ? `${keStar.name}化科落${p.name}[${BRANCHES[p.branch]}]，但同宫见生年化忌，不宜纯朝此方用功，建议改取无忌吉星方`
          : hasDxJi
            ? `${keStar.name}化科落${p.name}[${BRANCHES[p.branch]}]（注意当前大限化忌同临，宜避大限忌后再多用）`
            : `${keStar.name}化科落${p.name}[${BRANCHES[p.branch]}]，最利读书考试、职称备考书桌朝向`,
        hasJi,
      );
      break;
    }
  }

  // 2. 求财禄方（生年化禄 + 禄存；严格剔除禄忌同宫）
  const luDirections: ChartDirectionItem[] = [];
  const filteredLuDueToJi: ChartDirectionItem[] = [];
  const seenLuBranch = new Set<number>();

  for (const p of chart.palaces) {
    const luStar = p.stars.find(s => s.siHua === '禄');
    const luCun = p.stars.find(s => s.name === '禄存');
    if (!luStar && !luCun) continue;
    if (seenLuBranch.has(p.branch)) continue;
    seenLuBranch.add(p.branch);

    const labels = [
      ...(luStar ? [`${luStar.name}化禄`] : []),
      ...(luCun ? ['禄存'] : []),
    ].join('、');
    const hasJi = natalJiBranches.has(p.branch);
    const item = getPalaceDirectionItem(
      p,
      hasJi
        ? `${labels}落${p.name}[${BRANCHES[p.branch]}]，因与生年化忌同宫，依《天纪》「禄忌同宫不可朝向」剔除`
        : `${labels}落${p.name}[${BRANCHES[p.branch]}]，无生年忌同宫，宜作办公/求财吉向`,
      hasJi,
    );
    if (hasJi) {
      filteredLuDueToJi.push(item);
    } else {
      luDirections.push(item);
    }
  }

  // 3. 延年解厄方（紫微/天府/天相/天梁庙旺且无化忌、无落陷煞星）
  const yannianCandidates: Array<{ score: number; item: ChartDirectionItem }> = [];
  const YANNIAN_STARS = new Set(['紫微', '天府', '天相', '天梁']);
  for (const p of chart.palaces) {
    if (natalJiBranches.has(p.branch)) continue;
    const hasBadSha = p.stars.some(
      s => s.type === 'sha' && (s.brightnessRaw === '陷' || s.brightnessRaw === '地'),
    );
    if (hasBadSha) continue;

    const goodMajors = p.stars.filter(
      s => YANNIAN_STARS.has(s.name) && (s.brightnessRaw === '庙' || s.brightnessRaw === '旺'),
    );
    if (goodMajors.length === 0) continue;

    const shaCount = p.stars.filter(s => s.type === 'sha').length;
    const miaoCount = goodMajors.filter(s => s.brightnessRaw === '庙').length;
    const score = goodMajors.length * 10 + miaoCount * 4 - shaCount * 5 + (dxJiPalace?.branch === p.branch ? -4 : 0);
    const starText = goodMajors.map(s => `${s.name}(${s.brightnessRaw})`).join('、');
    yannianCandidates.push({
      score,
      item: getPalaceDirectionItem(
        p,
        `${starText}坐${p.name}[${BRANCHES[p.branch]}]，无化忌与陷煞，宜作睡床延年调养吉向`,
        false,
      ),
    });
  }
  yannianCandidates.sort((a, b) => b.score - a.score);
  const yannianDirections: ChartDirectionItem[] = [];
  const seenYannianDir = new Set<Direction8>();
  for (const cand of yannianCandidates) {
    if (!seenYannianDir.has(cand.item.direction)) {
      seenYannianDir.add(cand.item.direction);
      yannianDirections.push(cand.item);
    }
    if (yannianDirections.length >= 2) break;
  }

  // 4. 本命与当前大限避忌方
  const jiDirections: ChartDirectionItem[] = [];
  for (const p of chart.palaces) {
    const jiStar = p.stars.find(s => s.siHua === '忌');
    if (jiStar) {
      jiDirections.push(
        getPalaceDirectionItem(
          p,
          `生年${jiStar.name}化忌在${p.name}[${BRANCHES[p.branch]}]（对冲${BRANCHES[(p.branch + 6) % 12]}宫），长驻或大事宜避开此向`,
          true,
        ),
      );
    }
  }
  if (dxPalace && dxJiPalace && dxJiStarName) {
    jiDirections.push(
      getPalaceDirectionItem(
        dxJiPalace,
        `当前大限（${dxPalace.name}·${STEMS[dxPalace.stem]}干）${dxJiStarName}化忌入${dxJiPalace.name}[${BRANCHES[dxJiPalace.branch]}]，本十年宜慎用此向`,
        true,
      ),
    );
  }

  // 5. 与用户实际朝向交叉核对
  const geoCrossChecks: string[] = [];
  if (geo?.deskFacing) {
    const deskLabel = DIRECTION_LABELS[geo.deskFacing];
    if (keDirection && !keDirection.hasJiInSamePalace && keDirection.direction === geo.deskFacing) {
      geoCrossChecks.push(`书桌朝向${deskLabel}，正合本命生年化科方（${keDirection.palaceName}），极利考证、进修与专业提升。`);
    } else if (luDirections.some(l => l.direction === geo.deskFacing)) {
      geoCrossChecks.push(`书桌朝向${deskLabel}，契合本命禄方，利求财办公与业务专注。`);
    } else if (jiDirections.some(j => j.direction === geo.deskFacing)) {
      geoCrossChecks.push(`书桌朝向${deskLabel}正踩本盘化忌方，工作学习易心浮气躁或遭文书小人波折，建议优先微调至${keDirection && !keDirection.hasJiInSamePalace ? keDirection.directionLabel + '（化科方）' : luDirections[0]?.directionLabel ?? '清净吉方'}。`);
    }
  }
  if (geo?.bedHeadDir) {
    const bedLabel = DIRECTION_LABELS[geo.bedHeadDir];
    if (yannianDirections.some(y => y.direction === geo.bedHeadDir)) {
      geoCrossChecks.push(`床头朝${bedLabel}，正契合本盘延年吉星方，助于安神解厄与睡眠恢复。`);
    } else if (jiDirections.some(j => j.direction === geo.bedHeadDir)) {
      geoCrossChecks.push(`床头朝${bedLabel}正临本命或大限化忌方，易多梦浅眠或添心结，条件允许时建议改朝${yannianDirections[0]?.directionLabel ?? '吉星方'}。`);
    }
  }
  if (geo?.bedroomDir && geo.bedroomDir !== 'CENTER') {
    const bedDirLabel = DIRECTION_LABELS[geo.bedroomDir];
    if (jiDirections.some(j => j.direction === geo.bedroomDir)) {
      geoCrossChecks.push(`当前卧室落${bedDirLabel}，与命盘化忌方位重叠，需格外注意情绪内耗与该宫位对应之人际/健康诱因。`);
    }
  }

  return {
    keDirection,
    luDirections,
    filteredLuDueToJi,
    yannianDirections,
    jiDirections,
    geoCrossChecks,
  };
}

function lookupCoords(province?: string, city?: string): { lat: number; lon: number } | null {
  const cleanCity = city?.replace(/[市区县]$/, '').trim() ?? '';
  if (cleanCity && CITY_LAT_LON[cleanCity]) {
    return CITY_LAT_LON[cleanCity];
  }
  const provCoord = province ? PROVINCE_COORDS[province] : undefined;
  let cityLon: number | undefined;
  if (province && cleanCity) {
    const provInfo = PROVINCES.find(p => p.name === province);
    const foundCity = provInfo?.cities.find(c => c.name === cleanCity || c.name === city);
    cityLon = foundCity?.longitude;
  } else if (cleanCity) {
    for (const p of PROVINCES) {
      const foundCity = p.cities.find(c => c.name === cleanCity || c.name === city);
      if (foundCity) {
        cityLon = foundCity.longitude;
        const pLat = PROVINCE_COORDS[p.name]?.lat;
        if (pLat !== undefined) return { lat: pLat, lon: foundCity.longitude };
      }
    }
  }
  if (provCoord) {
    return { lat: provCoord.lat, lon: cityLon ?? provCoord.lon };
  }
  return null;
}

function calcBearingAndDistance(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
): { distanceKm: number; bearingDeg: number; bearingDir: Direction8 } {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLat = lat2 - lat1;
  const dLon = toRad(to.lon - from.lon);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  const distanceKm = Math.round(6371 * c);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const bearingDeg = Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
  const DIRS: Direction8[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const bearingDir = DIRS[Math.round(bearingDeg / 45) % 8];
  return { distanceKm, bearingDeg, bearingDir };
}

/**
 * 大地理分析：比较出生地与现居城市方位角、离乡状态，并映射至命盘十二地支宫位吉凶。
 */
export function analyzeCityMigration(
  birthProvince: string | undefined,
  birthCity: string | undefined,
  currentProvince: string | undefined,
  currentCity: string | undefined,
  chart: ZiweiChart,
): CityMigrationResult | null {
  if (!currentProvince && !currentCity) return null;
  if (!birthProvince && !birthCity) return null;

  const from = lookupCoords(birthProvince, birthCity);
  const to = lookupCoords(currentProvince, currentCity);
  if (!from || !to) return null;

  const birthLabel = [birthProvince, birthCity].filter(Boolean).join('·');
  const currentLabel = [currentProvince, currentCity].filter(Boolean).join('·');

  const sameCity = Boolean(
    birthCity && currentCity && birthCity.replace(/[市区]$/, '') === currentCity.replace(/[市区]$/, ''),
  );
  const { distanceKm, bearingDeg, bearingDir } = calcBearingAndDistance(from, to);
  const isAwayFromHometown = !sameCity && (distanceKm >= 150 || (Boolean(birthProvince && currentProvince) && birthProvince !== currentProvince));

  const branches = DIR8_TO_BRANCHES[bearingDir];
  const mappedPalaces = branches
    .map(b => chart.palaces.find(p => p.branch === b))
    .filter((p): p is Palace => Boolean(p));

  const palaceNames = mappedPalaces.map(p => `${p.name}[${BRANCHES[p.branch]}]`);

  let goodScore = 0;
  let badScore = 0;
  const notes: string[] = [];

  for (const p of mappedPalaces) {
    const jiStar = p.stars.find(s => s.siHua === '忌');
    const luStar = p.stars.find(s => s.siHua === '禄');
    const quanStar = p.stars.find(s => s.siHua === '权');
    const keStar = p.stars.find(s => s.siHua === '科');
    const hasLuCun = p.stars.some(s => s.name === '禄存');
    const hasMa = p.stars.some(s => s.name === '天马');
    const badSha = p.stars.filter(s => s.type === 'sha' && (s.brightnessRaw === '陷' || s.brightnessRaw === '地'));
    const goodMajor = p.stars.filter(s => s.type === 'major' && (s.brightnessRaw === '庙' || s.brightnessRaw === '旺'));

    if (luStar) { goodScore += 3; notes.push(`${p.name}逢${luStar.name}化禄`); }
    if (quanStar) { goodScore += 2; notes.push(`${p.name}逢${quanStar.name}化权`); }
    if (keStar) { goodScore += 2; notes.push(`${p.name}逢${keStar.name}化科`); }
    if (hasLuCun) { goodScore += 2; notes.push(`${p.name}带禄存`); }
    if (hasMa) { goodScore += 1; notes.push(`${p.name}见天马利外动`); }
    if (goodMajor.length > 0) goodScore += 1;
    if (jiStar) { badScore += 4; notes.push(`${p.name}带${jiStar.name}化忌`); }
    if (badSha.length > 0) { badScore += badSha.length * 2; notes.push(`${p.name}见陷煞(${badSha.map(s => s.name).join('、')})`); }
  }

  let chartEffect: 'beneficial' | 'pressure' | 'neutral' = 'neutral';
  if (goodScore > badScore && goodScore >= 2) chartEffect = 'beneficial';
  else if (badScore > goodScore && badScore >= 2) chartEffect = 'pressure';

  const effectSummary = !isAwayFromHometown
    ? `当前仍在原籍生活圈内（距出生地约 ${distanceKm} 公里），气场贴近本命本地底盘，事业人际重在就近深耕与家庭协调。`
    : `相对出生地向${DIRECTION_LABELS[bearingDir]}迁移约 ${distanceKm} 公里（对应命盘${palaceNames.join('、')}），${
        notes.length > 0 ? notes.join('，') + '，' : ''
      }${
        chartEffect === 'beneficial'
          ? '外地发展方向对本命有明显助益，宜积极借外乡平台发挥。'
          : chartEffect === 'pressure'
            ? '外地方向虽有历练空间，但宫位带忌煞压力，在外打拼尤须防孤立破耗或契约小人。'
            : '外地发展气场整体平稳，成败重在具体行业选择与居住局配合。'
      }`;

  return {
    birthLocation: birthLabel,
    currentLocation: currentLabel,
    distanceKm,
    bearingDeg,
    bearingDir,
    bearingLabel: DIRECTION_LABELS[bearingDir],
    isAwayFromHometown,
    mappedPalaces: palaceNames,
    chartEffect,
    effectSummary,
  };
}

/**
 * 依《天机道终稿》书页 11 定生时诀核对头顶发旋与时辰组别。
 */
export function checkHairWhorlMatch(
  hourBranch: number,
  hairWhorl?: HairWhorlType | '',
): HairWhorlCheckResult | null {
  if (!hairWhorl) return null;

  const actualLabels: Record<HairWhorlType, string> = {
    center_left: '单旋居中或偏左（后脑勺视角）',
    right: '单旋明显偏右（后脑勺视角）',
    double: '双旋及以上',
  };

  let expectedKey: HairWhorlType;
  let expectedGroup: string;
  if ([0, 6, 3, 9].includes(hourBranch)) {
    expectedKey = 'center_left';
    expectedGroup = '子午卯酉时（发旋应居中或偏左）';
  } else if ([2, 8, 5, 11].includes(hourBranch)) {
    expectedKey = 'right';
    expectedGroup = '寅申巳亥时（发旋应偏右）';
  } else {
    expectedKey = 'double';
    expectedGroup = '辰戌丑未时（应为双旋及以上）';
  }

  const matched = expectedKey === hairWhorl;
  const hourBranchLabel = `${BRANCHES[hourBranch] ?? ''}时`;
  const message = matched
    ? `发旋自检与「${hourBranchLabel}」吻合（${expectedGroup}），生时可信度高。`
    : `注意：按《天机道》定生时诀，${expectedGroup}，而当前自检填为「${actualLabels[hairWhorl]}」，建议先核对出生时辰是否跨越交界或看旋方向是否为后脑勺视角。`;

  return {
    matched,
    hourBranchLabel,
    expectedGroup,
    actualLabel: actualLabels[hairWhorl],
    message,
  };
}

function hasAnyHuman(human?: HumanProfile): boolean {
  if (!human) return false;
  return Boolean(
    human.occupation?.trim() ||
    human.maritalStatus ||
    human.livingArrangement ||
    human.familyRole ||
    human.currentConcern?.trim() ||
    human.pastMilestones?.trim() ||
    human.hairWhorl ||
    human.bodyType ||
    human.complexion,
  );
}

function hasAnyGeo(geo?: GeoProfile): boolean {
  if (!geo) return false;
  return Boolean(
    geo.currentProvince ||
    geo.currentCity ||
    geo.bedroomDir ||
    geo.kitchenDir ||
    geo.toiletDir ||
    geo.doorDir ||
    geo.deskFacing ||
    geo.bedHeadDir,
  );
}

export function analyzeSancai(chart: ZiweiChart, input?: SancaiInput): SancaiAnalysis {
  const human = input?.human;
  const geo = input?.geo;
  return {
    hasHumanInput: hasAnyHuman(human),
    hasGeoInput: hasAnyGeo(geo),
    yangzhaiHexagram: resolveYangzhaiHexagram(human?.familyRole, geo?.bedroomDir),
    kitchenToiletAlerts: analyzeKitchenToilet(geo?.kitchenDir, geo?.toiletDir, geo?.bedroomDir),
    chartDirections: analyzeChartDirections(chart, geo),
    cityMigration: analyzeCityMigration(
      chart.birthInfo.province,
      chart.birthInfo.city,
      geo?.currentProvince,
      geo?.currentCity,
      chart,
    ),
    hairWhorlCheck: checkHairWhorlMatch(chart.birthInfo.hour, human?.hairWhorl),
  };
}

const MARITAL_LABELS: Record<MaritalStatus, string> = {
  single: '单身未婚',
  dating: '恋爱中',
  married: '已婚',
  divorced: '离异',
  widowed: '丧偶',
};

const LIVING_LABELS: Record<LivingArrangement, string> = {
  alone: '独居',
  with_parents: '与父母同住',
  with_partner: '与伴侣同住',
  shared: '合租/宿舍',
};

const BODY_LABELS: Record<BodyTypeElement, string> = {
  wood: '木形（偏瘦修长、骨感清秀）',
  fire: '火形（偏干红旺、眼神有神性急）',
  earth: '土形（厚重圆实、敦实稳重）',
  metal: '金形（方正白净、轮廓清晰）',
  water: '水形（偏圆润柔和、灵动丰盈）',
};

const COMPLEXION_LABELS: Record<ComplexionType, string> = {
  bright: '黄润明朗（近期神气偏旺）',
  normal: '平正如常',
  dull: '偏晦暗/疲倦感重（近期须戒慎防内耗是非）',
};

export function buildSancaiContext(
  chart: ZiweiChart,
  input?: SancaiInput,
  precomputed?: SancaiAnalysis,
  options?: { includeBaseChartDirections?: boolean },
): string {
  const analysis = precomputed ?? analyzeSancai(chart, input);
  const human = input?.human;
  const geo = input?.geo;
  const sections: string[] = [];

  if (analysis.hasHumanInput && human) {
    const lines: string[] = [];
    if (human.occupation?.trim()) lines.push(`- 当前职业/行业: ${human.occupation.trim()}`);
    if (human.maritalStatus) lines.push(`- 婚恋状态: ${MARITAL_LABELS[human.maritalStatus]}`);
    if (human.livingArrangement) lines.push(`- 居住情况: ${LIVING_LABELS[human.livingArrangement]}`);
    if (human.familyRole) {
      const opt = TRIGRAM_ROLE_OPTIONS.find(r => r.key === human.familyRole);
      lines.push(`- 家庭名位（阳宅上卦）: ${opt?.label ?? human.familyRole}`);
    }
    if (human.pastMilestones?.trim()) lines.push(`- 过往大事锚点: ${human.pastMilestones.trim()}`);
    if (human.currentConcern?.trim()) lines.push(`- 当下最关注困惑: ${human.currentConcern.trim()}`);
    if (human.bodyType) lines.push(`- 个人五形体格自检: ${BODY_LABELS[human.bodyType]}`);
    if (human.complexion) lines.push(`- 近期气色状态: ${COMPLEXION_LABELS[human.complexion]}`);
    if (analysis.hairWhorlCheck) {
      lines.push(`- 头顶发旋定生时核验: ${analysis.hairWhorlCheck.message}`);
    }
    sections.push(`【人事与人相档案（人 · 1/3）】\n${lines.join('\n')}`);
  }

  const shouldIncludeGeo = analysis.hasGeoInput || options?.includeBaseChartDirections;
  if (shouldIncludeGeo) {
    const lines: string[] = [];
    if (geo?.currentProvince || geo?.currentCity) {
      lines.push(`- 现居城市: ${[geo.currentProvince, geo.currentCity].filter(Boolean).join('·')}`);
    }
    if (analysis.cityMigration) {
      lines.push(`- 大地理迁徙评估: ${analysis.cityMigration.effectSummary}`);
    }
    if (geo?.bedroomDir) lines.push(`- 卧室方位: ${DIRECTION_LABELS[geo.bedroomDir]}`);
    if (geo?.kitchenDir) lines.push(`- 厨房方位: ${DIRECTION_LABELS[geo.kitchenDir]}`);
    if (geo?.toiletDir) lines.push(`- 卫生间方位: ${DIRECTION_LABELS[geo.toiletDir]}`);
    if (geo?.doorDir) lines.push(`- 大门方位: ${DIRECTION_LABELS[geo.doorDir]}`);
    if (geo?.deskFacing) lines.push(`- 书桌朝向: ${DIRECTION_LABELS[geo.deskFacing]}`);
    if (geo?.bedHeadDir) lines.push(`- 床头朝向: ${DIRECTION_LABELS[geo.bedHeadDir]}`);

    if (analysis.yangzhaiHexagram) {
      const hz = analysis.yangzhaiHexagram;
      if (hz.isCenter) {
        lines.push(`- 地脉道阳宅卦: ${hz.advice}`);
      } else {
        lines.push(`- 地脉道阳宅卦: ${hz.name} ${hz.symbol}（上卦${hz.upperTrigram}·${hz.roleLabel} / 下卦${hz.lowerTrigram}·${hz.directionLabel}，${hz.isAligned ? '居定位正局' : '未居本位'}）`);
        if (hz.summary) lines.push(`  · 卦象原意摘要: ${hz.summary}`);
        lines.push(`  · 调位参考: ${hz.advice}`);
      }
    } else if (geo?.bedroomDir && geo.bedroomDir !== 'CENTER' && !human?.familyRole) {
      lines.push(`- 地脉道阳宅卦提示: 已选卧室方位「${DIRECTION_LABELS[geo.bedroomDir]}」，补充「家庭名位角色」即可唯一排出 64 卦阳宅局。`);
    }

    if (analysis.kitchenToiletAlerts.length > 0) {
      for (const al of analysis.kitchenToiletAlerts) {
        lines.push(`- 厨厕/格局警示 [${al.level === 'high' ? '重点' : '提醒'}]: ${al.title} —— ${al.detail}`);
      }
    }

    const cd = analysis.chartDirections;
    lines.push('【命盘个人吉忌方位（依《天纪》十二地支方位推算）】');
    if (cd.keDirection) {
      lines.push(`- 科甲书桌方: ${cd.keDirection.directionLabel}（${cd.keDirection.reason}）`);
    }
    if (cd.luDirections.length > 0) {
      lines.push(`- 禄位求财方: ${cd.luDirections.map(d => `${d.directionLabel}（${d.reason}）`).join('；')}`);
    } else if (cd.filteredLuDueToJi.length > 0) {
      lines.push(`- 禄位求财方提醒: ${cd.filteredLuDueToJi.map(d => `${d.directionLabel}（${d.reason}）`).join('；')}`);
    }
    if (cd.yannianDirections.length > 0) {
      lines.push(`- 延年解厄床向参考: ${cd.yannianDirections.map(d => `${d.directionLabel}（${d.reason}）`).join('；')}`);
    }
    if (cd.jiDirections.length > 0) {
      lines.push(`- 本盘避忌方位: ${cd.jiDirections.map(d => `${d.directionLabel}（${d.reason}）`).join('；')}`);
    }
    for (const chk of cd.geoCrossChecks) {
      lines.push(`- 实盘交叉核验: ${chk}`);
    }

    sections.push(`【地理与阳宅诊断（地 · 1/3）】\n${lines.join('\n')}`);
  }

  return sections.join('\n\n');
}
