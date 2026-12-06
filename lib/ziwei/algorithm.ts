import { Solar } from 'lunar-javascript';
import type { BirthInfo, LunarInfo, Star, Palace, DaXian, ZiweiChart } from './types';
import {
  STEMS, BRANCHES, PALACE_NAMES_ORDER,
  NAYIN_ELEMENTS, ELEMENT_TO_JU, JU_NAMES,
  SI_HUA_TABLE, TIANKUI_TABLE, LUCUN_TABLE, TIANMA_TABLE,
  ZIWEI_POSITION_TABLE, MAIN_STAR_TABLE, MALEFIC_STAR_TABLE,
  getStarBrightness, CHANG_SHENG_NAMES, CHANG_SHENG_TABLE,
  MONTH_STAR_NAMES, MONTH_STAR_TABLE,
  TIME_STAR_NAMES, TIME_STAR_TABLE,
  STEM_STAR_NAMES, STEM_STAR_TABLE,
  BRANCH_STAR_A_NAMES, BRANCH_STAR_A_TABLE,
  BRANCH_STAR_B_DIRECT_NAMES, BRANCH_STAR_B_DIRECT_TABLE
} from './constants';

// ─── 农历转换 ───────────────────────────────────────────────
export function assertValidSolarDate(year: number, month: number, day: number): void {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)
    || month < 1 || month > 12) {
    throw new Error('公历日期无效');
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) {
    throw new Error('公历日期无效');
  }
}

export function getLunarInfo(year: number, month: number, day: number): LunarInfo {
  assertValidSolarDate(year, month, day);
  const solar = Solar.fromYmd(year, month, day);
  const lunar = solar.getLunar();

  const yearGanStr = lunar.getYearGan();
  const yearZhiStr = lunar.getYearZhi();
  const yearStem = STEMS.indexOf(yearGanStr);
  const yearBranch = BRANCHES.indexOf(yearZhiStr);
  const rawMonth = lunar.getMonth();

  return {
    lunarYear: lunar.getYear(),
    lunarMonth: Math.abs(rawMonth),
    lunarDay: lunar.getDay(),
    yearStem,
    yearBranch,
    isLeapMonth: rawMonth < 0,
  };
}

// ─── 六十甲子序号 ────────────────────────────────────────────
// 给定天干(0-9)和地支(0-11, 同奇偶), 返回六十甲子序号 0-59
function sexagenaryIndex(stem: number, branch: number): number {
  // x ≡ stem (mod 10), x ≡ branch (mod 12)
  // CRT解: x = stem + 10 * (5 * ((branch - stem) / 2 % 6 + 6) % 6)
  const diff = branch - stem;
  const c = (((diff / 2) % 6) + 6) % 6;
  const k = (5 * c) % 6;
  return (stem + 10 * k) % 60;
}

// ─── 五虎遁年起月法 ─ 寅月天干 ─────────────────────────────
// 甲己→丙(2), 乙庚→戊(4), 丙辛→庚(6), 丁壬→壬(8), 戊癸→甲(0)
function getYinMonthStem(yearStem: number): number {
  return (2 * ((yearStem % 5) + 1)) % 10;
}

// 根据年干和地支，求该宫的天干
function getPalaceStem(yearStem: number, branch: number): number {
  const yinStem = getYinMonthStem(yearStem); // 寅(2)的天干
  return (yinStem + ((branch - 2 + 12) % 12)) % 10;
}

// ─── 命宫 / 身宫 ─────────────────────────────────────────────
export function getMingGongBranch(lunarMonth: number, hourBranch: number): number {
  // 以寅(2)起正月, 逆数生时到命宫
  return ((2 + lunarMonth - 1 - hourBranch) % 12 + 12) % 12;
}

export function getShenGongBranch(lunarMonth: number, hourBranch: number): number {
  return (2 + lunarMonth - 1 + hourBranch) % 12;
}

// ─── 五行局 ──────────────────────────────────────────────────
export function getWuxingJu(yearStem: number, mingGongBranch: number): number {
  const stem = getPalaceStem(yearStem, mingGongBranch);
  const branch = mingGongBranch;
  const idx = sexagenaryIndex(stem, branch);
  const pairIdx = Math.floor(idx / 2);
  const element = NAYIN_ELEMENTS[pairIdx];
  return ELEMENT_TO_JU[element];
}

// ─── 紫微星位置 ──────────────────────────────────────────────
export function getZiweiPosition(lunarDay: number, ju: number): number {
  const position = ZIWEI_POSITION_TABLE[ju]?.[lunarDay - 1];
  if (position === undefined) {
    throw new Error('五行局须为2至6，农历生日须为1至30');
  }
  return position;
}

// ─── 十四主星位置 ────────────────────────────────────────────
export function getMainStarPositions(ziweiPos: number): Record<string, number> {
  const positions = MAIN_STAR_TABLE[ziweiPos];
  if (!positions) throw new Error('紫微星位置无效');
  return { ...positions };
}

// ─── 辅星位置 ────────────────────────────────────────────────
export function getSupportingStarPositions(
  lunarMonth: number,
  hourBranch: number,
  yearStem: number,
  yearBranch: number
): Record<string, number> {
  // 文昌、文曲按本生时支查表11。
  const wenChang = (10 - hourBranch + 12) % 12;
  const wenQu = (4 + hourBranch) % 12;

  // 左辅: 从辰起正月, 顺数
  const zuoFu = (4 + lunarMonth - 1) % 12;

  // 右弼: 从戌起正月, 逆数
  const youBi = ((10 - (lunarMonth - 1)) % 12 + 12) % 12;

  // 天魁天钺
  const [tiankui, tianyue] = TIANKUI_TABLE[yearStem] ?? [1, 7];

  // 禄存
  const lucun = LUCUN_TABLE[yearStem] ?? 2;

  // 天马
  const tianma = TIANMA_TABLE[yearBranch] ?? 2;

  // 擎羊、陀罗分别在禄存前、后一宫（教材表14）。
  const qingYang = (lucun + 1) % 12;
  const tuoLuo = (lucun + 11) % 12;

  // 地空: 从亥起子时, 逆数生时
  const diKong = ((11 - hourBranch) % 12 + 12) % 12;

  // 地劫: 从亥起子时, 顺数生时
  const diJie = (11 + hourBranch) % 12;

  const yearBranchGroup = ['寅午戌', '申子辰', '巳酉丑', '亥卯未'].find(
    (group) => group.includes(BRANCHES[yearBranch])
  );
  const maleficRows = yearBranchGroup ? MALEFIC_STAR_TABLE[yearBranchGroup] : undefined;
  const huoXing = maleficRows?.['火星']?.[hourBranch];
  const lingXing = maleficRows?.['铃星']?.[hourBranch];
  if (huoXing === undefined || lingXing === undefined) {
    throw new Error('生年支或生时支无效');
  }

  return {
    '文昌': wenChang,
    '文曲': wenQu,
    '左辅': zuoFu,
    '右弼': youBi,
    '天魁': tiankui,
    '天钺': tianyue,
    '禄存': lucun,
    '天马': tianma,
    '擎羊': qingYang,
    '陀罗': tuoLuo,
    '地空': diKong,
    '地劫': diJie,
    '火星': huoXing,
    '铃星': lingXing,
  };
}

// ─── 月系杂曜 ────────────────────────────────────────────────
// 教材书页15《安月系诸星表》：按本生月安之，闰月生人作下月论。
// 传入的 month 须与 generateChart 的 effectiveMonth（闰月已作下月）一致。
export function getMonthStarPositions(lunarMonth: number): Record<string, number> {
  if (!Number.isInteger(lunarMonth) || lunarMonth < 1 || lunarMonth > 12) {
    throw new Error('农历月份须为1至12');
  }
  return Object.fromEntries(
    MONTH_STAR_NAMES.map((star) => [star, MONTH_STAR_TABLE[star][lunarMonth - 1]])
  );
}

// ─── 日系杂曜 ────────────────────────────────────────────────
// 教材书页15《安日系诸星表》：三台从【左辅】上起初一，顺行数到本日；
// 八座从【右弼】上起初一，逆行数到本日；恩光、天贵分别从【文昌】【文曲】
// 上起初一，顺行数到本日再退后一步。传入的 supportingStars 必须是
// getSupportingStarPositions 的返回值，以复用同一套锚点。
export function getDayStarPositions(
  lunarDay: number,
  supportingStars: Record<string, number>,
): Record<string, number> {
  if (!Number.isInteger(lunarDay) || lunarDay < 1 || lunarDay > 30) {
    throw new Error('农历生日须为1至30');
  }
  const anchors = ['左辅', '右弼', '文昌', '文曲'] as const;
  for (const anchor of anchors) {
    if (supportingStars[anchor] === undefined) {
      throw new Error(`缺少日系杂曜锚点：${anchor}`);
    }
  }

  const steps = lunarDay - 1;
  const forward = (start: number, count: number) => (start + count) % 12;
  const backward = (start: number, count: number) => ((start - count) % 12 + 12) % 12;

  return {
    '三台': forward(supportingStars['左辅'], steps),
    '八座': backward(supportingStars['右弼'], steps),
    // 数到本日后再退后一步
    '恩光': backward(forward(supportingStars['文昌'], steps), 1),
    '天贵': backward(forward(supportingStars['文曲'], steps), 1),
  };
}

// ─── 时系杂曜 ────────────────────────────────────────────────
// 教材书页14《安时系诸星表》：台辅、封诰均按本生时支直接查表。
export function getTimeStarPositions(hourBranch: number): Record<string, number> {
  if (!Number.isInteger(hourBranch) || hourBranch < 0 || hourBranch > 11) {
    throw new Error('生时支须为0至11');
  }
  return Object.fromEntries(
    TIME_STAR_NAMES.map((star) => [star, TIME_STAR_TABLE[star][hourBranch]])
  );
}

// ─── 干系杂曜 ────────────────────────────────────────────────
// 教材书页15《安干系诸星表》：天官、天福、天厨按本生年干直接查表。
export function getStemStarPositions(yearStem: number): Record<string, number> {
  if (!Number.isInteger(yearStem) || yearStem < 0 || yearStem > 9) {
    throw new Error('生年干须为0至9');
  }
  return Object.fromEntries(
    STEM_STAR_NAMES.map((star) => [star, STEM_STAR_TABLE[star][yearStem]])
  );
}

// ─── 支系杂曜A ──────────────────────────────────────────────
// 教材书页16《安支系诸星表》：红鸾、天喜、孤辰、寡宿、解神、天哭、天虚，
// 均按本生年支直接查表，不涉及时辰。
export function getBranchStarAPositions(yearBranch: number): Record<string, number> {
  if (!Number.isInteger(yearBranch) || yearBranch < 0 || yearBranch > 11) {
    throw new Error('生年支须为0至11');
  }
  return Object.fromEntries(
    BRANCH_STAR_A_NAMES.map((star) => [star, BRANCH_STAR_A_TABLE[star][yearBranch]])
  );
}

// ─── 支系杂曜B ──────────────────────────────────────────────
// 教材书页16《安支系诸星表》：龙池、凤阁、蜚廉、破碎、天空、月德直接按
// 本生年支查表。天才以命宫起子、顺数至本生年支；天寿以身宫起子、
// 顺数至本生年支。两者均为所在宫的地支索引。
export function getBranchStarBPositions(
  yearBranch: number,
  mingGongBranch: number,
  shenGongBranch: number,
): Record<string, number> {
  if (!Number.isInteger(yearBranch) || yearBranch < 0 || yearBranch > 11) {
    throw new Error('生年支须为0至11');
  }
  if (!Number.isInteger(mingGongBranch) || mingGongBranch < 0 || mingGongBranch > 11) {
    throw new Error('命宫须为0至11');
  }
  if (!Number.isInteger(shenGongBranch) || shenGongBranch < 0 || shenGongBranch > 11) {
    throw new Error('身宫须为0至11');
  }
  return {
    ...Object.fromEntries(
      BRANCH_STAR_B_DIRECT_NAMES.map(
        (star) => [star, BRANCH_STAR_B_DIRECT_TABLE[star][yearBranch]],
      ),
    ),
    '天才': (mingGongBranch + yearBranch) % 12,
    '天寿': (shenGongBranch + yearBranch) % 12,
  };
}

// ─── 大限 ────────────────────────────────────────────────────
export function getDaXians(
  yearStem: number,
  gender: 'male' | 'female',
  mingGongBranch: number,
  wuxingJu: number,
  palaceNames: string[] | Record<number, string>
): DaXian[] {
  // 阳年男/阴年女: 顺行; 阴年男/阳年女: 逆行
  const isYangYear = yearStem % 2 === 0;
  const isForward = (isYangYear && gender === 'male') || (!isYangYear && gender === 'female');
  const direction = isForward ? 1 : -1;

  const daXians: DaXian[] = [];
  for (let i = 0; i < 12; i++) {
    const startAge = wuxingJu + i * 10;
    const endAge = startAge + 9;
    const palaceBranch = ((mingGongBranch + direction * i) % 12 + 12) % 12;
    const palaceName = palaceNames[palaceBranch];
    daXians.push({ startAge, endAge, palaceBranch, palaceName });
  }
  return daXians;
}

// ─── 宫名分配 ────────────────────────────────────────────────
// 命宫分配到 mingGongBranch，然后逆时针: 兄弟, 夫妻, ...
export function getPalaceNames(mingGongBranch: number): Record<number, string> {
  const names: Record<number, string> = {};
  for (let i = 0; i < 12; i++) {
    const branch = (mingGongBranch - i + 12) % 12;
    names[branch] = PALACE_NAMES_ORDER[i];
  }
  return names;
}

// ─── 长生十二神 ──────────────────────────────────────────────
// 教材书页16《安五行长生十二星表》：按命宫五行局取长生起点，
// 阳男阴女顺行、阴男阳女逆行，依十二神顺序排满十二宫。
// 阳年男/阴年女 → 顺行组；阴年男/阳年女 → 逆行组（年干甲丙戊庚壬为阳）。
export function getChangShengByBranch(
  yearStem: number,
  gender: 'male' | 'female',
  wuxingJu: number
): Record<number, string> {
  const rule = CHANG_SHENG_TABLE[wuxingJu];
  if (!rule) throw new Error('五行局须为2至6');

  const isYangYear = yearStem % 2 === 0;
  const isForward = (isYangYear && gender === 'male') || (!isYangYear && gender === 'female');
  const { start, direction } = isForward ? rule.yangNanYinNv : rule.yinNanYangNv;

  const result: Record<number, string> = {};
  for (let i = 0; i < 12; i++) {
    const branch = ((start + direction * i) % 12 + 12) % 12;
    result[branch] = CHANG_SHENG_NAMES[i];
  }
  return result;
}

// ─── 当前虚岁 / 大限 ────────────────────────────────────────
/** 按当日农历年与出生农历年计算虚岁，不依赖宿主机当前日期。 */
export function getCurrentAge(birthLunarYear: number, now: Date): number {
  const today = Solar.fromYmd(now.getFullYear(), now.getMonth() + 1, now.getDate());
  return today.getLunar().getYear() - birthLunarYear + 1;
}

export function getCurrentDaXianIndex(currentAge: number, daXians: DaXian[]): number {
  // -1 为显式童限：未达首限岁数时不选中任何宫位。
  return daXians.findIndex(dx => currentAge >= dx.startAge && currentAge <= dx.endAge);
}

// ─── 完整命盘生成 ────────────────────────────────────────────
export function generateChart(birthInfo: BirthInfo): ZiweiChart {
  const { year, month, day, hour: hourBranch, gender } = birthInfo;

  // 1. 农历信息
  const lunarInfo = getLunarInfo(year, month, day);
  const { lunarMonth, lunarDay, yearStem, yearBranch, isLeapMonth } = lunarInfo;
  // 金标准闰月作下月论；原农历月和闰月标志仍原样保留在输出中。
  if (isLeapMonth && lunarMonth === 12) {
    throw new Error('闰十二月跨年口径尚无教材依据，暂不能排盘');
  }
  const effectiveMonth = isLeapMonth ? lunarMonth + 1 : lunarMonth;

  // 2. 命宫 / 身宫
  const mingGongBranch = getMingGongBranch(effectiveMonth, hourBranch);
  const shenGongBranch = getShenGongBranch(effectiveMonth, hourBranch);

  // 3. 五行局
  const wuxingJu = getWuxingJu(yearStem, mingGongBranch);
  const wuxingJuName = JU_NAMES[wuxingJu];

  // 4. 紫微星位置
  const ziweiPos = getZiweiPosition(lunarDay, wuxingJu);

  // 5. 十四主星
  const mainStars = getMainStarPositions(ziweiPos);

  // 6. 辅星
  const supportStars = getSupportingStarPositions(effectiveMonth, hourBranch, yearStem, yearBranch);

  // 7. 四化（本命年干四化）
  const siHua = SI_HUA_TABLE[yearStem] ?? ['', '', '', ''];
  const siHuaMap: Record<string, '禄' | '权' | '科' | '忌'> = {
    [siHua[0]]: '禄',
    [siHua[1]]: '权',
    [siHua[2]]: '科',
    [siHua[3]]: '忌',
  };

  // 8. 宫名分配
  const palaceNameMap = getPalaceNames(mingGongBranch);

  // 9. 大限
  const daXians = getDaXians(yearStem, gender, mingGongBranch, wuxingJu, palaceNameMap);

  // 10. 当前虚岁和大限（按斗数农历生年，不按周岁）
  const currentAge = getCurrentAge(lunarInfo.lunarYear, new Date());
  const currentDaXianIndex = getCurrentDaXianIndex(currentAge, daXians);

  // 10b. 长生十二神（按五行局与阴阳男女，教材书页16）
  const changShengByBranch = getChangShengByBranch(yearStem, gender, wuxingJu);

  // 11. 月系杂曜（天刑、天姚、天巫、天月、阴煞），闰月与命宫同用 effectiveMonth。
  const monthStars = getMonthStarPositions(effectiveMonth);

  // 11b. 日系杂曜（三台、八座、恩光、天贵），复用上面的辅星锚点。
  const dayStars = getDayStarPositions(lunarDay, supportStars);

  // 11c. 时系杂曜（台辅、封诰），按本生时支安星。
  const timeStars = getTimeStarPositions(hourBranch);

  // 11d. 干系杂曜（天官、天福、天厨），按本生年干安星。
  const stemStars = getStemStarPositions(yearStem);

  // 11e. 支系杂曜A（红鸾、天喜、孤辰、寡宿、解神、天哭、天虚），按本生年支安星。
  const branchStarsA = getBranchStarAPositions(yearBranch);

  // 11f. 支系杂曜B（龙池、凤阁、蜚廉、破碎、天空、月德、天才、天寿）。
  const branchStarsB = getBranchStarBPositions(yearBranch, mingGongBranch, shenGongBranch);

  // 12. 组装十二宫
  const palaces: Palace[] = [];
  for (let b = 0; b < 12; b++) {
    const stars: Star[] = [];

    // 主星
    for (const [name, pos] of Object.entries(mainStars)) {
      if (pos === b) {
        const brightness = getStarBrightness(name, b);
        const siHuaVal = siHuaMap[name];
        stars.push({
          name,
          type: 'major',
          ...(brightness ?? {}),
          siHua: siHuaVal,
        });
      }
    }

    // 辅星
    const supportStarTypes: Record<string, Star['type']> = {
      '文昌': 'lucky', '文曲': 'lucky', '左辅': 'lucky', '右弼': 'lucky',
      '天魁': 'lucky', '天钺': 'lucky', '禄存': 'lucky', '天马': 'lucky',
      '地空': 'sha', '地劫': 'sha', '火星': 'sha', '铃星': 'sha',
      '擎羊': 'sha', '陀罗': 'sha',
    };
    for (const [name, pos] of Object.entries(supportStars)) {
      if (pos === b) {
        const siHuaVal = siHuaMap[name];
        const brightness = getStarBrightness(name, b);
        stars.push({
          name,
          type: supportStarTypes[name] ?? 'minor',
          ...(brightness ?? {}),
          siHua: siHuaVal,
        });
      }
    }

    // 月系杂曜
    for (const [name, pos] of Object.entries(monthStars)) {
      if (pos === b) {
        stars.push({ name, type: 'minor' });
      }
    }

    // 日系杂曜
    for (const [name, pos] of Object.entries(dayStars)) {
      if (pos === b) {
        stars.push({ name, type: 'minor' });
      }
    }

    // 时系杂曜
    for (const [name, pos] of Object.entries(timeStars)) {
      if (pos === b) {
        stars.push({ name, type: 'minor' });
      }
    }

    // 干系杂曜
    for (const [name, pos] of Object.entries(stemStars)) {
      if (pos === b) {
        stars.push({ name, type: 'minor' });
      }
    }

    // 支系杂曜A
    for (const [name, pos] of Object.entries(branchStarsA)) {
      if (pos === b) {
        stars.push({ name, type: 'minor' });
      }
    }

    // 支系杂曜B
    for (const [name, pos] of Object.entries(branchStarsB)) {
      if (pos === b) {
        stars.push({ name, type: 'minor' });
      }
    }

    const daXianEntry = daXians.find((dx) => dx.palaceBranch === b);

    palaces.push({
      branch: b,
      stem: getPalaceStem(yearStem, b),
      name: palaceNameMap[b] ?? '',
      stars,
      daXianAge: daXianEntry ? [daXianEntry.startAge, daXianEntry.endAge] : undefined,
      changSheng: changShengByBranch[b],
      isCurrentDaXian: daXianEntry ? daXians.indexOf(daXianEntry) === currentDaXianIndex : false,
      isMingGong: b === mingGongBranch,
      isShenGong: b === shenGongBranch,
    });
  }

  return {
    // 晚子时仅影响时柱时干，日柱与农历日仍按出生当日，绝不把农历日推进一天。
    birthInfo: { ...birthInfo, isLateZi: birthInfo.isLateZi === true },
    lunarInfo,
    mingGongBranch,
    shenGongBranch,
    wuxingJu,
    wuxingJuName,
    ziweiPos,
    palaces,
    daXians,
    currentAge,
    currentDaXianIndex,
  };
}
