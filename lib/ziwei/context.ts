import { BRANCHES, SI_HUA_TABLE, STEMS } from './constants';
import { analyzeChartDeep, formatMasterDiagnosis } from './inference-engine';
import { detectPatterns } from './patterns';
import {
  computeTransitInfo,
  formatLunarMonth,
  type TimeView,
} from './transit';
import type { Palace, Star, ZiweiChart } from './types';

export type ChartViewMode = TimeView;

export interface ChartContextOptions {
  view?: ChartViewMode;
  liunianYear?: number;
  liuyueMonth?: number;
  liuriDate?: string;
  liushiHour?: number;
}

const SI_HUA_LABELS = ['禄', '权', '科', '忌'] as const;

const PATTERN_LEVEL_LABELS: Record<string, string> = {
  excellent: '上格',
  good: '吉格',
  neutral: '中性',
  caution: '警示',
};

function formatGanzhi(palace: Palace): string {
  return `${STEMS[palace.stem]}${BRANCHES[palace.branch]}`;
}

function formatStarDetail(star: Star, includeBrightness = true): string {
  const brightness = includeBrightness && star.brightnessRaw ? `(${star.brightnessRaw})` : '';
  const siHua = star.siHua ? `[化${star.siHua}]` : '';
  return `${star.name}${brightness}${siHua}`;
}

function formatStarList(stars: Star[], emptyFallback: string, includeBrightness = true): string {
  if (stars.length === 0) return emptyFallback;
  return stars.map(s => formatStarDetail(s, includeBrightness)).join(' ');
}

function formatSiHuaMapping(stemIndex: number, prefix: string, palaces: Palace[]): string {
  const stars = SI_HUA_TABLE[stemIndex];
  if (!stars) return '无';
  return stars
    .map((starName, idx) => {
      const target = palaces.find(p => p.stars.some(s => s.name === starName));
      const loc = target ? `${target.name}[${formatGanzhi(target)}]` : '未知宫位';
      return `${prefix}${SI_HUA_LABELS[idx]}:${starName}→${loc}`;
    })
    .join(' | ');
}

/**
 * 将 ZiweiChart 与当前时间视图转换为确定性的结构化文本，供 AI 解读与一键复制使用。
 */
export function buildChartContext(chart: ZiweiChart, options?: ChartContextOptions): string {
  const {
    birthInfo,
    lunarInfo,
    mingGongBranch,
    shenGongBranch,
    wuxingJuName,
    palaces,
    daXians,
    currentDaXianIndex,
    currentAge,
  } = chart;

  const palaceByBranch = new Map<number, Palace>(palaces.map(p => [p.branch, p]));
  const mingPalace = palaceByBranch.get(mingGongBranch);
  const shenPalace = palaceByBranch.get(shenGongBranch);
  const currentDx = currentDaXianIndex >= 0 ? daXians[currentDaXianIndex] : undefined;
  const dxPalace = currentDx ? palaceByBranch.get(currentDx.palaceBranch) : undefined;

  const mingMajorStars = mingPalace
    ? formatStarList(mingPalace.stars.filter(s => s.type === 'major'), '空宫')
    : '空宫';
  const shenMajorStars = shenPalace
    ? formatStarList(shenPalace.stars.filter(s => s.type === 'major'), '空宫')
    : '空宫';

  const yinYang = lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = birthInfo.gender === 'male' ? '男' : '女';

  const baseInfoLines = [
    `姓名: ${birthInfo.name || '匿名'}`,
    `命造性别: ${yinYang}${genderLabel}`,
    `公历生日: ${birthInfo.year}年${birthInfo.month}月${birthInfo.day}日`,
    `出生时辰: ${BRANCHES[birthInfo.hour]}时${birthInfo.isLateZi ? '（晚子时）' : ''}`,
    `农历生辰: ${lunarInfo.lunarYear}年${lunarInfo.isLeapMonth ? '闰' : ''}${lunarInfo.lunarMonth}月${lunarInfo.lunarDay}日`,
    `年干支: ${STEMS[lunarInfo.yearStem]}${BRANCHES[lunarInfo.yearBranch]}年`,
    `五行局: ${wuxingJuName}`,
    `命宫: ${BRANCHES[mingGongBranch]}宫${mingPalace ? `[${formatGanzhi(mingPalace)}]` : ''}，主星: ${mingMajorStars}`,
    `身宫: ${BRANCHES[shenGongBranch]}宫（${shenPalace?.name ?? ''}${shenPalace ? `·${formatGanzhi(shenPalace)}` : ''}），主星: ${shenMajorStars}`,
    `当前虚岁: ${currentAge}岁`,
    `当前大限: ${
      currentDx
        ? `${currentDx.startAge}~${currentDx.endAge}岁，${currentDx.palaceName}${dxPalace ? `[${formatGanzhi(dxPalace)}]` : ''}`
        : `童限（未起运，首限自虚岁${daXians[0]?.startAge ?? '?'}岁起）`
    }`,
  ].join('\n');

  // 本命生年四化落宫
  const natalSiHuaLine = `生年四化（${STEMS[lunarInfo.yearStem]}干）：${formatSiHuaMapping(
    lunarInfo.yearStem,
    '本命',
    palaces,
  )}`;

  // 命宫三方四正
  const sanFangSpecs: Array<{ label: string; branch: number }> = [
    { label: '本宫', branch: mingGongBranch },
    { label: '三合', branch: (mingGongBranch + 4) % 12 },
    { label: '三合', branch: (mingGongBranch + 8) % 12 },
    { label: '对宫', branch: (mingGongBranch + 6) % 12 },
  ];

  const sanFangLines = sanFangSpecs.map(({ label, branch }) => {
    const p = palaceByBranch.get(branch);
    if (!p) return `- ${label}: 缺失`;
    const major = formatStarList(p.stars.filter(s => s.type === 'major'), '空宫');
    const lucky = formatStarList(p.stars.filter(s => s.type === 'lucky'), '无');
    const sha = formatStarList(p.stars.filter(s => s.type === 'sha'), '无');
    return `- ${p.name}(${label})[${formatGanzhi(p)}] | 主星:${major} | 吉星:${lucky} | 煞星:${sha}`;
  });

  // 全盘空宫借星
  const emptyPalaceLines = palaces
    .filter(p => p.stars.every(s => s.type !== 'major'))
    .map(p => {
      const opp = palaceByBranch.get((p.branch + 6) % 12);
      const oppMajors = opp ? formatStarList(opp.stars.filter(s => s.type === 'major'), '对宫亦为空宫') : '无';
      return `- ${p.name}[${formatGanzhi(p)}] 为空宫 → 借对宫 ${opp?.name ?? ''}[${opp ? formatGanzhi(opp) : ''}] 主星：${oppMajors}`;
    });

  // 程序预检格局
  const detectedPatterns = detectPatterns(chart);
  const patternLines =
    detectedPatterns.length > 0
      ? detectedPatterns.map(
          pat =>
            `- [${PATTERN_LEVEL_LABELS[pat.level] ?? pat.level}] ${pat.name}（${pat.palaces.join('、')}）：${pat.description}`,
        )
      : ['- 无特殊预设格局，按命宫主星、三方四正与四化综合论断'];

  // 当前时间维度与四化飞星（含斗君 / 流月 / 流日 / 流时）
  const view: ChartViewMode = options?.view ?? 'mingpan';
  const transit = computeTransitInfo(chart, {
    view,
    year: options?.liunianYear,
    lunarMonth: options?.liuyueMonth,
    solarDate: options?.liuriDate,
    hourBranch: options?.liushiHour,
  });

  const viewLabelMap: Record<ChartViewMode, string> = {
    mingpan: '本命盘',
    daxian: currentDx ? `当前大限（${currentDx.startAge}~${currentDx.endAge}岁·${currentDx.palaceName}）` : '大限（童限未起运）',
    liunian: `${transit.lunarYear}年流年`,
    liuyue: `${transit.lunarYear}年农历${formatLunarMonth(transit.lunarMonth, transit.isLeapMonth)}流月`,
    liuri: `${transit.solarDate}（${transit.lunarDateLabel}）流日`,
    liushi: `${transit.solarDate} ${BRANCHES[transit.hourBranch]}时（${transit.lunarDateLabel}）流时`,
  };

  const describeTransitPalace = (branch: number): string => {
    const p = palaceByBranch.get(branch);
    if (!p) return BRANCHES[branch] ?? '';
    const opp = palaceByBranch.get((branch + 6) % 12);
    const major = formatStarList(
      p.stars.filter(s => s.type === 'major'),
      `空宫(借对宫${opp?.name ?? ''}:${opp ? formatStarList(opp.stars.filter(s => s.type === 'major'), '无') : '无'})`,
    );
    const lucky = formatStarList(p.stars.filter(s => s.type === 'lucky'), '无');
    const sha = formatStarList(p.stars.filter(s => s.type === 'sha'), '无');
    return `${p.name}[${formatGanzhi(p)}] | 主星:${major} | 吉:${lucky} | 煞:${sha}`;
  };

  const timeLines = [
    `当前界面视图: ${viewLabelMap[view]}`,
    dxPalace && currentDx
      ? `当前大限四化（${currentDx.palaceName}·${STEMS[dxPalace.stem]}干）：${formatSiHuaMapping(
          dxPalace.stem,
          '限',
          palaces,
        )}`
      : '当前大限四化: 童限未起运',
    `流年命宫（${transit.lunarYear} ${STEMS[transit.yearStem]}${BRANCHES[transit.yearBranch]}年）：${describeTransitPalace(transit.liuNianBranch)}`,
    `流年斗君（即流年正月，依《全书》安斗君诀）：${describeTransitPalace(transit.annualDouJunBranch)}`,
    `流年四化（${transit.lunarYear} ${STEMS[transit.yearStem]}干）：${formatSiHuaMapping(transit.yearStem, '年', palaces)}`,
  ];

  if (view === 'liuyue' || view === 'liuri' || view === 'liushi') {
    timeLines.push(
      `流月命宫（${formatLunarMonth(transit.lunarMonth, transit.isLeapMonth)}，依《全集》斗君顺行）：${describeTransitPalace(transit.liuYueBranch)}`,
    );
  }
  if (view === 'liuri' || view === 'liushi') {
    timeLines.push(
      `流日命宫（${transit.lunarDateLabel}，依《全集》月上起初一顺行）：${describeTransitPalace(transit.liuRiBranch)}`,
      `流日日干四化参考（${STEMS[transit.dayStem]}${BRANCHES[transit.dayBranch]}日·${STEMS[transit.dayStem]}干，现代扩展参考，论断以过度落宫星曜为主）：${formatSiHuaMapping(transit.dayStem, '日', palaces)}`,
    );
  }
  if (view === 'liushi') {
    timeLines.push(
      `流时命宫（${STEMS[transit.hourStem]}${BRANCHES[transit.hourBranch]}时，依《全集》日上起子时顺行）：${describeTransitPalace(transit.liuShiBranch)}`,
      `流时时干四化参考（五鼠遁${STEMS[transit.hourStem]}干，现代扩展参考，论断以过度落宫星曜为主）：${formatSiHuaMapping(transit.hourStem, '时', palaces)}`,
    );
  }

  // 十二宫完整档案
  const palaceDetails = palaces
    .map(p => {
      const tags = `${p.isMingGong ? '[命]' : ''}${p.isShenGong ? '[身]' : ''}`;
      const cs = p.changSheng ? `·${p.changSheng}` : '';
      const opp = palaceByBranch.get((p.branch + 6) % 12);
      const majorStr = formatStarList(
        p.stars.filter(s => s.type === 'major'),
        `空宫(借对宫${opp?.name ?? ''})`,
      );
      const luckyStr = formatStarList(p.stars.filter(s => s.type === 'lucky'), '无');
      const shaStr = formatStarList(p.stars.filter(s => s.type === 'sha'), '无');
      const minorStr = formatStarList(
        p.stars.filter(s => s.type === 'minor'),
        '无',
        false,
      );
      const daXianStr = p.daXianAge ? `${p.daXianAge[0]}~${p.daXianAge[1]}岁` : '—';
      return `${p.name}${tags}[${formatGanzhi(p)}${cs}] | 主星:${majorStr} | 吉:${luckyStr} | 煞:${shaStr} | 杂:${minorStr} | 大限:${daXianStr}${p.isCurrentDaXian ? '(当前大限)' : ''}`;
    })
    .join('\n');

  const masterDiagnosis = analyzeChartDeep(chart, options);
  const masterDiagnosisText = formatMasterDiagnosis(masterDiagnosis);

  return [
    '【命主基本信息】',
    baseInfoLines,
    '',
    '【本命生年四化落宫】',
    natalSiHuaLine,
    '',
    '【命宫三方四正】',
    ...sanFangLines,
    '',
    '【空宫借星】',
    ...(emptyPalaceLines.length > 0 ? emptyPalaceLines : ['- 十二宫皆有主星守垣，无空宫借星情形']),
    '',
    '【程序预检格局（已按教材与古籍口径校验）】',
    ...patternLines,
    '',
    '【当前时间维度与四化飞星】',
    ...timeLines,
    '',
    '【宗师确定性推理底稿（邻宫夹拱 · 三层叠化 · 12大限评级 · 破格审计 · 反差与铁断）】',
    masterDiagnosisText,
    '',
    '【十二宫完整星曜档案】',
    palaceDetails,
  ].join('\n');
}
