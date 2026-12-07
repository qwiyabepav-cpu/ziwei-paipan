#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { retrieveDynamicLibrarySnippets, type LibraryDbAdapter } from '../lib/server/library';
import { formatAtomicRulesForPrompt, matchAtomicRules } from '../lib/ziwei/atomic-rules';
import { assertValidSolarDate, generateChart } from '../lib/ziwei/algorithm';
import {
  inferBirthHours,
  type AppearanceTrait,
  type BirthHourInferenceInput,
  type CareerTrait,
  type FamilyTrait,
  type PersonalityTrait,
} from '../lib/ziwei/birth-hour-finder';
import { PROVINCES } from '../lib/ziwei/cities';
import { BRANCHES, SHICHEN, SI_HUA_TABLE, STEMS } from '../lib/ziwei/constants';
import { buildChartContext, type ChartViewMode } from '../lib/ziwei/context';
import {
  analyzeChartDeep,
  buildMultiYearTransitTimeline,
  formatMasterDiagnosis,
} from '../lib/ziwei/inference-engine';
import { formatKnowledgeForPrompt, retrieveKnowledge } from '../lib/ziwei/knowledge';
import { detectPatterns } from '../lib/ziwei/patterns';
import {
  castJinQianGua,
  castXiaoLiuRen,
  formatJinQianGuaText,
  formatXiaoLiuRenText,
} from '../lib/ziwei/divination';
import { auditReadingDraft } from '../lib/ziwei/redteam-audit';
import {
  analyzeSancai,
  buildSancaiContext,
  type Direction8,
  type Direction9,
  type HairWhorlType,
  type LivingArrangement,
  type MaritalStatus,
  type SancaiInput,
  type TrigramKey,
} from '../lib/ziwei/sancai';
import {
  formatSancaiKnowledgeForPrompt,
  retrieveSancaiKnowledge,
} from '../lib/ziwei/sancai-knowledge';
import { evaluateStarSystems } from '../lib/ziwei/star-systems';
import {
  analyzeSynastry,
  formatSynastryDiagnosis,
  type SynastryRelation,
} from '../lib/ziwei/synastry';
import { computeTransitInfo, formatLunarMonth, type TimeView } from '../lib/ziwei/transit';
import type { BirthInfo, Palace, Star, ZiweiChart } from '../lib/ziwei/types';

// 依《天机道终稿》书页15 命主/身主表
const MING_ZHU_BY_BRANCH = [
  '贪狼', '巨门', '禄存', '文曲', '廉贞', '武曲',
  '破军', '武曲', '廉贞', '文曲', '禄存', '巨门',
] as const;

const SHEN_ZHU_BY_YEAR_BRANCH = [
  '火星', '天相', '天梁', '天同', '文昌', '天机',
  '火星', '天相', '天梁', '天同', '文昌', '天机',
] as const;

const SI_HUA_NAMES = ['禄', '权', '科', '忌'] as const;

type ParsedArgs = {
  flags: Record<string, string | boolean>;
  positional: string[];
};

function parseCliArgs(argv: string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (token === '-h') {
      flags.help = true;
      continue;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const val = token.slice(eqIdx + 1);
        flags[key] = val;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
      continue;
    }
    positional.push(token);
  }
  return { flags, positional };
}

function getStrFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === 'string' ? val : undefined;
}

function getBoolFlag(flags: Record<string, string | boolean>, key: string): boolean {
  return flags[key] === true || flags[key] === 'true';
}

function parseIntFlag(flags: Record<string, string | boolean>, key: string): number | undefined {
  const raw = getStrFlag(flags, key);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new Error(`参数 --${key} 须为整数，收到: ${raw}`);
  }
  return n;
}

function parseSolarDateStr(dateStr: string): { year: number; month: number; day: number } {
  const m = dateStr.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) {
    throw new Error(`出生日期格式须为 YYYY-MM-DD，收到: ${dateStr}`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  assertValidSolarDate(year, month, day);
  return { year, month, day };
}

function parseHourBranch(raw: string): number {
  const cleaned = raw.trim().replace(/时$/, '');
  const branchIdx = BRANCHES.indexOf(cleaned);
  if (branchIdx !== -1) return branchIdx;
  if (/^\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    if (n >= 0 && n <= 11) return n;
  }
  throw new Error(`无效时辰 "${raw}"：请传 0..11 或 子..亥`);
}

function parseGender(raw: string): 'male' | 'female' {
  const v = raw.trim().toLowerCase();
  if (v === 'male' || v === 'm' || v === '男') return 'male';
  if (v === 'female' || v === 'f' || v === '女') return 'female';
  throw new Error(`无效性别 "${raw}"：请传 male|female 或 男|女`);
}

function lookupCity(cityInput?: string): { province?: string; city?: string; longitude?: number } {
  if (!cityInput?.trim()) return {};
  const q = cityInput.trim().replace(/市$/, '');
  for (const prov of PROVINCES) {
    for (const c of prov.cities) {
      if (c.name === q || c.name === cityInput.trim()) {
        return { province: prov.name, city: c.name, longitude: c.longitude };
      }
    }
  }
  return { city: cityInput.trim() };
}

function parseBirthInfoFromFlags(
  flags: Record<string, string | boolean>,
  prefix = ''
): BirthInfo {
  const birthKey = prefix ? `${prefix}-birth` : 'birth';
  const hourKey = prefix ? `${prefix}-hour` : 'hour';
  const genderKey = prefix ? `${prefix}-gender` : 'gender';
  const lateZiKey = prefix ? `${prefix}-late-zi` : 'late-zi';
  const nameKey = prefix ? `${prefix}-name` : 'name';
  const cityKey = prefix ? `${prefix}-city` : 'city';

  const birthStr = getStrFlag(flags, birthKey);
  const hourStr = getStrFlag(flags, hourKey);
  const genderStr = getStrFlag(flags, genderKey);
  if (!birthStr) throw new Error(`缺少必填参数 --${birthKey} YYYY-MM-DD`);
  if (hourStr === undefined) throw new Error(`缺少必填参数 --${hourKey} <0..11|子..亥>`);
  if (!genderStr) throw new Error(`缺少必填参数 --${genderKey} male|female`);

  const { year, month, day } = parseSolarDateStr(birthStr);
  const hour = parseHourBranch(hourStr);
  const gender = parseGender(genderStr);
  const isLateZi = getBoolFlag(flags, lateZiKey);
  const name = getStrFlag(flags, nameKey);
  const loc = lookupCity(getStrFlag(flags, cityKey));

  return {
    year,
    month,
    day,
    hour,
    gender,
    isLateZi,
    ...(name ? { name } : {}),
    ...loc,
  };
}

function parseTimeView(raw?: string, fallback: TimeView = 'mingpan'): TimeView {
  if (!raw) return fallback;
  const v = raw.trim().toLowerCase();
  if (v === 'mingpan' || v === 'daxian' || v === 'liunian' || v === 'liuyue' || v === 'liuri' || v === 'liushi') {
    return v;
  }
  throw new Error(`无效视图 "${raw}"：可选 mingpan|daxian|liunian|liuyue|liuri|liushi`);
}

function parseDirection9(raw?: string): Direction9 | undefined {
  if (!raw) return undefined;
  const norm = raw.trim().toUpperCase();
  const directSet = new Set<Direction9>(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'CENTER']);
  if (directSet.has(norm as Direction9)) return norm as Direction9;
  const cnMap: Record<string, Direction9> = {
    北: 'N', 正北: 'N', 坎: 'N',
    东北: 'NE', 艮: 'NE',
    东: 'E', 正东: 'E', 震: 'E',
    东南: 'SE', 巽: 'SE',
    南: 'S', 正南: 'S', 离: 'S',
    西南: 'SW', 坤: 'SW',
    西: 'W', 正西: 'W', 兑: 'W',
    西北: 'NW', 乾: 'NW',
    中: 'CENTER', 中宫: 'CENTER', 中央: 'CENTER',
  };
  const hit = cnMap[raw.trim()];
  if (!hit) throw new Error(`无效方位 "${raw}"：请传 N|NE|E|SE|S|SW|W|NW|CENTER 或 正北/东北/正东...`);
  return hit;
}

function parseDirection8(raw?: string): Direction8 | undefined {
  const d = parseDirection9(raw);
  if (!d) return undefined;
  if (d === 'CENTER') throw new Error(`朝向不能为 CENTER`);
  return d;
}

function parseHairWhorl(raw?: string): HairWhorlType | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'center_left' || v === 'right' || v === 'double') return v;
  if (/居中|偏左|左/.test(raw)) return 'center_left';
  if (/偏右|右/.test(raw)) return 'right';
  if (/双|多/.test(raw)) return 'double';
  throw new Error(`无效发旋参数 "${raw}"：可选 center_left|right|double`);
}

function getMingShenZhu(chart: ZiweiChart): { mingZhu: string; shenZhu: string } {
  return {
    mingZhu: MING_ZHU_BY_BRANCH[chart.mingGongBranch] ?? '—',
    shenZhu: SHEN_ZHU_BY_YEAR_BRANCH[chart.lunarInfo.yearBranch] ?? '—',
  };
}

function formatNatalSiHuaCompact(chart: ZiweiChart): string {
  const table = SI_HUA_TABLE[chart.lunarInfo.yearStem];
  if (!table) return '—';
  return table.map((star, idx) => `${SI_HUA_NAMES[idx]}:${star}`).join(' ');
}

// ─── Exact CJK Display-Width Helpers ─────────────────────────────────────────
function isFullWidthCodePoint(cp: number): boolean {
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x3247) ||
    (cp >= 0x3250 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return true;
  }
  return false;
}

function charDisplayWidth(ch: string): number {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return 0;
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  // Combining marks
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0x200b && cp <= 0x200f)
  ) {
    return 0;
  }
  return isFullWidthCodePoint(cp) ? 2 : 1;
}

export function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    w += charDisplayWidth(ch);
  }
  return w;
}

export function truncateDisplay(text: string, maxCols: number): string {
  if (displayWidth(text) <= maxCols) return text;
  let out = '';
  let w = 0;
  for (const ch of text) {
    const cw = charDisplayWidth(ch);
    if (w + cw > Math.max(0, maxCols - 1)) {
      return out + '…';
    }
    out += ch;
    w += cw;
  }
  return out;
}

export function padEndDisplay(text: string, targetCols: number): string {
  const clipped = truncateDisplay(text, targetCols);
  const w = displayWidth(clipped);
  return clipped + ' '.repeat(Math.max(0, targetCols - w));
}

function centerDisplay(text: string, targetCols: number): string {
  const clipped = truncateDisplay(text, targetCols);
  const w = displayWidth(clipped);
  const totalPad = Math.max(0, targetCols - w);
  const left = Math.floor(totalPad / 2);
  const right = totalPad - left;
  return ' '.repeat(left) + clipped + ' '.repeat(right);
}

// ─── ASCII 4x4 Traditional Grid Renderer ─────────────────────────────────────
export function renderChartAscii(
  chart: ZiweiChart,
  opts?: {
    view?: TimeView;
    year?: number;
    lunarMonth?: number;
    solarDate?: string;
    hourBranch?: number;
    compact?: boolean;
  }
): string {
  const compact = Boolean(opts?.compact);
  const view = opts?.view ?? 'mingpan';
  const transit = computeTransitInfo(chart, {
    view,
    year: opts?.year,
    lunarMonth: opts?.lunarMonth,
    solarDate: opts?.solarDate,
    hourBranch: opts?.hourBranch,
  });

  const cellWidth = compact ? 18 : 30;
  const cellHeight = compact ? 5 : 7;
  const centerWidth = cellWidth * 2 + 1;

  const palaceByBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));

  // Overlay SiHua lookup
  const overlayMap = new Map<string, string>();
  const currentDx = chart.currentDaXianIndex >= 0 ? chart.daXians[chart.currentDaXianIndex] : undefined;
  let overlayPrefix = '';
  let overlayStem: number | undefined;
  if (view === 'daxian' && currentDx) {
    overlayStem = palaceByBranch.get(currentDx.palaceBranch)?.stem;
    overlayPrefix = '限';
  } else if (view === 'liunian' || view === 'liuyue') {
    overlayStem = transit.yearStem;
    overlayPrefix = '年';
  } else if (view === 'liuri') {
    overlayStem = transit.dayStem;
    overlayPrefix = '日';
  } else if (view === 'liushi') {
    overlayStem = transit.hourStem;
    overlayPrefix = '时';
  }
  if (overlayStem !== undefined) {
    const row = SI_HUA_TABLE[overlayStem];
    row?.forEach((starName, idx) => {
      overlayMap.set(starName, `${overlayPrefix}${SI_HUA_NAMES[idx]}`);
    });
  }

  const badgeByBranch = new Map<number, string[]>();
  const addBadge = (b: number, tag: string) => {
    const arr = badgeByBranch.get(b) ?? [];
    arr.push(tag);
    badgeByBranch.set(b, arr);
  };
  if (view === 'liunian') {
    addBadge(transit.liuNianBranch, '岁');
    addBadge(transit.annualDouJunBranch, '斗');
  } else if (view === 'liuyue') {
    addBadge(transit.liuNianBranch, '岁');
    addBadge(transit.annualDouJunBranch, '斗');
    addBadge(transit.liuYueBranch, '月');
  } else if (view === 'liuri') {
    addBadge(transit.liuYueBranch, '月');
    addBadge(transit.liuRiBranch, '日');
  } else if (view === 'liushi') {
    addBadge(transit.liuRiBranch, '日');
    addBadge(transit.liuShiBranch, '时');
  }

  const formatStar = (s: Star, withBright: boolean): string => {
    const b = withBright && s.brightnessRaw ? `(${s.brightnessRaw})` : '';
    const sh = s.siHua ? `[${s.siHua}]` : '';
    const ov = overlayMap.get(s.name);
    const ovStr = ov ? `<${ov}>` : '';
    return `${s.name}${b}${sh}${ovStr}`;
  };

  const renderCellLines = (branch: number): string[] => {
    const p = palaceByBranch.get(branch);
    if (!p) return Array.from({ length: cellHeight }, () => padEndDisplay('', cellWidth));

    const gz = `${STEMS[p.stem]}${BRANCHES[p.branch]}`;
    const tags: string[] = [];
    if (p.isMingGong) tags.push('命');
    if (p.isShenGong) tags.push('身');
    if (p.isCurrentDaXian) tags.push('限');
    const trBadges = badgeByBranch.get(branch) ?? [];
    for (const b of trBadges) tags.push(b);

    const tagStr = tags.length > 0 ? `[${tags.join('/')}]` : '';
    const line1 = `${p.name} ${gz} ${tagStr}`.trim();

    const majors = p.stars.filter(s => s.type === 'major').map(s => formatStar(s, true));
    const luckys = p.stars.filter(s => s.type === 'lucky').map(s => formatStar(s, !compact));
    const shas = p.stars.filter(s => s.type === 'sha').map(s => formatStar(s, !compact));
    const minors = p.stars.filter(s => s.type === 'minor').map(s => s.name);

    const daXianStr = p.daXianAge ? `${p.daXianAge[0]}-${p.daXianAge[1]}岁` : '';
    const footer = [p.changSheng ?? '', daXianStr].filter(Boolean).join(' ');

    if (compact) {
      const lines = [
        line1,
        majors.length > 0 ? majors.join(' ') : '(空宫)',
        luckys.length > 0 ? `吉:${luckys.join(' ')}` : '吉:-',
        shas.length > 0 ? `煞:${shas.join(' ')}` : '煞:-',
        footer,
      ];
      return lines.map(l => padEndDisplay(l, cellWidth));
    }

    const lines = [
      line1,
      `主:${majors.length > 0 ? majors.join(' ') : '空宫'}`,
      `吉:${luckys.length > 0 ? luckys.join(' ') : '无'}`,
      `煞:${shas.length > 0 ? shas.join(' ') : '无'}`,
      `杂:${minors.length > 0 ? minors.slice(0, 4).join(' ') : '无'}`,
      minors.length > 4 ? `  ${minors.slice(4, 8).join(' ')}` : '',
      footer,
    ];
    return lines.map(l => padEndDisplay(l, cellWidth));
  };

  // Build center panel lines spanning Rows 2 + Row 3 (2 * cellHeight + 1 lines tall)
  const totalCenterRows = cellHeight * 2 + 1;
  const { mingZhu, shenZhu } = getMingShenZhu(chart);
  const yinYang = chart.lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = chart.birthInfo.gender === 'male' ? '男' : '女';
  const siHuaStr = formatNatalSiHuaCompact(chart);
  const dxLabel = currentDx
    ? `${currentDx.startAge}-${currentDx.endAge}岁 ${currentDx.palaceName}`
    : `童限(首限${chart.daXians[0]?.startAge ?? '?'}岁起)`;

  const rawCenterLines: string[] = [
    chart.birthInfo.name ? `${chart.birthInfo.name} · 紫微斗数命盘` : '紫微斗数 · 天机道命盘',
    `${yinYang}${genderLabel} | ${STEMS[chart.lunarInfo.yearStem]}${BRANCHES[chart.lunarInfo.yearBranch]}年 | ${chart.wuxingJuName}`,
    `公历:${chart.birthInfo.year}-${String(chart.birthInfo.month).padStart(2, '0')}-${String(chart.birthInfo.day).padStart(2, '0')} ${BRANCHES[chart.birthInfo.hour]}时${chart.birthInfo.isLateZi ? '(晚子)' : ''}`,
    `农历:${chart.lunarInfo.lunarYear}年${chart.lunarInfo.isLeapMonth ? '闰' : ''}${chart.lunarInfo.lunarMonth}月${chart.lunarInfo.lunarDay}日`,
    `命宫:${BRANCHES[chart.mingGongBranch]} | 身宫:${BRANCHES[chart.shenGongBranch]} | 虚岁:${chart.currentAge}`,
    `命主:${mingZhu} | 身主:${shenZhu}`,
    `四化(${STEMS[chart.lunarInfo.yearStem]}): ${siHuaStr}`,
    `大限:${dxLabel}`,
  ];
  if (view !== 'mingpan') {
    rawCenterLines.push(
      `视图:${view} | 岁:${STEMS[transit.yearStem]}${BRANCHES[transit.yearBranch]} 斗:${BRANCHES[transit.annualDouJunBranch]} 月:${BRANCHES[transit.liuYueBranch]}`
    );
  }
  const patterns = detectPatterns(chart);
  if (patterns.length > 0 && !compact) {
    rawCenterLines.push(`格局:${patterns.slice(0, 3).map(p => p.name).join('、')}`);
  }

  const centerPadded: string[] = Array.from({ length: totalCenterRows }, () =>
    padEndDisplay('', centerWidth)
  );
  const startOffset = Math.max(0, Math.floor((totalCenterRows - rawCenterLines.length) / 2));
  for (let i = 0; i < rawCenterLines.length && startOffset + i < totalCenterRows; i++) {
    centerPadded[startOffset + i] = centerDisplay(rawCenterLines[i], centerWidth);
  }

  const hBar = '─'.repeat(cellWidth);
  const topBorder = `┌${hBar}┬${hBar}┬${hBar}┬${hBar}┐`;
  const sep12 = `├${hBar}┼${hBar}┴${hBar}┼${hBar}┤`;
  const sep34 = `├${hBar}┼${hBar}┬${hBar}┼${hBar}┤`;
  const bottomBorder = `└${hBar}┴${hBar}┴${hBar}┴${hBar}┘`;

  const out: string[] = [topBorder];

  // Row 1: 巳(5), 午(6), 未(7), 申(8)
  const r1 = [5, 6, 7, 8].map(renderCellLines);
  for (let i = 0; i < cellHeight; i++) {
    out.push(`│${r1[0][i]}│${r1[1][i]}│${r1[2][i]}│${r1[3][i]}│`);
  }
  out.push(sep12);

  // Row 2: 辰(4) | CENTER | 酉(9)
  const r2L = renderCellLines(4);
  const r2R = renderCellLines(9);
  for (let i = 0; i < cellHeight; i++) {
    out.push(`│${r2L[i]}│${centerPadded[i]}│${r2R[i]}│`);
  }

  // Row 2/3 separator on outer left/right cells, seamless inside center
  out.push(`├${hBar}┤${centerPadded[cellHeight]}├${hBar}┤`);

  // Row 3: 卯(3) | CENTER | 戌(10)
  const r3L = renderCellLines(3);
  const r3R = renderCellLines(10);
  for (let i = 0; i < cellHeight; i++) {
    out.push(`│${r3L[i]}│${centerPadded[cellHeight + 1 + i]}│${r3R[i]}│`);
  }

  out.push(sep34);

  // Row 4: 寅(2), 丑(1), 子(0), 亥(11)
  const r4 = [2, 1, 0, 11].map(renderCellLines);
  for (let i = 0; i < cellHeight; i++) {
    out.push(`│${r4[0][i]}│${r4[1][i]}│${r4[2][i]}│${r4[3][i]}│`);
  }
  out.push(bottomBorder);

  return out.join('\n');
}

// ─── Standalone Interactive Dark-Gold HTML Renderer ──────────────────────────
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderChartHtml(
  chart: ZiweiChart,
  opts?: { title?: string; view?: TimeView; year?: number }
): string {
  const view = opts?.view ?? 'mingpan';
  const diag = analyzeChartDeep(chart, { view, liunianYear: opts?.year });
  const patterns = detectPatterns(chart);
  const starSystems = evaluateStarSystems(chart);
  const { mingZhu, shenZhu } = getMingShenZhu(chart);
  const yinYang = chart.lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = chart.birthInfo.gender === 'male' ? '男' : '女';
  const currentDx = chart.currentDaXianIndex >= 0 ? chart.daXians[chart.currentDaXianIndex] : undefined;
  const pageTitle = opts?.title?.trim() || `${chart.birthInfo.name || '命主'} · 紫微斗数天机命盘`;

  const gridOrder: Array<{ branch: number; row: number; col: number }> = [
    { branch: 5, row: 1, col: 1 },
    { branch: 6, row: 1, col: 2 },
    { branch: 7, row: 1, col: 3 },
    { branch: 8, row: 1, col: 4 },
    { branch: 4, row: 2, col: 1 },
    { branch: 9, row: 2, col: 4 },
    { branch: 3, row: 3, col: 1 },
    { branch: 10, row: 3, col: 4 },
    { branch: 2, row: 4, col: 1 },
    { branch: 1, row: 4, col: 2 },
    { branch: 0, row: 4, col: 3 },
    { branch: 11, row: 4, col: 4 },
  ];

  const palaceByBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));

  const palaceCellsHtml = gridOrder
    .map(({ branch, row, col }) => {
      const p = palaceByBranch.get(branch)!;
      const gz = `${STEMS[p.stem]}${BRANCHES[p.branch]}`;
      const majors = p.stars.filter(s => s.type === 'major');
      const luckys = p.stars.filter(s => s.type === 'lucky');
      const shas = p.stars.filter(s => s.type === 'sha');
      const minors = p.stars.filter(s => s.type === 'minor');
      const dxStr = p.daXianAge ? `${p.daXianAge[0]}–${p.daXianAge[1]}` : '';

      const renderStarSpan = (s: Star) => {
        const cls =
          s.type === 'major'
            ? 'star-major'
            : s.type === 'lucky'
              ? 'star-lucky'
              : s.type === 'sha'
                ? 'star-sha'
                : 'star-minor';
        const shCls = s.siHua ? ` sihua-${s.siHua}` : '';
        const br = s.brightnessRaw ? `<span class="br">${escapeHtml(s.brightnessRaw)}</span>` : '';
        const sh = s.siHua ? `<span class="sh sh-${s.siHua}">化${escapeHtml(s.siHua)}</span>` : '';
        return `<span class="star ${cls}${shCls}">${escapeHtml(s.name)}${br}${sh}</span>`;
      };

      const cellCls = [
        'palace-cell',
        p.isMingGong ? 'is-ming' : '',
        p.isShenGong ? 'is-shen' : '',
        p.isCurrentDaXian ? 'is-dx' : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `<div class="${cellCls}" data-branch="${branch}" style="grid-row:${row};grid-column:${col}">
        <div class="palace-head">
          <span class="palace-name">${escapeHtml(p.name)}</span>
          <span class="badges">
            ${p.isMingGong ? '<span class="badge badge-ming">命</span>' : ''}
            ${p.isShenGong ? '<span class="badge badge-shen">身</span>' : ''}
            ${p.isCurrentDaXian ? '<span class="badge badge-dx">限</span>' : ''}
          </span>
          <span class="dx-age">${escapeHtml(dxStr)}</span>
        </div>
        <div class="palace-sub">${escapeHtml(gz)}${p.changSheng ? ` · ${escapeHtml(p.changSheng)}` : ''}</div>
        <div class="stars-block">${majors.length ? majors.map(renderStarSpan).join('') : '<span class="empty-star">空宫（借对宫）</span>'}</div>
        <div class="stars-aux">${[...luckys, ...shas].map(renderStarSpan).join('')}</div>
        <div class="stars-minor">${minors.slice(0, 6).map(renderStarSpan).join('')}</div>
      </div>`;
    })
    .join('\n');

  const payloadJson = JSON.stringify({
    palaces: chart.palaces.map(p => ({
      branch: p.branch,
      name: p.name,
      ganzhi: `${STEMS[p.stem]}${BRANCHES[p.branch]}`,
      changSheng: p.changSheng ?? '',
      daXianAge: p.daXianAge ?? null,
      isMingGong: Boolean(p.isMingGong),
      isShenGong: Boolean(p.isShenGong),
      stars: p.stars,
    })),
    starSystems,
    daXianTimeline: diag.daXianTimeline,
    patterns,
    personaContrast: diag.personaContrast,
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(pageTitle)}</title>
<style>
  :root {
    --bg: #0d0b09;
    --panel: #16120e;
    --card: #1d1812;
    --border: #3a2e1f;
    --gold: #d4a653;
    --gold-dim: #9d7736;
    --text: #f1e8d8;
    --muted: #a69882;
    --lu: #4caf78;
    --quan: #5a93e0;
    --ke: #deb156;
    --ji: #e05a4d;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: radial-gradient(circle at top, #1b150e 0%, var(--bg) 65%);
    color: var(--text);
    font-family: "Noto Serif SC", "PingFang SC", "Microsoft YaHei", serif;
    padding: 20px;
    line-height: 1.5;
  }
  .wrap { max-width: 1240px; margin: 0 auto; display: grid; grid-template-columns: 1.6fr 1fr; gap: 18px; }
  @media (max-width: 980px) { .wrap { grid-template-columns: 1fr; } }
  .header { max-width: 1240px; margin: 0 auto 14px; display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 8px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
  .header h1 { margin: 0; font-size: 20px; color: var(--gold); letter-spacing: 0.08em; }
  .header .meta { font-size: 12px; color: var(--muted); }
  .board {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    grid-template-rows: repeat(4, minmax(126px, auto));
    border: 1.5px solid var(--gold-dim);
    background: var(--border);
    gap: 1px;
    border-radius: 6px;
    overflow: hidden;
  }
  .palace-cell {
    background: var(--panel);
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    cursor: pointer;
    transition: background 0.15s, box-shadow 0.15s;
  }
  .palace-cell:hover { background: #221c15; }
  .palace-cell.is-ming { box-shadow: inset 0 0 0 1px rgba(224, 90, 77, 0.5); }
  .palace-cell.selected { background: #292014; box-shadow: inset 0 0 0 2px var(--gold); }
  .palace-cell.sanfang { background: #211c13; box-shadow: inset 0 0 0 1px rgba(212, 166, 83, 0.55); }
  .palace-head { display: flex; align-items: center; gap: 4px; font-size: 12px; }
  .palace-name { font-weight: 700; color: var(--gold); }
  .dx-age { margin-left: auto; font-size: 10px; color: var(--muted); font-family: monospace; }
  .palace-sub { font-size: 10px; color: var(--muted); font-family: monospace; }
  .badge { font-size: 9px; padding: 0 4px; border-radius: 2px; border: 1px solid; }
  .badge-ming { color: var(--ji); border-color: rgba(224,90,77,0.5); background: rgba(224,90,77,0.12); }
  .badge-shen { color: var(--quan); border-color: rgba(90,147,224,0.5); background: rgba(90,147,224,0.12); }
  .badge-dx { color: var(--gold); border-color: rgba(212,166,83,0.5); background: rgba(212,166,83,0.12); }
  .stars-block, .stars-aux, .stars-minor { display: flex; flex-wrap: wrap; gap: 3px 5px; }
  .star { font-size: 11px; display: inline-flex; align-items: center; gap: 2px; }
  .star-major { font-size: 12px; font-weight: 700; color: #f6e7cb; }
  .star-lucky { color: #8ad3a7; font-size: 11px; }
  .star-sha { color: #eb8479; font-size: 11px; }
  .star-minor { color: #8b7e6b; font-size: 10px; }
  .br { font-size: 9px; color: var(--muted); font-weight: 400; }
  .sh { font-size: 9px; padding: 0 3px; border-radius: 2px; font-weight: 600; }
  .sh-禄 { background: rgba(76,175,120,0.18); color: var(--lu); }
  .sh-权 { background: rgba(90,147,224,0.18); color: var(--quan); }
  .sh-科 { background: rgba(222,177,86,0.18); color: var(--ke); }
  .sh-忌 { background: rgba(224,90,77,0.22); color: var(--ji); }
  .empty-star { font-size: 10px; color: #7a6d5c; font-style: italic; }
  .center-box {
    grid-row: 2 / 4;
    grid-column: 2 / 4;
    background: radial-gradient(circle at center, #201a12 0%, #14100c 85%);
    padding: 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 6px;
  }
  .center-title { font-size: 16px; font-weight: 700; color: var(--gold); letter-spacing: 0.1em; }
  .center-line { font-size: 12px; color: var(--text); }
  .center-muted { font-size: 11px; color: var(--muted); }
  .center-pill { margin-top: 4px; padding: 4px 10px; border: 1px solid var(--gold-dim); border-radius: 4px; background: rgba(212,166,83,0.08); font-size: 12px; color: var(--gold); }
  .side { display: flex; flex-direction: column; gap: 12px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 6px; padding: 12px 14px; }
  .card h2 { margin: 0 0 8px; font-size: 14px; color: var(--gold); border-bottom: 1px solid rgba(212,166,83,0.2); padding-bottom: 5px; }
  .tabs { display: flex; gap: 6px; margin-bottom: 10px; }
  .tab-btn { background: var(--panel); color: var(--muted); border: 1px solid var(--border); padding: 4px 10px; border-radius: 4px; cursor: pointer; font-size: 12px; }
  .tab-btn.active { color: var(--gold); border-color: var(--gold); background: rgba(212,166,83,0.12); }
  .item { padding: 6px 0; border-bottom: 1px dashed rgba(255,255,255,0.06); font-size: 12px; }
  .item:last-child { border-bottom: none; }
  .tag { font-size: 10px; padding: 1px 5px; border-radius: 3px; margin-right: 6px; }
  .tag-warning { background: rgba(224,90,77,0.16); color: var(--ji); }
  .tag-auspicious { background: rgba(76,175,120,0.16); color: var(--lu); }
  .tag-mixed { background: rgba(212,166,83,0.16); color: var(--gold); }
</style>
</head>
<body>
<div class="header">
  <h1>${escapeHtml(pageTitle)}</h1>
  <div class="meta">倪海厦《天纪·天机道》三合派六档口径 · 点击任意宫位可连线三方四正</div>
</div>
<div class="wrap">
  <div class="board" id="board">
    ${palaceCellsHtml}
    <div class="center-box">
      <div class="center-title">${escapeHtml(chart.birthInfo.name || '天机命盘')}</div>
      <div class="center-line">${yinYang}${genderLabel} · ${STEMS[chart.lunarInfo.yearStem]}${BRANCHES[chart.lunarInfo.yearBranch]}年 · ${escapeHtml(chart.wuxingJuName)}</div>
      <div class="center-muted">公历 ${chart.birthInfo.year}-${chart.birthInfo.month}-${chart.birthInfo.day} ${BRANCHES[chart.birthInfo.hour]}时${chart.birthInfo.isLateZi ? '(晚子)' : ''}</div>
      <div class="center-muted">农历 ${chart.lunarInfo.lunarYear}年${chart.lunarInfo.isLeapMonth ? '闰' : ''}${chart.lunarInfo.lunarMonth}月${chart.lunarInfo.lunarDay}日</div>
      <div class="center-line">命宫 <strong>${BRANCHES[chart.mingGongBranch]}</strong> · 身宫 <strong>${BRANCHES[chart.shenGongBranch]}</strong> · 命主 <strong>${mingZhu}</strong> · 身主 <strong>${shenZhu}</strong></div>
      <div class="center-muted">四化(${STEMS[chart.lunarInfo.yearStem]})：${escapeHtml(formatNatalSiHuaCompact(chart))}</div>
      <div class="center-pill">${currentDx ? `当前大限：${currentDx.startAge}–${currentDx.endAge}岁 ${escapeHtml(currentDx.palaceName)} · 虚岁${chart.currentAge}` : `童限未起运 · 虚岁${chart.currentAge}`}</div>
    </div>
  </div>
  <div class="side">
    <div class="card">
      <div class="tabs">
        <button class="tab-btn active" data-tab="inspector">宫位/星系详情</button>
        <button class="tab-btn" data-tab="daxian">12大限攻守</button>
        <button class="tab-btn" data-tab="rules">星系断语(${starSystems.length})</button>
      </div>
      <div id="side-content"></div>
    </div>
    <div class="card">
      <h2>人设反差 · 骨子执念</h2>
      <div class="item"><strong>外在面具：</strong>${escapeHtml(diag.personaContrast.outerMask)}</div>
      <div class="item"><strong>内里执念：</strong>${escapeHtml(diag.personaContrast.innerCore)}</div>
      <div class="item"><strong>致命撕裂：</strong>${escapeHtml(diag.personaContrast.tearPoint)}</div>
    </div>
  </div>
</div>
<script>
const DATA = ${payloadJson};
const cells = Array.from(document.querySelectorAll('.palace-cell'));
const sideEl = document.getElementById('side-content');
let selectedBranch = ${chart.mingGongBranch};
let activeTab = 'inspector';

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function updateBoardHighlight() {
  const sf = new Set([selectedBranch, (selectedBranch+4)%12, (selectedBranch+8)%12, (selectedBranch+6)%12]);
  cells.forEach(c => {
    const b = Number(c.dataset.branch);
    c.classList.toggle('selected', b === selectedBranch);
    c.classList.toggle('sanfang', b !== selectedBranch && sf.has(b));
  });
}

function renderSide() {
  if (activeTab === 'daxian') {
    sideEl.innerHTML = DATA.daXianTimeline.map(d =>
      '<div class="item">' +
      '<span class="tag tag-' + (d.verdict==='起势大攻'||d.verdict==='稳中求进' ? 'auspicious' : 'warning') + '">' + esc(d.verdict) + '</span>' +
      '<strong>' + d.startAge + '~' + d.endAge + '岁 ' + esc(d.ganzhi + d.palaceName) + '</strong> (' + d.score + '分)' +
      (d.isCurrent ? ' <span class="tag tag-mixed">当前</span>' : '') +
      '<div class="center-muted">' + esc(d.reasons.join('、') || '平稳') + '</div></div>'
    ).join('');
    return;
  }
  if (activeTab === 'rules') {
    sideEl.innerHTML = DATA.starSystems.slice(0, 20).map(r =>
      '<div class="item"><span class="tag tag-' + esc(r.polarity) + '">' + esc(r.palaceName) + '</span>' +
      '<strong>' + esc(r.name) + '</strong>：' + esc(r.verdict) +
      '<div class="center-muted">破局：' + esc(r.actionHint) + '（' + esc(r.source) + '）</div></div>'
    ).join('') || '<div class="item">未命中特例专条</div>';
    return;
  }
  const p = DATA.palaces.find(x => x.branch === selectedBranch);
  if (!p) return;
  const relRules = DATA.starSystems.filter(r => r.palaceBranch === selectedBranch);
  const starsHtml = p.stars.map(s => esc(s.name + (s.brightnessRaw ? '('+s.brightnessRaw+')' : '') + (s.siHua ? '[化'+s.siHua+']' : ''))).join(' · ') || '空宫';
  sideEl.innerHTML =
    '<div class="item"><strong>' + esc(p.name) + ' [' + esc(p.ganzhi) + ']</strong>' +
    (p.changSheng ? ' · ' + esc(p.changSheng) : '') +
    (p.daXianAge ? ' · 大限 ' + p.daXianAge[0] + '~' + p.daXianAge[1] + '岁' : '') +
    '</div>' +
    '<div class="item"><strong>宫内星曜：</strong>' + starsHtml + '</div>' +
    (relRules.length
      ? relRules.map(r => '<div class="item"><span class="tag tag-' + esc(r.polarity) + '">' + esc(r.name) + '</span>' + esc(r.verdict) + '<div class="center-muted">→ ' + esc(r.actionHint) + '</div></div>').join('')
      : '<div class="item center-muted">本宫未单独触发星系专条，请结合三方四正与四化判读。</div>');
}

cells.forEach(c => c.addEventListener('click', () => {
  selectedBranch = Number(c.dataset.branch);
  updateBoardHighlight();
  activeTab = 'inspector';
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'inspector'));
  renderSide();
}));

document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
  activeTab = btn.dataset.tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === activeTab));
  renderSide();
}));

updateBoardHighlight();
renderSide();
</script>
</body>
</html>`;
}

// ─── Fact Mapper for infer-hour ──────────────────────────────────────────────
function parseFactsIntoInferenceInput(
  base: { year: number; month: number; day: number; gender: 'male' | 'female'; hairWhorl?: HairWhorlType },
  factsStr?: string
): BirthHourInferenceInput {
  const appearanceTraits = new Set<AppearanceTrait>();
  const personalityTraits = new Set<PersonalityTrait>();
  const familyTraits = new Set<FamilyTrait>();
  const careerTraits = new Set<CareerTrait>();
  let hairWhorl = base.hairWhorl;
  let loveStartYear: number | undefined;
  let loveStartMonth: number | undefined;
  let conflictYear: number | undefined;

  const facts = (factsStr ?? '')
    .split(/[;；\n,，]+/)
    .map(s => s.trim())
    .filter(Boolean);

  for (const f of facts) {
    if (/疤|额头|面部伤/.test(f)) appearanceTraits.add('facial_scar_childhood');
    if (/近视|偏头痛|头痛/.test(f)) appearanceTraits.add('high_myopia_headache');
    if (/圆润|微胖|贪睡|嗜睡|丰满/.test(f)) appearanceTraits.add('sleepy_soft_build');
    if (/瘦|精干|棱角|骨感/.test(f)) appearanceTraits.add('lean_sharp');

    if (/社恐|客气|好说话|礼貌/.test(f)) personalityTraits.add('social_anxiety_but_polite');
    if (/讲道理|嘴硬|不认错|好辩/.test(f)) personalityTraits.add('logic_never_admit_wrong');
    if (/控制|强势|主见|管人/.test(f)) personalityTraits.add('strong_control');
    if (/急躁|直接|脾气急|冲动/.test(f)) personalityTraits.add('impulsive_direct');
    if (/内耗|记仇|敏感|钻牛角尖|想得多/.test(f)) personalityTraits.add('overthink_grudge');

    if (/父亲温和|爸爸脾气好|机械/.test(f)) familyTraits.add('father_kind_mechanical');
    if (/父母聚少离多|父严|早年离家|靠自己/.test(f)) familyTraits.add('father_distant_or_hard');
    if (/独生|兄弟少|少手足|过继|领养/.test(f)) familyTraits.add('sibling_few_or_adopted');
    if (/长辈高寿|爷爷|奶奶|赌/.test(f)) familyTraits.add('grandparent_gamble_longevity');

    if (/财务|审计|法律|律师|会计|税务|金融/.test(f)) careerTraits.add('audit_finance_law');
    if (/语言|外语|传媒|媒体|写作|老师|讲师|教育/.test(f)) careerTraits.add('language_media');
    if (/技术|工程|研发|编程|程序员|软件|理工/.test(f)) careerTraits.add('tech_engineering');

    if (!hairWhorl) {
      if (/发旋.*(?:左|中)/.test(f)) hairWhorl = 'center_left';
      else if (/发旋.*右/.test(f)) hairWhorl = 'right';
      else if (/双旋|两.*旋/.test(f)) hairWhorl = 'double';
    }

    const loveM = f.match(/(\d{4})\s*年(?:\s*(\d{1,2})\s*月)?[^0-9]*(?:恋爱|动情|初恋|结婚|同居)/);
    if (loveM) {
      loveStartYear = Number(loveM[1]);
      if (loveM[2]) loveStartMonth = Number(loveM[2]);
    }
    const confM = f.match(/(\d{4})\s*年[^0-9]*(?:分手|冲突|吵架|官司|离职|变故)/);
    if (confM) {
      conflictYear = Number(confM[1]);
    }
  }

  return {
    year: base.year,
    month: base.month,
    day: base.day,
    gender: base.gender,
    hairWhorl,
    appearanceTraits: [...appearanceTraits],
    personalityTraits: [...personalityTraits],
    familyTraits: [...familyTraits],
    careerTraits: [...careerTraits],
    loveStartYear,
    loveStartMonth,
    conflictYear,
  };
}

function mapSynastryRelation(raw?: string): { relation: SynastryRelation; requested: string } {
  const v = (raw ?? 'spouse').trim().toLowerCase();
  if (v === 'partner' || v === 'boss_subordinate' || v === 'business') {
    return { relation: 'business', requested: v };
  }
  if (v === 'parent_child' || v === 'family') {
    return { relation: 'family', requested: v };
  }
  if (v === 'friend') {
    return { relation: 'business', requested: 'friend' };
  }
  return { relation: 'love', requested: v };
}

function printHelp(subcmd?: string): void {
  const globalHelp = `紫微排盘零API命令行工具 (依倪海厦《天纪·天机道》三合派六档口径)

用法:
  npm run ziwei -- <subcommand> [options]
  npx tsx scripts/ziwei-cli.ts <subcommand> [options]

9 个核心子命令（含 2 个快占工具）:
  chart        生成命盘、宗师确定性推理底稿与天机道星系断语
  transit      推算大限/流年/流月/流日/流时与三层四化叠宫及多流年轴线
  sancai       天人地三才合参（定生时发旋、阳宅64卦、厨厕吉忌、城市迁徙）
  synastry     双盘合参（spouse/partner/parent_child/boss_subordinate/crush/friend）
  infer-hour   盲推定盘（根据生活特征筛选时辰，--all12 输出全部12时辰骨架）
  search       离线检索全量本地知识库（视频精读 + 天机道教材与新增典籍）
  audit        零Token红队质量审计（6道门禁校验，通过退出0，存在错误退出2）
  render-ascii 终端 4x4 古典方盘渲染（支持 --compact 与多时间视图）
  render-html  生成独立暗金交互式单文件 HTML 命盘
  xiaoliuren   小六壬急事快占（按当下农历时辰或 --nums n1,n2,n3）
  iching       《天纪·易经》金钱卦（三钱六摇 / 倪师六枚铜板 / 先天数起卦）

查看子命令详情: npm run ziwei -- <subcommand> --help`;

  const subHelps: Record<string, string> = {
    chart: `用法: ziwei chart --birth YYYY-MM-DD --hour <0..11|子..亥> --gender male|female [--late-zi] [--name X] [--city X] [--view mingpan|daxian|liunian|liuyue|liuri|liushi] [--year Y] [--month M] [--date YYYY-MM-DD] [--t-hour H] [--json]`,
    transit: `用法: ziwei transit --birth YYYY-MM-DD --hour <0..11|子..亥> --gender male|female [--view daxian|liunian|liuyue|liuri|liushi] [--year Y] [--month M] [--date YYYY-MM-DD] [--t-hour H] [--json]`,
    sancai: `用法: ziwei sancai --birth YYYY-MM-DD --hour <0..11|子..亥> --gender male|female [--hair center_left|right|double] [--palms TEXT] [--city X] [--facing DIR] [--bedroom DIR] [--kitchen DIR] [--toilet DIR] [--door DIR] [--bed-head DIR] [--role 乾|坤|震|巽|坎|离|艮|兑] [--occupation X] [--marital single|dating|married|divorced|widowed] [--living alone|with_parents|with_partner|shared] [--json]`,
    synastry: `用法: ziwei synastry --birth YYYY-MM-DD --hour H --gender male|female --b-birth YYYY-MM-DD --b-hour H --b-gender male|female [--b-late-zi] [--b-name X] [--relation spouse|partner|parent_child|boss_subordinate|crush|friend] [--year Y] [--json]`,
    'infer-hour': `用法: ziwei infer-hour --birth YYYY-MM-DD --gender male|female [--facts "f1;f2"] [--hair center_left|right|double] [--all12] [--json]`,
    search: `用法: ziwei search --q "关键词" [--birth YYYY-MM-DD --hour H --gender male|female] [--limit 5] [--json]`,
    audit: `用法: ziwei audit --birth YYYY-MM-DD --hour H --gender male|female (--draft-file PATH | --draft TEXT | --stdin) [--context-file PATH] [--allowed-tags t1,t2] [--strict-citations] [--json]`,
    'render-ascii': `用法: ziwei render-ascii --birth YYYY-MM-DD --hour H --gender male|female [--view mingpan|daxian|liunian|liuyue|liuri|liushi] [--year Y] [--month M] [--date YYYY-MM-DD] [--t-hour H] [--compact]`,
    'render-html': `用法: ziwei render-html --birth YYYY-MM-DD --hour H --gender male|female [--out PATH] [--title TEXT] [--view mingpan|daxian|liunian] [--year Y]`,
    xiaoliuren: `用法: ziwei xiaoliuren [--question "事项"] [--nums 3,8,12] [--date YYYY-MM-DD --hour <0..11|子..亥>] [--json]`,
    iching: `用法: ziwei iching [--question "事项"] [--mode auto|coins|six_coins|numbers] [--coins 7,8,9,6,7,8] [--six-coins 1,0,1,1,0,1 --moving 3] [--nums 6,4,1] [--json]`,
  };

  console.log(subcmd && subHelps[subcmd] ? subHelps[subcmd] : globalHelp);
}

function readStdinSync(): string {
  return fs.readFileSync(0, 'utf8');
}

function getFallbackNoDbAdapter(): LibraryDbAdapter {
  const fail = (): never => {
    throw new Error('data/ziwei.db not present');
  };
  return {
    getLibraryVersion: () => 0,
    bumpLibraryVersion: () => 0,
    listLibraryDocs: fail,
    getLibraryDocById: () => null,
    upsertLibraryDocs: () => undefined,
    markLibraryDocsDeleted: () => undefined,
    getMeta: () => null,
    setMeta: () => undefined,
  };
}

export async function runCli(argv: string[]): Promise<number> {
  const [subcmdRaw, ...rest] = argv;
  if (!subcmdRaw || subcmdRaw === '--help' || subcmdRaw === '-h' || subcmdRaw === 'help') {
    printHelp(rest[0]);
    return 0;
  }

  const subcmd = subcmdRaw.trim().toLowerCase();
  const { flags } = parseCliArgs(rest);
  if (getBoolFlag(flags, 'help')) {
    printHelp(subcmd);
    return 0;
  }

  const isJson = getBoolFlag(flags, 'json');

  switch (subcmd) {
    case 'chart': {
      const birthInfo = parseBirthInfoFromFlags(flags);
      const chart = generateChart(birthInfo);
      const view = parseTimeView(getStrFlag(flags, 'view'), 'mingpan') as ChartViewMode;
      const liunianYear = parseIntFlag(flags, 'year');
      const liuyueMonth = parseIntFlag(flags, 'month');
      const liuriDate = getStrFlag(flags, 'date');
      const rawTHour = getStrFlag(flags, 't-hour');
      const liushiHour = rawTHour !== undefined ? parseHourBranch(rawTHour) : undefined;

      const ctxOpts = { view, liunianYear, liuyueMonth, liuriDate, liushiHour };
      const diagnosis = analyzeChartDeep(chart, ctxOpts);
      const context = buildChartContext(chart, ctxOpts);
      const patterns = detectPatterns(chart);

      if (isJson) {
        console.log(JSON.stringify({ birthInfo, chart, patterns, diagnosis, context }, null, 2));
      } else {
        console.log(context);
      }
      return 0;
    }

    case 'transit': {
      const birthInfo = parseBirthInfoFromFlags(flags);
      const chart = generateChart(birthInfo);
      const view = parseTimeView(getStrFlag(flags, 'view'), 'liunian');
      const year = parseIntFlag(flags, 'year') ?? new Date().getFullYear();
      const lunarMonth = parseIntFlag(flags, 'month');
      const solarDate = getStrFlag(flags, 'date');
      const rawTHour = getStrFlag(flags, 't-hour');
      const hourBranch = rawTHour !== undefined ? parseHourBranch(rawTHour) : undefined;

      const transit = computeTransitInfo(chart, { view, year, lunarMonth, solarDate, hourBranch });
      const diag = analyzeChartDeep(chart, {
        view,
        liunianYear: year,
        liuyueMonth: lunarMonth,
        liuriDate: solarDate,
        liushiHour: hourBranch,
      });
      const timeline = buildMultiYearTransitTimeline(chart, { anchorYear: year });
      const currentDx = chart.currentDaXianIndex >= 0 ? chart.daXians[chart.currentDaXianIndex] : null;

      if (isJson) {
        console.log(
          JSON.stringify(
            {
              view,
              transit,
              currentDaXian: currentDx,
              sihuaOverlays: diag.sihuaOverlays,
              daXianTimeline: diag.daXianTimeline,
              timeline,
            },
            null,
            2
          )
        );
      } else {
        const palaceByBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));
        const lnPalace = palaceByBranch.get(transit.liuNianBranch);
        const lyPalace = palaceByBranch.get(transit.liuYueBranch);
        const lrPalace = palaceByBranch.get(transit.liuRiBranch);
        const lsPalace = palaceByBranch.get(transit.liuShiBranch);
        const lines = [
          `【行运推算 · ${view}】`,
          `当前大限: ${currentDx ? `${currentDx.startAge}~${currentDx.endAge}岁 ${currentDx.palaceName}` : '童限未起运'}（虚岁 ${chart.currentAge}）`,
          `流年 (${transit.lunarYear} ${STEMS[transit.yearStem]}${BRANCHES[transit.yearBranch]}): ${lnPalace?.name ?? BRANCHES[transit.liuNianBranch]} | 斗君: ${BRANCHES[transit.annualDouJunBranch]}`,
          `流月 (${formatLunarMonth(transit.lunarMonth, transit.isLeapMonth)}): ${lyPalace?.name ?? BRANCHES[transit.liuYueBranch]}`,
          `流日 (${transit.solarDate} / ${transit.lunarDateLabel}): ${lrPalace?.name ?? BRANCHES[transit.liuRiBranch]}`,
          `流时 (${BRANCHES[transit.hourBranch]}时): ${lsPalace?.name ?? BRANCHES[transit.liuShiBranch]}`,
          '',
          '【三层四化叠宫】',
          ...(diag.sihuaOverlays.length > 0
            ? diag.sihuaOverlays.map(o => `- [${o.kind}·${o.title}] ${o.detail}`)
            : ['- 未见重灾叠忌或双禄叠聚']),
          '',
          timeline,
        ];
        console.log(lines.join('\n'));
      }
      return 0;
    }

    case 'sancai': {
      const birthInfo = parseBirthInfoFromFlags(flags);
      const chart = generateChart(birthInfo);
      const hairWhorl = parseHairWhorl(getStrFlag(flags, 'hair'));
      const palms = getStrFlag(flags, 'palms');
      const currentCityInput = getStrFlag(flags, 'city');
      const loc = lookupCity(currentCityInput);
      const bedroomDir = parseDirection9(getStrFlag(flags, 'bedroom'));
      const kitchenDir = parseDirection9(getStrFlag(flags, 'kitchen'));
      const toiletDir = parseDirection9(getStrFlag(flags, 'toilet'));
      const doorDir = parseDirection9(getStrFlag(flags, 'door'));
      const deskFacing = parseDirection8(getStrFlag(flags, 'facing') ?? getStrFlag(flags, 'desk'));
      const bedHeadDir = parseDirection8(getStrFlag(flags, 'bed-head'));
      const familyRole = getStrFlag(flags, 'role') as TrigramKey | undefined;
      const occupation = getStrFlag(flags, 'occupation');
      const maritalStatus = getStrFlag(flags, 'marital') as MaritalStatus | undefined;
      const livingArrangement = getStrFlag(flags, 'living') as LivingArrangement | undefined;

      const sancaiInput: SancaiInput = {
        human: {
          ...(hairWhorl ? { hairWhorl } : {}),
          ...(occupation ? { occupation } : {}),
          ...(maritalStatus ? { maritalStatus } : {}),
          ...(livingArrangement ? { livingArrangement } : {}),
          ...(familyRole ? { familyRole } : {}),
          ...(palms ? { pastMilestones: `手相/掌纹自检：${palms}` } : {}),
        },
        geo: {
          ...(loc.province ? { currentProvince: loc.province } : {}),
          ...(loc.city ? { currentCity: loc.city } : {}),
          ...(bedroomDir ? { bedroomDir } : {}),
          ...(kitchenDir ? { kitchenDir } : {}),
          ...(toiletDir ? { toiletDir } : {}),
          ...(doorDir ? { doorDir } : {}),
          ...(deskFacing ? { deskFacing } : {}),
          ...(bedHeadDir ? { bedHeadDir } : {}),
        },
      };

      const analysis = analyzeSancai(chart, sancaiInput);
      const context = buildSancaiContext(chart, sancaiInput, analysis, {
        includeBaseChartDirections: true,
      });
      const knowledge = retrieveSancaiKnowledge(chart, {
        query: [palms ? `手相 ${palms}` : '', currentCityInput ? '城市迁徙' : '', '阳宅 地脉'].filter(Boolean).join(' '),
        human: sancaiInput.human,
        geo: sancaiInput.geo,
        analysis,
      });
      const knowledgeText = formatSancaiKnowledgeForPrompt(knowledge);

      if (isJson) {
        console.log(
          JSON.stringify(
            { input: sancaiInput, palms: palms ?? null, analysis, context, knowledge },
            null,
            2
          )
        );
      } else {
        console.log(context);
        if (palms) {
          console.log(`\n【手相/掌纹记录】\n- 输入特征: ${palms}`);
        }
        if (knowledgeText) {
          console.log(`\n【三才典籍参考】\n${knowledgeText}`);
        }
      }
      return 0;
    }

    case 'synastry': {
      const birthA = parseBirthInfoFromFlags(flags);
      const birthB = parseBirthInfoFromFlags(flags, 'b');
      const chartA = generateChart(birthA);
      const chartB = generateChart(birthB);
      const { relation, requested } = mapSynastryRelation(getStrFlag(flags, 'relation'));
      const targetYear = parseIntFlag(flags, 'year') ?? new Date().getFullYear();

      const analysis = analyzeSynastry(chartA, chartB, {
        targetYear,
        relation,
        labelA: birthA.name || '甲方',
        labelB: birthB.name || '乙方',
      });
      const formatted = formatSynastryDiagnosis(analysis);

      if (isJson) {
        console.log(JSON.stringify({ requestedRelation: requested, analysis, formatted }, null, 2));
      } else {
        console.log(formatted);
      }
      return 0;
    }

    case 'infer-hour': {
      const birthStr = getStrFlag(flags, 'birth');
      const genderStr = getStrFlag(flags, 'gender');
      if (!birthStr) throw new Error('缺少必填参数 --birth YYYY-MM-DD');
      if (!genderStr) throw new Error('缺少必填参数 --gender male|female');
      const { year, month, day } = parseSolarDateStr(birthStr);
      const gender = parseGender(genderStr);
      const hairWhorl = parseHairWhorl(getStrFlag(flags, 'hair'));
      const facts = getStrFlag(flags, 'facts');
      const all12 = getBoolFlag(flags, 'all12');

      const input = parseFactsIntoInferenceInput({ year, month, day, gender, hairWhorl }, facts);
      const result = inferBirthHours(input);

      const orderedCandidates = all12
        ? [...result.candidates].sort((a, b) => a.hour - b.hour)
        : result.top3;

      if (isJson) {
        console.log(
          JSON.stringify(
            {
              input,
              all12,
              candidates: orderedCandidates.map(c => ({
                hour: c.hour,
                branchName: c.branchName,
                timeRange: c.timeRange,
                score: c.score,
                wuxingJuName: c.chart.wuxingJuName,
                mingPalaceLabel: c.mingPalaceLabel,
                shenPalaceLabel: c.shenPalaceLabel,
                fuMuPalaceLabel: c.fuMuPalaceLabel,
                natalSiHua: formatNatalSiHuaCompact(c.chart),
                matchedEvidence: c.matchedEvidence,
                conflicts: c.conflicts,
              })),
              top3Hours: result.top3.map(c => ({ hour: c.hour, branchName: c.branchName, score: c.score })),
              distinguishingQuestions: result.distinguishingQuestions,
            },
            null,
            2
          )
        );
      } else {
        console.log(`【盲推定盘（${year}-${month}-${day} ${gender === 'male' ? '男' : '女'}）${all12 ? ' · 全部12时辰骨架' : ' · 前三候选'}】`);
        for (const c of orderedCandidates) {
          console.log(
            `- ${c.branchName}时(${c.timeRange}, ${c.score}分, ${c.chart.wuxingJuName})｜命:${c.mingPalaceLabel}｜身:${c.shenPalaceLabel}｜父母:${c.fuMuPalaceLabel}`
          );
          if (c.matchedEvidence.length > 0) {
            console.log(`  吻合: ${c.matchedEvidence.join('；')}`);
          }
          if (c.conflicts.length > 0) {
            console.log(`  冲突: ${c.conflicts.join('；')}`);
          }
        }
        if (result.distinguishingQuestions.length > 0) {
          console.log('\n【定盘追问核对】');
          result.distinguishingQuestions.forEach((q, idx) => console.log(`${idx + 1}. ${q}`));
        }
      }
      return 0;
    }

    case 'search': {
      const query = getStrFlag(flags, 'q') ?? getStrFlag(flags, 'query') ?? '';
      if (!query.trim()) throw new Error('缺少必填参数 --q "搜索词"');
      const limit = parseIntFlag(flags, 'limit') ?? 5;

      const hasBirth = Boolean(getStrFlag(flags, 'birth'));
      const chart = hasBirth
        ? generateChart(parseBirthInfoFromFlags(flags))
        : generateChart({ year: 1990, month: 1, day: 1, hour: 0, gender: 'male' });

      const atomicRules = matchAtomicRules(chart, query, { limit });
      const videoEntries = retrieveKnowledge(chart, { query, limit });
      const dbPath = process.env.ZIWEI_DB_PATH?.trim() || path.join(process.cwd(), 'data', 'ziwei.db');
      const dbExists = fs.existsSync(dbPath);
      const librarySnippets = retrieveDynamicLibrarySnippets(query, chart, {
        limit,
        forceScan: false,
        ...(dbExists ? {} : { db: getFallbackNoDbAdapter() }),
      });

      if (isJson) {
        console.log(
          JSON.stringify(
            {
              query,
              hasBirthChart: hasBirth,
              dbPresent: dbExists,
              atomicRules,
              videoEntries,
              librarySnippets,
            },
            null,
            2
          )
        );
      } else {
        console.log(`【知识库检索引擎 · "${query}"】(${dbExists ? 'SQLite FTS+倒排索引' : '无data/ziwei.db·直接扫描docs/回退模式'})\n`);
        console.log(`一、原子规则库命中 (${atomicRules.length} 条)：`);
        console.log(atomicRules.length > 0 ? formatAtomicRulesForPrompt(atomicRules) : '（未命中原子规则条目）');
        console.log(`\n二、视频精读康奈尔笔记 (${videoEntries.length} 条)：`);
        console.log(videoEntries.length > 0 ? formatKnowledgeForPrompt(videoEntries) : '（未命中相关视频精读条目）');
        console.log(`\n三、教材与本地全量典籍 (${librarySnippets.length} 条)：`);
        if (librarySnippets.length > 0) {
          librarySnippets.forEach((s, i) => {
            console.log(`${i + 1}. [${s.category} · ${s.title}${s.heading ? ` / ${s.heading}` : ''}]\n${s.snippet}\n`);
          });
        } else {
          console.log('（未命中补充典籍片段）');
        }
      }
      return 0;
    }

    case 'audit': {
      const birthInfo = parseBirthInfoFromFlags(flags);
      const chart = generateChart(birthInfo);
      const draftFile = getStrFlag(flags, 'draft-file');
      const draftInline = getStrFlag(flags, 'draft');
      const useStdin = getBoolFlag(flags, 'stdin');

      let draftText = '';
      if (draftFile) {
        draftText = fs.readFileSync(path.resolve(draftFile), 'utf8');
      } else if (draftInline !== undefined) {
        draftText = draftInline;
      } else if (useStdin || !process.stdin.isTTY) {
        draftText = readStdinSync();
      } else {
        throw new Error('请提供 --draft-file PATH、--draft TEXT 或 --stdin');
      }

      const contextFile = getStrFlag(flags, 'context-file');
      const injectedContext = contextFile ? fs.readFileSync(path.resolve(contextFile), 'utf8') : undefined;
      const allowedTagsRaw = getStrFlag(flags, 'allowed-tags');
      const allowedTags = allowedTagsRaw
        ? allowedTagsRaw.split(/[,，;；]/).map(s => s.trim()).filter(Boolean)
        : undefined;
      const strictCitations = getBoolFlag(flags, 'strict-citations');

      const result = auditReadingDraft(chart, draftText, {
        ...(injectedContext !== undefined ? { injectedContext } : {}),
        ...(allowedTags !== undefined ? { allowedTags } : {}),
        strictCitations,
      });

      if (isJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`${result.passed ? '[PASS]' : '[FAIL]'} ${result.summary}`);
        if (result.errors.length > 0) {
          console.log('\n错误 (Errors):');
          result.errors.forEach((e, idx) =>
            console.log(`  ${idx + 1}. [${e.gate}/${e.code}] ${e.message}${e.excerpt ? ` | 片段: "${e.excerpt}"` : ''}`)
          );
        }
        if (result.warnings.length > 0) {
          console.log('\n提醒 (Warnings):');
          result.warnings.forEach((w, idx) =>
            console.log(`  ${idx + 1}. [${w.gate}/${w.code}] ${w.message}${w.excerpt ? ` | 片段: "${w.excerpt}"` : ''}`)
          );
        }
      }
      return result.passed ? 0 : 2;
    }

    case 'render-ascii': {
      const birthInfo = parseBirthInfoFromFlags(flags);
      const chart = generateChart(birthInfo);
      const view = parseTimeView(getStrFlag(flags, 'view'), 'mingpan');
      const year = parseIntFlag(flags, 'year');
      const lunarMonth = parseIntFlag(flags, 'month');
      const solarDate = getStrFlag(flags, 'date');
      const rawTHour = getStrFlag(flags, 't-hour');
      const hourBranch = rawTHour !== undefined ? parseHourBranch(rawTHour) : undefined;
      const compact = getBoolFlag(flags, 'compact');

      console.log(renderChartAscii(chart, { view, year, lunarMonth, solarDate, hourBranch, compact }));
      return 0;
    }

    case 'render-html': {
      const birthInfo = parseBirthInfoFromFlags(flags);
      const chart = generateChart(birthInfo);
      const outPath = getStrFlag(flags, 'out');
      const title = getStrFlag(flags, 'title');
      const view = parseTimeView(getStrFlag(flags, 'view'), 'mingpan');
      const year = parseIntFlag(flags, 'year');

      const html = renderChartHtml(chart, { title, view, year });
      if (outPath) {
        const resolved = path.resolve(outPath);
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
        fs.writeFileSync(resolved, html, 'utf8');
        console.log(`已生成独立交互式 HTML 命盘：${resolved}`);
      } else {
        console.log(html);
      }
      return 0;
    }

    case 'xiaoliuren': {
      const question = getStrFlag(flags, 'question');
      const numsRaw = getStrFlag(flags, 'nums');
      const solarDate = getStrFlag(flags, 'date');
      const rawHour = getStrFlag(flags, 'hour');
      const hourBranch = rawHour !== undefined ? parseHourBranch(rawHour) : undefined;
      let numbers: [number, number, number] | undefined;
      if (numsRaw) {
        const parsed = numsRaw
          .split(/[,，\s]+/)
          .filter(Boolean)
          .map(Number);
        if (parsed.length !== 3) {
          throw new Error('--nums 须传 3 个正整数，例如 --nums 3,8,12');
        }
        numbers = parsed as [number, number, number];
      }
      const res = castXiaoLiuRen({
        mode: numbers ? 'numbers' : 'time',
        numbers,
        solarDate,
        hourBranch,
        question,
      });
      if (isJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(formatXiaoLiuRenText(res));
      }
      return 0;
    }

    case 'iching': {
      const question = getStrFlag(flags, 'question');
      const modeRaw = getStrFlag(flags, 'mode');
      const parseIntList = (raw?: string) =>
        raw
          ? raw
              .split(/[,，\s]+/)
              .filter(Boolean)
              .map(Number)
          : undefined;
      const coins = parseIntList(getStrFlag(flags, 'coins'));
      const sixCoins = parseIntList(getStrFlag(flags, 'six-coins'));
      const numbers = parseIntList(getStrFlag(flags, 'nums'));
      const movingLine = parseIntFlag(flags, 'moving');
      const res = castJinQianGua({
        mode:
          modeRaw === 'coins' || modeRaw === 'six_coins' || modeRaw === 'numbers' || modeRaw === 'auto'
            ? modeRaw
            : undefined,
        coins,
        sixCoins,
        numbers,
        movingLine,
        question,
      });
      if (isJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(formatJinQianGuaText(res));
      }
      return 0;
    }

    default:
      throw new Error(`未知子命令 "${subcmdRaw}"。运行 --help 查看全部 9 个子命令。`);
  }
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).endsWith(`${path.sep}ziwei-cli.ts`);

if (isEntrypoint) {
  runCli(process.argv.slice(2))
    .then(code => {
      process.exitCode = code;
    })
    .catch(err => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[ziwei-cli error] ${msg}`);
      process.exitCode = 1;
    });
}
