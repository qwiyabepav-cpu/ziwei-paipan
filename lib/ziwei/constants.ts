import type { BrightnessLevel, BrightnessRaw } from './types';

// 天干 Heavenly Stems
export const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];

// 地支 Earthly Branches
export const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

// 时辰对应地支
export const SHICHEN = [
  { branch: 0, name: '子时', range: '23:00-01:00' },
  { branch: 1, name: '丑时', range: '01:00-03:00' },
  { branch: 2, name: '寅时', range: '03:00-05:00' },
  { branch: 3, name: '卯时', range: '05:00-07:00' },
  { branch: 4, name: '辰时', range: '07:00-09:00' },
  { branch: 5, name: '巳时', range: '09:00-11:00' },
  { branch: 6, name: '午时', range: '11:00-13:00' },
  { branch: 7, name: '未时', range: '13:00-15:00' },
  { branch: 8, name: '申时', range: '15:00-17:00' },
  { branch: 9, name: '酉时', range: '17:00-19:00' },
  { branch: 10, name: '戌时', range: '19:00-21:00' },
  { branch: 11, name: '亥时', range: '21:00-23:00' },
];

// 十二宫名，从命宫逆排（地支索引递减）
export const PALACE_NAMES_ORDER = [
  '命宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫', '疾厄宫',
  '迁移宫', '交友宫', '官禄宫', '田宅宫', '福德宫', '父母宫'
];

// 纳音五行（30组干支对的五行）
export const NAYIN_ELEMENTS = [
  '金','火','木','土','金','火','水','土','金','木',
  '水','土','火','木','水','金','火','木','土','金',
  '火','水','土','金','木','水','土','火','木','水'
];

// 五行 → 局数
export const ELEMENT_TO_JU: Record<string, number> = {
  '水': 2, '木': 3, '金': 4, '土': 5, '火': 6
};

// 局数名称
export const JU_NAMES: Record<number, string> = {
  2: '水二局', 3: '木三局', 4: '金四局', 5: '土五局', 6: '火六局'
};

// 长生十二神顺序（教材书页16《安五行长生十二星表》，十二行自上而下）
export const CHANG_SHENG_NAMES = [
  '长生', '沐浴', '冠带', '临官', '帝旺', '衰',
  '病', '死', '墓', '绝', '胎', '养',
] as const;

export type ChangShengName = typeof CHANG_SHENG_NAMES[number];

export interface ChangShengRule {
  /** 长生所在地支索引 */
  start: number;
  /** 其余十一神排列方向：1 顺行，-1 逆行 */
  direction: 1 | -1;
}

// 教材书页16：五行局 × 阳男阴女/阴男阳女。表中「长生」格为该局阴阳两组共用的合并格，
// 但两组排列方向相反——阳男阴女顺行，阴男阳女逆行，故沐浴起两列分岔。
//   水二局 长生申；木三局 长生亥；金四局 长生巳；土五局 长生申；火六局 长生寅。
export const CHANG_SHENG_TABLE: Record<number, {
  yangNanYinNv: ChangShengRule;   // 阳男、阴女
  yinNanYangNv: ChangShengRule;   // 阴男、阳女
}> = {
  2: { yangNanYinNv: { start: 8,  direction: 1 },  yinNanYangNv: { start: 8,  direction: -1 } },
  3: { yangNanYinNv: { start: 11, direction: 1 },  yinNanYangNv: { start: 11, direction: -1 } },
  4: { yangNanYinNv: { start: 5,  direction: 1 },  yinNanYangNv: { start: 5,  direction: -1 } },
  5: { yangNanYinNv: { start: 8,  direction: 1 },  yinNanYangNv: { start: 8,  direction: -1 } },
  6: { yangNanYinNv: { start: 2,  direction: 1 },  yinNanYangNv: { start: 2,  direction: -1 } },
};

// 紫微位置：倪海厦教材表7，按五行局、农历生日直接查表。
const ZIWEI_POSITION_ROWS = {
  2: '丑寅寅卯卯辰辰巳巳午午未未申申酉酉戌戌亥亥子子丑丑寅寅卯卯辰',
  3: '辰丑寅巳寅卯午卯辰未辰巳申巳午酉午未戌未申亥申酉子酉戌丑戌亥',
  4: '亥辰丑寅子巳寅卯丑午卯辰寅未辰巳卯申巳午辰酉午未巳戌未申午亥',
  5: '午亥辰丑寅未子巳寅卯申丑午卯辰酉寅未辰巳戌卯申巳午亥辰酉午未',
  6: '酉午亥辰丑寅戌未子巳寅卯亥申丑午卯辰子酉寅未辰巳丑戌卯申巳午',
} as const;

export const ZIWEI_POSITION_TABLE: Record<number, number[]> = Object.fromEntries(
  Object.entries(ZIWEI_POSITION_ROWS).map(([ju, row]) => [
    ju,
    Array.from(row, (branch) => BRANCHES.indexOf(branch)),
  ])
);

// 十四主星：教材表8/9/10；字符串下标分别为紫微、天府所在地支。
const ZIWEI_SERIES_ROWS: Record<string, string> = {
  '天机': '亥子丑寅卯辰巳午未申酉戌',
  '太阳': '酉戌亥子丑寅卯辰巳午未申',
  '武曲': '申酉戌亥子丑寅卯辰巳午未',
  '天同': '未申酉戌亥子丑寅卯辰巳午',
  '廉贞': '辰巳午未申酉戌亥子丑寅卯',
};
const TIANFU_BY_ZIWEI = '辰卯寅丑子亥戌酉申未午巳';
const TIANFU_SERIES_ROWS: Record<string, string> = {
  '太阴': '丑寅卯辰巳午未申酉戌亥子',
  '贪狼': '寅卯辰巳午未申酉戌亥子丑',
  '巨门': '卯辰巳午未申酉戌亥子丑寅',
  '天相': '辰巳午未申酉戌亥子丑寅卯',
  '天梁': '巳午未申酉戌亥子丑寅卯辰',
  '七杀': '午未申酉戌亥子丑寅卯辰巳',
  '破军': '戌亥子丑寅卯辰巳午未申酉',
};

export const MAIN_STAR_TABLE: Record<number, Record<string, number>> =
  Object.fromEntries(BRANCHES.map((branch, ziweiPos) => {
    const tianfuPos = BRANCHES.indexOf(TIANFU_BY_ZIWEI[ziweiPos]);
    const positions: Record<string, number> = {
      '紫微': ziweiPos,
      '天府': tianfuPos,
    };
    for (const [star, row] of Object.entries(ZIWEI_SERIES_ROWS)) {
      positions[star] = BRANCHES.indexOf(row[ziweiPos]);
    }
    for (const [star, row] of Object.entries(TIANFU_SERIES_ROWS)) {
      positions[star] = BRANCHES.indexOf(row[tianfuPos]);
    }
    return [ziweiPos, positions];
  }));

// 月系杂曜：教材书页15《安月系诸星表》（按本生月安之，闰月生人作下月论）。
// 每行十二格依次对应正月、二月……十二月。
export const MONTH_STAR_NAMES = ['天刑', '天姚', '天巫', '天月', '阴煞'] as const;
export type MonthStarName = typeof MONTH_STAR_NAMES[number];

const MONTH_STAR_ROWS: Record<MonthStarName, string> = {
  '天刑': '酉戌亥子丑寅卯辰巳午未申',
  '天姚': '丑寅卯辰巳午未申酉戌亥子',
  '天巫': '巳申寅亥巳申寅亥巳申寅亥',
  '天月': '戌巳辰寅未卯亥未寅午戌寅',
  '阴煞': '寅子戌申午辰寅子戌申午辰',
};

export const MONTH_STAR_TABLE: Record<MonthStarName, number[]> =
  Object.fromEntries(
    MONTH_STAR_NAMES.map((star) => {
      const row = MONTH_STAR_ROWS[star];
      if (row.length !== 12) throw new Error(`${star}月系表须为十二月`);
      return [star, Array.from(row, (branch) => BRANCHES.indexOf(branch))];
    }),
  ) as Record<MonthStarName, number[]>;

// 日系杂曜：教材书页15《安日系诸星表》，按本生日安之。
// 三台从左辅起初一顺行、八座从右弼起初一逆行；恩光/天贵从文昌/文曲起初一
// 顺行数到本日后再退后一步。位置计算见 algorithm.ts。
export const DAY_STAR_NAMES = ['三台', '八座', '恩光', '天贵'] as const;
export type DayStarName = typeof DAY_STAR_NAMES[number];

// 时系杂曜：教材书页14《安时系诸星表》，按本生时支安之。
// 每行十二格依次对应子、丑、寅……亥时。
export const TIME_STAR_NAMES = ['台辅', '封诰'] as const;
export type TimeStarName = typeof TIME_STAR_NAMES[number];

const TIME_STAR_ROWS: Record<TimeStarName, string> = {
  '台辅': '午未申酉戌亥子丑寅卯辰巳',
  '封诰': '寅卯辰巳午未申酉戌亥子丑',
};

export const TIME_STAR_TABLE: Record<TimeStarName, number[]> =
  Object.fromEntries(
    TIME_STAR_NAMES.map((star) => {
      const row = TIME_STAR_ROWS[star];
      if (row.length !== 12) throw new Error(`${star}时系表须为十二时辰`);
      return [star, Array.from(row, (branch) => BRANCHES.indexOf(branch))];
    }),
  ) as Record<TimeStarName, number[]>;

// 干系杂曜：教材书页15《安干系诸星表》，按本生年干安之。
// 每行十格依次对应甲、乙、丙……癸年干。
export const STEM_STAR_NAMES = ['天官', '天福', '天厨'] as const;
export type StemStarName = typeof STEM_STAR_NAMES[number];

const STEM_STAR_ROWS: Record<StemStarName, string> = {
  '天官': '未辰巳寅卯酉亥酉戌午',
  '天福': '酉申子亥卯寅午巳午巳',
  '天厨': '巳午子巳午申寅午酉亥',
};

export const STEM_STAR_TABLE: Record<StemStarName, number[]> =
  Object.fromEntries(
    STEM_STAR_NAMES.map((star) => {
      const row = STEM_STAR_ROWS[star];
      if (row.length !== 10) throw new Error(`${star}干系表须为十天干`);
      return [star, Array.from(row, (branch) => BRANCHES.indexOf(branch))];
    }),
  ) as Record<StemStarName, number[]>;

// 支系杂曜A：教材书页16《安支系诸星表》，按本生年支安之。
// 每行十二格依次对应子、丑、寅……亥年。
export const BRANCH_STAR_A_NAMES = ['红鸾', '天喜', '孤辰', '寡宿', '解神', '天哭', '天虚'] as const;
export type BranchStarAName = typeof BRANCH_STAR_A_NAMES[number];

const BRANCH_STAR_A_ROWS: Record<BranchStarAName, string> = {
  '红鸾': '卯寅丑子亥戌酉申未午巳辰',
  '天喜': '酉申未午巳辰卯寅丑子亥戌',
  '孤辰': '寅寅巳巳巳申申申亥亥亥寅',
  '寡宿': '戌戌丑丑丑辰辰辰未未未戌',
  '解神': '戌酉申未午巳辰卯寅丑子亥',
  '天哭': '午巳辰卯寅丑子亥戌酉申未',
  '天虚': '午未申酉戌亥子丑寅卯辰巳',
};

export const BRANCH_STAR_A_TABLE: Record<BranchStarAName, number[]> =
  Object.fromEntries(
    BRANCH_STAR_A_NAMES.map((star) => {
      const row = BRANCH_STAR_A_ROWS[star];
      if (row.length !== 12) throw new Error(`${star}支系表须为十二地支`);
      return [star, Array.from(row, (branch) => BRANCHES.indexOf(branch))];
    }),
  ) as Record<BranchStarAName, number[]>;

// 支系杂曜B：教材书页16《安支系诸星表》，按本生年支安之。
// 前六星直接查表；天才、天寿的起法见 algorithm.ts。
export const BRANCH_STAR_B_NAMES = ['龙池', '凤阁', '蜚廉', '破碎', '天空', '月德', '天才', '天寿'] as const;
export type BranchStarBName = typeof BRANCH_STAR_B_NAMES[number];

// 每行十二格依次对应子、丑、寅……亥年。
export const BRANCH_STAR_B_DIRECT_NAMES = ['龙池', '凤阁', '蜚廉', '破碎', '天空', '月德'] as const;
export type BranchStarBDirectName = typeof BRANCH_STAR_B_DIRECT_NAMES[number];

const BRANCH_STAR_B_DIRECT_ROWS: Record<BranchStarBDirectName, string> = {
  '龙池': '辰巳午未申酉戌亥子丑寅卯',
  '凤阁': '戌酉申未午巳辰卯寅丑子亥',
  '蜚廉': '申酉戌巳午未寅卯辰亥子丑',
  '破碎': '巳丑酉巳丑酉巳丑酉巳丑酉',
  '天空': '丑寅卯辰巳午未申酉戌亥子',
  '月德': '巳午未申酉戌亥子丑寅卯辰',
};

export const BRANCH_STAR_B_DIRECT_TABLE: Record<BranchStarBDirectName, number[]> =
  Object.fromEntries(
    BRANCH_STAR_B_DIRECT_NAMES.map((star) => {
      const row = BRANCH_STAR_B_DIRECT_ROWS[star];
      if (row.length !== 12) throw new Error(`${star}支系表须为十二地支`);
      return [star, Array.from(row, (branch) => BRANCHES.indexOf(branch))];
    }),
  ) as Record<BranchStarBDirectName, number[]>;

// 天才表中十二列自子年起依次为：命宫、父母、福德、田宅、事业、友仆、
// 迁移、疾厄、财帛、子女、夫妻、兄弟。宫序为命宫逆排十二宫的反向。
export const TIANCAI_PALACE_ORDER = [
  '命宫', '父母宫', '福德宫', '田宅宫', '官禄宫', '交友宫',
  '迁移宫', '疾厄宫', '财帛宫', '子女宫', '夫妻宫', '兄弟宫',
] as const;

// 火铃星：教材表11。四组按本生年支分组，十二格按本生时支。
export const MALEFIC_STAR_TABLE: Record<string, Record<string, number[]>> =
  Object.fromEntries(Object.entries({
    '寅午戌': { '火星': '丑寅卯辰巳午未申酉戌亥子', '铃星': '卯辰巳午未申酉戌亥子丑寅' },
    '申子辰': { '火星': '寅卯辰巳午未申酉戌亥子丑', '铃星': '戌亥子丑寅卯辰巳午未申酉' },
    '巳酉丑': { '火星': '卯辰巳午未申酉戌亥子丑寅', '铃星': '戌亥子丑寅卯辰巳午未申酉' },
    '亥卯未': { '火星': '酉戌亥子丑寅卯辰巳午未申', '铃星': '戌亥子丑寅卯辰巳午未申酉' },
  }).map(([group, rows]) => [group, Object.fromEntries(
    Object.entries(rows).map(([star, row]) => [
      star,
      Array.from(row, (branch) => BRANCHES.indexOf(branch)),
    ])
  )]));

// 四化表（年干 → [化禄, 化权, 化科, 化忌]）
export const SI_HUA_TABLE: Record<number, [string, string, string, string]> = {
  0: ['廉贞', '破军', '武曲', '太阳'],   // 甲
  1: ['天机', '天梁', '紫微', '太阴'],   // 乙
  2: ['天同', '天机', '文昌', '廉贞'],   // 丙
  3: ['太阴', '天同', '天机', '巨门'],   // 丁
  4: ['贪狼', '太阴', '右弼', '天机'],   // 戊
  5: ['武曲', '贪狼', '天梁', '文曲'],   // 己
  6: ['太阳', '武曲', '太阴', '天同'],   // 庚：以金标准引擎教材表14为准
  7: ['巨门', '太阳', '文曲', '文昌'],   // 辛
  8: ['天梁', '紫微', '左辅', '武曲'],   // 壬
  9: ['破军', '巨门', '太阴', '贪狼'],   // 癸
};

// 天魁天钺表（年干 → [天魁branch, 天钺branch]）
export const TIANKUI_TABLE: Record<number, [number, number]> = {
  0: [1, 7],   // 甲: 魁丑 钺未
  1: [0, 8],   // 乙: 魁子 钺申
  2: [11, 9],  // 丙: 魁亥 钺酉
  3: [11, 9],  // 丁: 魁亥 钺酉
  4: [1, 7],   // 戊: 魁丑 钺未
  5: [0, 8],   // 己: 魁子 钺申
  6: [1, 7],   // 庚: 魁丑 钺未
  7: [6, 2],   // 辛: 魁午 钺寅
  8: [3, 5],   // 壬: 魁卯 钺巳
  9: [3, 5],   // 癸: 魁卯 钺巳
};

// 禄存表（年干 → 禄存branch）
export const LUCUN_TABLE: Record<number, number> = {
  0: 2,   // 甲: 寅
  1: 3,   // 乙: 卯
  2: 5,   // 丙: 巳
  3: 6,   // 丁: 午
  4: 5,   // 戊: 巳
  5: 6,   // 己: 午
  6: 8,   // 庚: 申
  7: 9,   // 辛: 酉
  8: 11,  // 壬: 亥
  9: 0,   // 癸: 子
};

// 天马表（年支三合 → 天马branch）
// 寅午戌→申, 申子辰→寅, 巳酉丑→亥, 亥卯未→巳
export const TIANMA_TABLE: Record<number, number> = {
  2: 8,   // 寅年 → 申
  6: 8,   // 午年 → 申
  10: 8,  // 戌年 → 申
  8: 2,   // 申年 → 寅
  0: 2,   // 子年 → 寅
  4: 2,   // 辰年 → 寅
  5: 11,  // 巳年 → 亥
  9: 11,  // 酉年 → 亥
  1: 11,  // 丑年 → 亥
  11: 5,  // 亥年 → 巳
  3: 5,   // 卯年 → 巳
  7: 5,   // 未年 → 巳
};

// 星曜亮度表：逐宫数组的索引为子0、丑1…亥11。null 表示案例盘面未印出该格。
// 数据唯一来源：《天纪·天机道》书页22–41（PDF 物理页26–45）的 39 张案例盘面。
// 盘面使用六档：庙 / 旺 / 平 / 闲 / 陷 / 地；不是书页20的七档庙旺利陷表。
export const MAIN_STAR_BRIGHTNESS_ROWS: Record<string, (BrightnessRaw | null)[]> = {
  '紫微': ['平', '庙', '庙', '旺', '陷', '旺', '庙', '庙', '旺', '平', '闲', '旺'],
  '天机': ['庙', '陷', '旺', '旺', '庙', '平', '庙', '陷', '平', '旺', '庙', '平'],
  '太阳': ['陷', '陷', '旺', '庙', '旺', '旺', '庙', '平', '闲', '闲', '陷', '陷'],
  '武曲': ['旺', '庙', '闲', '陷', '庙', '平', '旺', '庙', '平', '旺', '庙', '平'],
  '天同': ['旺', '陷', '闲', '庙', '平', '庙', '陷', '陷', '旺', '平', '平', '庙'],
  '廉贞': ['平', '旺', '庙', '闲', '旺', '陷', '平', '庙', '庙', '平', '旺', '陷'],
  '天府': ['庙', '庙', '庙', '平', '庙', '平', '旺', '庙', '平', '陷', '庙', '旺'],
  '太阴': ['庙', '庙', '闲', '陷', '闲', '陷', '陷', '平', '平', '旺', '旺', '庙'],
  '贪狼': ['旺', '庙', '平', '地', '庙', '陷', '旺', '庙', '平', '平', '庙', '陷'],
  '巨门': ['旺', '旺', '庙', '庙', '平', '平', '旺', '陷', '庙', '庙', '旺', '旺'],
  '天相': ['庙', '庙', '庙', '陷', '旺', '平', '旺', '闲', '庙', '陷', '庙', '平'],
  '天梁': ['庙', '旺', '庙', '庙', '旺', '陷', '庙', '旺', '陷', '地', '旺', '陷'],
  '七杀': ['旺', '庙', '庙', '陷', '旺', '平', '旺', '旺', '庙', '闲', '庙', '平'],
  '破军': ['庙', '旺', '陷', '旺', '旺', '闲', '庙', '庙', '陷', '陷', '旺', '平'],
};

// 辅星与煞星亮度表，来源与主星表相同。左辅/右弼/禄存在 39 张盘面上均不标亮度，
// 因此整行为 null；其余星未印出的格同样为 null，不猜测。
export const SUPPORT_STAR_BRIGHTNESS_ROWS: Record<string, (BrightnessRaw | null)[]> = {
  '文昌': [null, null, null, '平', '旺', '庙', '陷', '平', '旺', '庙', '陷', '旺'],
  '文曲': ['庙', '庙', '平', '旺', '庙', '庙', '陷', '旺', '平', '庙', '陷', '旺'],
  '左辅': [null, null, null, null, null, null, null, null, null, null, null, null],
  '右弼': [null, null, null, null, null, null, null, null, null, null, null, null],
  '天魁': ['旺', '旺', null, '庙', null, null, '庙', null, null, null, null, '旺'],
  '天钺': [null, null, '旺', null, null, '旺', null, '旺', '庙', '庙', null, null],
  '禄存': [null, null, null, null, null, null, null, null, null, null, null, null],
  '天马': [null, null, '旺', null, null, '平', null, null, '旺', null, null, '平'],
  '擎羊': ['陷', '庙', null, '陷', '庙', null, '平', '庙', null, '陷', '庙', null],
  '陀罗': [null, '庙', '陷', null, '庙', '陷', null, '庙', '陷', null, '庙', '陷'],
  '火星': ['平', '旺', '庙', '平', '闲', '旺', '庙', '闲', '陷', '陷', null, '平'],
  '铃星': ['陷', '陷', '庙', '庙', '旺', '旺', '庙', '旺', '旺', '陷', '庙', '庙'],
  '地空': ['平', '陷', '陷', '平', '陷', '庙', '庙', '平', '庙', '庙', '陷', '陷'],
  '地劫': ['陷', '陷', '平', '平', '陷', '闲', '庙', '平', '庙', '平', '平', '旺'],
};

export const BRIGHTNESS_TO_LEVEL: Record<BrightnessRaw, BrightnessLevel> = {
  '庙': 'bright',
  '旺': 'bright',
  '平': 'normal',
  '闲': 'normal',
  '陷': 'dim',
  '地': 'dim',
};

export const STAR_BRIGHTNESS_RAW: Record<string, Record<number, BrightnessRaw | null>> =
  Object.fromEntries(
    Object.entries({ ...MAIN_STAR_BRIGHTNESS_ROWS, ...SUPPORT_STAR_BRIGHTNESS_ROWS }).map(
      ([star, row]) => {
        if (row.length !== 12) throw new Error(`${star}亮度表须为十二宫`);
        return [star, Object.fromEntries(row.map((raw, branch) => [branch, raw]))];
      },
    ),
  );

// 保留三档映射表供现有界面与规则使用；null 格不产生亮度结论。
export const STAR_BRIGHTNESS: Record<string, Record<number, BrightnessLevel>> = Object.fromEntries(
  Object.entries(STAR_BRIGHTNESS_RAW).map(([star, row]) => [
    star,
    Object.fromEntries(
      Object.entries(row).flatMap(([branch, raw]) =>
        raw ? [[Number(branch), BRIGHTNESS_TO_LEVEL[raw]]] : [],
      ),
    ),
  ]),
);

export function getStarBrightness(
  starName: string,
  branch: number,
): { brightness: BrightnessLevel; brightnessRaw: BrightnessRaw } | null {
  const raw = STAR_BRIGHTNESS_RAW[starName]?.[branch] ?? null;
  return raw ? { brightness: BRIGHTNESS_TO_LEVEL[raw], brightnessRaw: raw } : null;
}

// 主星描述（倪海夏体系）
export const STAR_DESCRIPTIONS: Record<string, { keywords: string; nature: string; element: string }> = {
  '紫微': { keywords: '帝王·尊贵·独立', nature: '中性偏吉', element: '土' },
  '天机': { keywords: '智慧·机变·谋略', nature: '吉星', element: '木' },
  '太阳': { keywords: '阳刚·官贵·慷慨', nature: '吉星', element: '火' },
  '武曲': { keywords: '财富·刚毅·果断', nature: '中性', element: '金' },
  '天同': { keywords: '温和·享福·随缘', nature: '吉星', element: '水' },
  '廉贞': { keywords: '才艺·刑囚·桃花', nature: '凶中带吉', element: '火' },
  '天府': { keywords: '财库·稳重·保守', nature: '吉星', element: '土' },
  '太阴': { keywords: '柔美·财富·阴柔', nature: '吉星', element: '水' },
  '贪狼': { keywords: '欲望·桃花·多才', nature: '中性', element: '木' },
  '巨门': { keywords: '口舌·是非·善辩', nature: '凶中带吉', element: '水' },
  '天相': { keywords: '辅佐·行政·印绶', nature: '吉星', element: '水' },
  '天梁': { keywords: '荫护·医药·长辈', nature: '吉星', element: '土' },
  '七杀': { keywords: '将星·果决·孤克', nature: '凶星', element: '金' },
  '破军': { keywords: '开创·变动·破坏', nature: '凶星', element: '水' },
};
