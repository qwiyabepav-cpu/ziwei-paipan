import { Solar } from 'lunar-javascript';
import { BRANCHES, STEMS } from './constants';
import type { ZiweiChart } from './types';

export type TimeView = 'mingpan' | 'daxian' | 'liunian' | 'liuyue' | 'liuri' | 'liushi';

export interface TransitInput {
  view?: TimeView;
  year?: number;         // 流年/流月视图下的目标年份（如 2026）
  lunarMonth?: number;   // 流月视图下的农历月份（1–12）
  solarDate?: string;    // 流日/流时视图下的公历日期（YYYY-MM-DD）
  hourBranch?: number;   // 流时视图下的时辰地支（0–11）
}

export interface TransitInfo {
  view: TimeView;
  solarDate: string;
  lunarYear: number;
  lunarMonth: number;
  isLeapMonth: boolean;
  effectiveLunarMonth: number;
  lunarDay: number;
  lunarDateLabel: string;
  yearStem: number;
  yearBranch: number;
  dayStem: number;
  dayBranch: number;
  hourBranch: number;
  hourStem: number;
  ziYearDouJunBranch: number;  // 子年斗君（本命斗君）
  annualDouJunBranch: number;  // 当年斗君（= 当年流月正月）
  liuNianBranch: number;       // 流年命宫（年支）
  liuYueBranch: number;        // 流月命宫
  liuRiBranch: number;         // 流日命宫
  liuShiBranch: number;        // 流时命宫
}

const LUNAR_MONTH_NAMES = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const CN_DIGITS = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

export function formatLunarDay(day: number): string {
  if (day <= 10) return `初${CN_DIGITS[day]}`;
  if (day < 20) return `十${CN_DIGITS[day - 10]}`;
  if (day === 20) return '二十';
  if (day < 30) return `廿${CN_DIGITS[day - 20]}`;
  return '三十';
}

export function formatLunarMonth(month: number, isLeapMonth = false): string {
  const name = LUNAR_MONTH_NAMES[(month - 1 + 12) % 12] ?? String(month);
  return `${isLeapMonth ? '闰' : ''}${name}月`;
}

/** 获取本命盘有效生月（闰月作下月论，与 algorithm.ts 一致）。 */
export function getEffectiveBirthMonth(chart: ZiweiChart): number {
  const { lunarMonth, isLeapMonth } = chart.lunarInfo;
  return isLeapMonth ? Math.min(12, lunarMonth + 1) : lunarMonth;
}

/**
 * 子年斗君（本命斗君）：子宫起正月逆寻生月，再起子时顺数生时。
 * 与《紫微斗数全书》安命宫满足对称恒等式：(命宫 + 子年斗君) mod 12 === 2。
 */
export function getZiYearDouJunBranch(effectiveBirthMonth: number, birthHourBranch: number): number {
  return mod12(birthHourBranch - (effectiveBirthMonth - 1));
}

/**
 * 流年斗君（即流年正月）：太岁宫起正月逆寻生月，再起子时顺数生时。
 * D(Y) = (Y - (M - 1) + H) mod 12
 */
export function getAnnualDouJunBranch(
  yearBranch: number,
  effectiveBirthMonth: number,
  birthHourBranch: number,
): number {
  return mod12(yearBranch - (effectiveBirthMonth - 1) + birthHourBranch);
}

/** 流月命宫：从流年斗君起正月，顺行逐月。 */
export function getLiuYueBranch(annualDouJunBranch: number, effectiveLunarMonth: number): number {
  return mod12(annualDouJunBranch + (effectiveLunarMonth - 1));
}

/** 流日命宫（依《全集》安流年斗君法）：在流月宫起初一，顺行逐日（1/13/25 同宫）。 */
export function getLiuRiBranch(liuYueBranch: number, lunarDay: number): number {
  return mod12(liuYueBranch + (lunarDay - 1));
}

/** 流时命宫（依《全集》安流年斗君法）：在流日宫起子时，顺行逐时。 */
export function getLiuShiBranch(liuRiBranch: number, hourBranch: number): number {
  return mod12(liuRiBranch + hourBranch);
}

/** 五鼠遁：由日干(0–9)与时支(0–11)推算时干(0–9)。 */
export function getHourStem(dayStem: number, hourBranch: number): number {
  return ((dayStem % 5) * 2 + hourBranch) % 10;
}

/** 获取当天公历日期字符串 YYYY-MM-DD（使用本地日历日）。 */
export function getTodaySolarDateString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 24 小时整点换算地支索引 (0=子..11=亥)。 */
export function clockHourToBranch(clockHour: number): number {
  const h = ((Math.floor(clockHour) % 24) + 24) % 24;
  return h === 23 || h === 0 ? 0 : Math.floor((h + 1) / 2);
}

function parseValidSolarDate(dateStr?: string): { y: number; m: number; d: number; iso: string } {
  if (dateStr) {
    const match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12) {
        const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        if (d >= 1 && d <= maxDay) {
          return {
            y,
            m,
            d,
            iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
          };
        }
      }
    }
  }
  const fallback = getTodaySolarDateString();
  const [fy, fm, fd] = fallback.split('-').map(Number);
  return { y: fy, m: fm, d: fd, iso: fallback };
}

/**
 * 计算当前时间视图下的斗君、流年、流月、流日、流时命宫与对应干支。
 */
export function computeTransitInfo(chart: ZiweiChart, input?: TransitInput): TransitInfo {
  const view: TimeView = input?.view ?? 'mingpan';
  const now = new Date();
  const parsedDate = parseValidSolarDate(input?.solarDate);
  const solar = Solar.fromYmd(parsedDate.y, parsedDate.m, parsedDate.d);
  const lunar = solar.getLunar();

  const dateLunarYear = lunar.getYear();
  const dateRawMonth = lunar.getMonth();
  const dateLunarMonth = Math.abs(dateRawMonth);
  const dateIsLeap = dateRawMonth < 0;
  const dateLunarDay = lunar.getDay();

  const dateYearStem = Math.max(0, STEMS.indexOf(lunar.getYearGan()));
  const dateYearBranch = Math.max(0, BRANCHES.indexOf(lunar.getYearZhi()));
  const dayStem = Math.max(0, STEMS.indexOf(lunar.getDayGan()));
  const dayBranch = Math.max(0, BRANCHES.indexOf(lunar.getDayZhi()));

  const rawHour = input?.hourBranch;
  const hourBranch =
    typeof rawHour === 'number' && Number.isInteger(rawHour) && rawHour >= 0 && rawHour <= 11
      ? rawHour
      : clockHourToBranch(now.getHours());
  const hourStem = getHourStem(dayStem, hourBranch);

  const useSolarCalendar = view === 'liuri' || view === 'liushi';

  const targetYear = useSolarCalendar ? dateLunarYear : (input?.year ?? now.getFullYear());
  const yearStem = useSolarCalendar ? dateYearStem : (((targetYear - 4) % 10) + 10) % 10;
  const yearBranch = useSolarCalendar ? dateYearBranch : (((targetYear - 4) % 12) + 12) % 12;

  const lunarMonth = useSolarCalendar
    ? dateLunarMonth
    : Math.max(1, Math.min(12, input?.lunarMonth ?? (now.getMonth() + 1)));
  const isLeapMonth = useSolarCalendar ? dateIsLeap : false;
  const effectiveLunarMonth = isLeapMonth ? Math.min(12, lunarMonth + 1) : lunarMonth;
  const lunarDay = dateLunarDay;

  const effectiveBirthMonth = getEffectiveBirthMonth(chart);
  const birthHourBranch = chart.birthInfo.hour;

  const ziYearDouJunBranch = getZiYearDouJunBranch(effectiveBirthMonth, birthHourBranch);
  const annualDouJunBranch = getAnnualDouJunBranch(yearBranch, effectiveBirthMonth, birthHourBranch);
  const liuNianBranch = yearBranch;
  const liuYueBranch = getLiuYueBranch(annualDouJunBranch, effectiveLunarMonth);
  const liuRiBranch = getLiuRiBranch(liuYueBranch, lunarDay);
  const liuShiBranch = getLiuShiBranch(liuRiBranch, hourBranch);

  const lunarDateLabel = `${STEMS[yearStem]}${BRANCHES[yearBranch]}年${formatLunarMonth(
    lunarMonth,
    isLeapMonth,
  )}${formatLunarDay(lunarDay)}`;

  return {
    view,
    solarDate: parsedDate.iso,
    lunarYear: targetYear,
    lunarMonth,
    isLeapMonth,
    effectiveLunarMonth,
    lunarDay,
    lunarDateLabel,
    yearStem,
    yearBranch,
    dayStem,
    dayBranch,
    hourBranch,
    hourStem,
    ziYearDouJunBranch,
    annualDouJunBranch,
    liuNianBranch,
    liuYueBranch,
    liuRiBranch,
    liuShiBranch,
  };
}
