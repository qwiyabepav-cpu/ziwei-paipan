import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Lunar } from 'lunar-javascript';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod/v4';

import * as sqliteDb from '../lib/server/db';
import {
  retrieveDynamicLibrarySnippets,
  type LibraryDbAdapter,
} from '../lib/server/library';
import { assertValidSolarDate, generateChart } from '../lib/ziwei/algorithm';
import { matchAtomicRules } from '../lib/ziwei/atomic-rules';
import {
  inferBirthHours,
  type AppearanceTrait,
  type BirthHourInferenceInput,
  type CareerTrait,
  type FamilyTrait,
  type PersonalityTrait,
} from '../lib/ziwei/birth-hour-finder';
import { BRANCHES, SI_HUA_TABLE, STEMS } from '../lib/ziwei/constants';
import { buildChartContext, type ChartViewMode } from '../lib/ziwei/context';
import {
  analyzeChartDeep,
  buildMultiYearTransitTimeline,
  formatMasterDiagnosis,
  type MasterDiagnosis,
} from '../lib/ziwei/inference-engine';
import {
  formatKnowledgeForPrompt,
  retrieveKnowledge,
  toKnowledgeCitations,
} from '../lib/ziwei/knowledge';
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
  type GeoProfile,
  type HairWhorlType,
  type HumanProfile,
  type SancaiInput,
} from '../lib/ziwei/sancai';
import {
  formatSancaiKnowledgeForPrompt,
  retrieveSancaiKnowledge,
} from '../lib/ziwei/sancai-knowledge';
import { formToBirthInfo } from '../lib/ziwei/share';
import {
  analyzeSynastry,
  formatSynastryDiagnosis,
  type SynastryRelation,
} from '../lib/ziwei/synastry';
import { computeTransitInfo, formatLunarMonth, type TimeView, type TransitInfo } from '../lib/ziwei/transit';
import type { BirthInfo, Palace, Star, ZiweiChart } from '../lib/ziwei/types';

export const CHART_RESOURCE_URI = 'ui://ziwei/chart.html';

const DEFAULT_SHOWCASE_BIRTH: BirthInfo = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 6, // 午时
  isLateZi: false,
  gender: 'male',
  name: '示例命盘',
};

const BRANCH_ZANGFU_SUMMARY: Record<number, string> = {
  0: '胆、肾与膀胱泌尿系统（留意下肢水湿、耳鸣）',
  1: '脾胃消化与肝胆代谢（留意腹胀、左肩膝踝）',
  2: '肺呼吸系统与肝木筋脉（留意筋骨关节、久咳）',
  3: '肝胆疏泄与颈肩神经（留意肝火目赤、颈椎）',
  4: '脾胃湿热与消化皮肤（留意胃酸、肠道湿疹）',
  5: '心血循环与咽喉口腔（留意熬夜心悸、口疮）',
  6: '心脏血管与眼目血压（留意心律失眠、偏头痛）',
  7: '脾胃运化与肌肉倦怠（留意饮食失节胃痛）',
  8: '肺经大肠与骨骼（留意呼吸敏感、左臂跌伤）',
  9: '肺金咽喉与鼻腔（留意咽炎、牙齿锐器伤）',
  10: '命门肾气与胃部下肢（留意腰脊劳损、胃寒）',
  11: '肾与内分泌泌尿生殖（留意水肿虚寒、熬夜伤阴）',
};

export interface SavedProfile {
  id: string;
  name: string;
  birthInfo: BirthInfo;
  updatedAt: string;
  source?: 'local' | 'web';
  sancai?: SancaiInput & { notes?: string };
}

export interface ActiveSessionState {
  birthInfo: BirthInfo;
  viewState: ViewState;
  activeProfileId?: string;
  updatedAt: string;
}

export interface SancaiRecordLocal {
  human?: HumanProfile;
  geo?: GeoProfile;
  notes?: string;
  updatedAt: string;
}

interface ProfilesStore {
  lastProfileId?: string;
  activeSession?: ActiveSessionState;
  sancaiByChartKey?: Record<string, SancaiRecordLocal>;
  profiles: SavedProfile[];
}

export interface ViewState {
  view: TimeView;
  liunianYear: number;
  liuyueMonth: number;
  liuriDate: string;
  liushiHour: number;
}

function getModuleDir(): string {
  return path.dirname(fileURLToPath(import.meta.url));
}

function parseCliFlag(argv: string[], key: string): string | undefined {
  const prefix = `--${key}=`;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith(prefix)) {
      const val = arg.slice(prefix.length).trim();
      return val || undefined;
    }
    if (arg === `--${key}` && i + 1 < argv.length) {
      const val = argv[i + 1].trim();
      return val || undefined;
    }
  }
  return undefined;
}

function resolveDataDir(argv: string[]): string {
  const fromArg = parseCliFlag(argv, 'data_dir');
  if (fromArg) return path.resolve(fromArg);
  const fromEnv = process.env.ZIWEI_DATA_DIR?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(os.tmpdir(), 'ziwei-mcp-data');
}

function loadChartHtml(argv: string[]): string {
  const customHtml =
    parseCliFlag(argv, 'html_path') || process.env.ZIWEI_APP_HTML?.trim();
  const dir = getModuleDir();
  const candidates = [
    customHtml ? path.resolve(customHtml) : '',
    path.resolve(dir, 'chart.html'),
    path.resolve(dir, 'dist', 'chart.html'),
    path.resolve(dir, '..', 'dist', 'chart.html'),
    path.resolve(process.cwd(), 'mcp-app', 'dist', 'chart.html'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, 'utf8');
    }
  }

  throw new Error(
    `找不到交互命盘 HTML 资源 (mcp-app/dist/chart.html)。已尝试路径: ${candidates.join(', ')}`,
  );
}

function getProfilesFilePath(dataDir: string): string {
  return path.join(dataDir, 'profiles.json');
}

function readProfilesStore(dataDir: string): ProfilesStore {
  const filePath = getProfilesFilePath(dataDir);
  if (!fs.existsSync(filePath)) {
    return { profiles: [], sancaiByChartKey: {} };
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ProfilesStore>;
    const profiles = Array.isArray(parsed.profiles)
      ? parsed.profiles.filter(
          (p): p is SavedProfile =>
            Boolean(p && typeof p.id === 'string' && p.birthInfo && typeof p.birthInfo.year === 'number'),
        )
      : [];
    const activeSession =
      parsed.activeSession &&
      parsed.activeSession.birthInfo &&
      typeof parsed.activeSession.birthInfo.year === 'number'
        ? parsed.activeSession
        : undefined;
    const sancaiByChartKey =
      parsed.sancaiByChartKey && typeof parsed.sancaiByChartKey === 'object'
        ? parsed.sancaiByChartKey
        : {};
    return {
      lastProfileId: typeof parsed.lastProfileId === 'string' ? parsed.lastProfileId : undefined,
      activeSession,
      sancaiByChartKey,
      profiles,
    };
  } catch {
    return { profiles: [], sancaiByChartKey: {} };
  }
}

function writeProfilesStore(dataDir: string, store: ProfilesStore): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(getProfilesFilePath(dataDir), JSON.stringify(store, null, 2), 'utf8');
}

function makeChartKey(birth: BirthInfo): string {
  return `${birth.year}-${birth.month}-${birth.day}-${birth.hour}-${birth.isLateZi ? 1 : 0}-${birth.gender}`;
}

function makeProfileId(birth: BirthInfo, name: string): string {
  const slug = `${birth.year}-${birth.month}-${birth.day}-${birth.hour}-${birth.isLateZi ? 'lz' : 'ez'}-${birth.gender}`;
  const cleanName = name.replace(/[^\p{L}\p{N}_-]+/gu, '').slice(0, 16);
  return cleanName ? `${slug}-${cleanName}` : slug;
}

function convertCalendarBirthInput(input: {
  year?: number;
  month?: number;
  day?: number;
  hour?: number;
  isLateZi?: boolean;
  gender?: 'male' | 'female';
  name?: string;
  calendarType?: 'solar' | 'lunar';
  isLeapMonth?: boolean;
}): BirthInfo {
  if (input.calendarType === 'lunar' && typeof input.year === 'number' && typeof input.month === 'number' && typeof input.day === 'number') {
    const lm = input.isLeapMonth ? -Math.abs(Math.trunc(input.month)) : Math.trunc(input.month);
    const solar = Lunar.fromYmd(Math.trunc(input.year), lm, Math.trunc(input.day)).getSolar();
    return normalizeBirthInfo(
      {
        year: solar.getYear(),
        month: solar.getMonth(),
        day: solar.getDay(),
        hour: input.hour,
        isLateZi: input.isLateZi,
        gender: input.gender,
        name: input.name,
      },
      {
        ...DEFAULT_SHOWCASE_BIRTH,
        name: input.name?.trim() || '命盘',
      },
    );
  }
  return normalizeBirthInfo(input, {
    ...DEFAULT_SHOWCASE_BIRTH,
    name: input.name?.trim() || '命盘',
  });
}

function resolveActiveContextState(
  store: ProfilesStore,
  explicit?: {
    year?: number;
    month?: number;
    day?: number;
    hour?: number;
    isLateZi?: boolean;
    gender?: 'male' | 'female';
    name?: string;
    calendarType?: 'solar' | 'lunar';
    isLeapMonth?: boolean;
  },
): {
  birthInfo: BirthInfo;
  viewState?: Partial<ViewState>;
  activeProfileId?: string;
  isDefaultSample: boolean;
  resolvedFrom: 'explicit' | 'activeSession' | 'savedProfile' | 'defaultSample';
} {
  const hasExplicit =
    typeof explicit?.year === 'number' &&
    typeof explicit?.month === 'number' &&
    typeof explicit?.day === 'number';
  if (hasExplicit) {
    return {
      birthInfo: convertCalendarBirthInput(explicit!),
      isDefaultSample: false,
      resolvedFrom: 'explicit',
    };
  }
  if (store.activeSession?.birthInfo) {
    return {
      birthInfo: store.activeSession.birthInfo,
      viewState: store.activeSession.viewState,
      activeProfileId: store.activeSession.activeProfileId,
      isDefaultSample: false,
      resolvedFrom: 'activeSession',
    };
  }
  const lastSaved =
    (store.lastProfileId && store.profiles.find(p => p.id === store.lastProfileId)) ||
    store.profiles[0];
  if (lastSaved) {
    return {
      birthInfo: lastSaved.birthInfo,
      activeProfileId: lastSaved.id,
      isDefaultSample: false,
      resolvedFrom: 'savedProfile',
    };
  }
  return {
    birthInfo: DEFAULT_SHOWCASE_BIRTH,
    isDefaultSample: true,
    resolvedFrom: 'defaultSample',
  };
}

function readWebProfilesFromSqlite(): {
  webProfiles: SavedProfile[];
  webSancaiByChartKey: Record<string, SancaiInput>;
} {
  const dbPath = resolveLibraryDbPath();
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { webProfiles: [], webSancaiByChartKey: {} };
  }
  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    sqliteDb.getDb(dbPath);
    const sync = sqliteDb.pullChanges(0);

    const webSancaiByChartKey: Record<string, SancaiInput> = {};
    for (const s of sync.sancai) {
      if (s.deletedAt || !s.data) continue;
      webSancaiByChartKey[s.chartKey] = s.data;
    }

    const webProfiles: SavedProfile[] = sync.charts
      .filter(c => !c.deletedAt && c.form)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, 30)
      .map(c => {
        const birthInfo = formToBirthInfo(c.form);
        return {
          id: `web::${c.chartKey}`,
          name: c.label || birthInfo.name || `${birthInfo.year}-${birthInfo.month}-${birthInfo.day}`,
          birthInfo,
          updatedAt: new Date(c.updatedAt || Date.now()).toISOString(),
          source: 'web' as const,
          sancai: webSancaiByChartKey[c.chartKey],
        };
      })
      .filter(p => p.birthInfo.year >= 1900 && p.birthInfo.month >= 1 && p.birthInfo.day >= 1);

    return { webProfiles, webSancaiByChartKey };
  } catch {
    return { webProfiles: [], webSancaiByChartKey: {} };
  }
}

function deleteWebProfileFromSqlite(profileId: string): boolean {
  const chartKey = profileId.startsWith('web::') ? profileId.slice(5) : profileId;
  const dbPath = resolveLibraryDbPath();
  if (!dbPath || !fs.existsSync(dbPath)) {
    throw new Error('未找到 Web 同步档案库 (data/ziwei.db)');
  }
  process.env.ZIWEI_DB_PATH = dbPath;
  const db = sqliteDb.getDb(dbPath);
  const now = Date.now();
  const res = db
    .prepare('UPDATE charts SET deleted_at = ?, updated_at = ? WHERE chart_key = ? AND deleted_at IS NULL')
    .run(now, now, chartKey);
  return Number(res.changes) > 0;
}

function normalizeBirthInfo(
  partial: Partial<BirthInfo> | undefined,
  fallback: BirthInfo,
): BirthInfo {
  const year = typeof partial?.year === 'number' ? Math.trunc(partial.year) : fallback.year;
  const month = typeof partial?.month === 'number' ? Math.trunc(partial.month) : fallback.month;
  const day = typeof partial?.day === 'number' ? Math.trunc(partial.day) : fallback.day;
  assertValidSolarDate(year, month, day);

  const hour =
    typeof partial?.hour === 'number' && Number.isInteger(partial.hour) && partial.hour >= 0 && partial.hour <= 11
      ? partial.hour
      : fallback.hour;

  const gender: 'male' | 'female' =
    partial?.gender === 'female' || partial?.gender === 'male'
      ? partial.gender
      : fallback.gender;

  const isLateZi =
    typeof partial?.isLateZi === 'boolean' ? partial.isLateZi : Boolean(fallback.isLateZi);
  const name =
    typeof partial?.name === 'string' && partial.name.trim()
      ? partial.name.trim()
      : fallback.name;

  return {
    year,
    month,
    day,
    hour,
    isLateZi,
    gender,
    ...(name ? { name } : {}),
  };
}

const SI_HUA_LABELS = ['禄', '权', '科', '忌'] as const;

function fmtStarShort(s: Star, withBright = true): string {
  const br = withBright && s.brightnessRaw ? `(${s.brightnessRaw})` : '';
  const sh = s.siHua ? `[化${s.siHua}]` : '';
  return `${s.name}${br}${sh}`;
}

function fmtStarListShort(stars: Star[], empty: string, withBright = true): string {
  return stars.length > 0 ? stars.map(s => fmtStarShort(s, withBright)).join(' ') : empty;
}

function fmtSiHuaLine(stem: number, prefix: string, palaces: Palace[]): string {
  const stars = SI_HUA_TABLE[stem];
  if (!stars) return '无';
  return stars
    .map((name, i) => {
      const target = palaces.find(p => p.stars.some(s => s.name === name));
      const loc = target ? `${target.name}[${STEMS[target.stem]}${BRANCHES[target.branch]}]` : '?';
      return `${prefix}${SI_HUA_LABELS[i]}:${name}→${loc}`;
    })
    .join(' | ');
}

function buildLeanSidebarContext(
  chart: ZiweiChart,
  viewState: ViewState,
  transit: TransitInfo,
  diag: MasterDiagnosis,
): string {
  const { birthInfo, lunarInfo, mingGongBranch, shenGongBranch, wuxingJuName, palaces, daXians, currentDaXianIndex, currentAge } = chart;
  const byBranch = new Map<number, Palace>(palaces.map(p => [p.branch, p]));
  const gz = (p: Palace) => `${STEMS[p.stem]}${BRANCHES[p.branch]}`;
  const mingP = byBranch.get(mingGongBranch);
  const shenP = byBranch.get(shenGongBranch);
  const curDx = currentDaXianIndex >= 0 ? daXians[currentDaXianIndex] : undefined;
  const dxP = curDx ? byBranch.get(curDx.palaceBranch) : undefined;

  const yinYang = lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = birthInfo.gender === 'male' ? '男' : '女';
  const displayName = birthInfo.name?.trim() && birthInfo.name.trim() !== '命盘' ? birthInfo.name.trim() : '命主';

  const mingMajors = mingP ? fmtStarListShort(mingP.stars.filter(s => s.type === 'major'), '空宫') : '空宫';
  const shenMajors = shenP ? fmtStarListShort(shenP.stars.filter(s => s.type === 'major'), '空宫') : '空宫';
  const curDxText = curDx
    ? `${curDx.startAge}~${curDx.endAge}岁·${curDx.palaceName}[${dxP ? gz(dxP) : ''}]`
    : `童限(首限${daXians[0]?.startAge ?? '?'}岁起)`;

  const viewLabelMap: Record<TimeView, string> = {
    mingpan: '本命盘',
    daxian: curDx ? `大限(${curDx.startAge}~${curDx.endAge}岁·${curDx.palaceName})` : '大限',
    liunian: `${transit.lunarYear}流年`,
    liuyue: `${transit.lunarYear}·${formatLunarMonth(transit.lunarMonth, transit.isLeapMonth)}流月`,
    liuri: `${transit.solarDate}(${transit.lunarDateLabel})流日`,
    liushi: `${transit.solarDate} ${BRANCHES[transit.hourBranch]}时流时`,
  };

  const timeLines: string[] = [
    `生年四化(${STEMS[lunarInfo.yearStem]}干): ${fmtSiHuaLine(lunarInfo.yearStem, '命', palaces)}`,
    `当前视图:${viewLabelMap[viewState.view]} | 大限四化(${dxP ? `${STEMS[dxP.stem]}干` : '无'}): ${dxP ? fmtSiHuaLine(dxP.stem, '限', palaces) : '未起运'}`,
    `流年(${transit.lunarYear} ${STEMS[transit.yearStem]}${BRANCHES[transit.yearBranch]}): 命@${byBranch.get(transit.liuNianBranch)?.name ?? ''}[${BRANCHES[transit.liuNianBranch]}] 斗君@${byBranch.get(transit.annualDouJunBranch)?.name ?? ''}[${BRANCHES[transit.annualDouJunBranch]}] | 年四化: ${fmtSiHuaLine(transit.yearStem, '年', palaces)}`,
  ];
  if (viewState.view === 'liuyue' || viewState.view === 'liuri' || viewState.view === 'liushi') {
    timeLines.push(`流月(${formatLunarMonth(transit.lunarMonth, transit.isLeapMonth)}): 命@${byBranch.get(transit.liuYueBranch)?.name ?? ''}[${BRANCHES[transit.liuYueBranch]}]`);
  }
  if (viewState.view === 'liuri' || viewState.view === 'liushi') {
    timeLines.push(`流日(${transit.lunarDateLabel}): 命@${byBranch.get(transit.liuRiBranch)?.name ?? ''}[${BRANCHES[transit.liuRiBranch]}] | 日干四化参考(${STEMS[transit.dayStem]}): ${fmtSiHuaLine(transit.dayStem, '日', palaces)}`);
  }
  if (viewState.view === 'liushi') {
    timeLines.push(`流时(${BRANCHES[transit.hourBranch]}时): 命@${byBranch.get(transit.liuShiBranch)?.name ?? ''}[${BRANCHES[transit.liuShiBranch]}] | 时干四化参考(${STEMS[transit.hourStem]}): ${fmtSiHuaLine(transit.hourStem, '时', palaces)}`);
  }

  const palaceLines = palaces.map(p => {
    const tags = `${p.isMingGong ? '[命]' : ''}${p.isShenGong ? '[身]' : ''}`;
    const cs = p.changSheng ? `·${p.changSheng}` : '';
    const opp = byBranch.get((p.branch + 6) % 12);
    const oppMaj = opp ? fmtStarListShort(opp.stars.filter(s => s.type === 'major'), '对宫无主星') : '无';
    const maj = fmtStarListShort(p.stars.filter(s => s.type === 'major'), `空(借${opp?.name ?? ''}:${oppMaj})`);
    const lck = fmtStarListShort(p.stars.filter(s => s.type === 'lucky'), '无');
    const sha = fmtStarListShort(p.stars.filter(s => s.type === 'sha'), '无');
    const min = fmtStarListShort(p.stars.filter(s => s.type === 'minor'), '无', false);
    const dx = p.daXianAge ? `${p.daXianAge[0]}~${p.daXianAge[1]}岁` : '—';
    return `${p.name}${tags}[${gz(p)}${cs}] | 主:${maj} | 吉:${lck} | 煞:${sha} | 杂:${min} | 限:${dx}${p.isCurrentDaXian ? '(当前)' : ''}`;
  });

  const diagLines: string[] = [];
  diagLines.push(
    diag.clampings.length > 0
      ? `夹宫: ${diag.clampings.map(c => `[${c.polarity === 'sha' ? '凶' : '吉'}·${c.flankName}]${c.palaceLabel}:${c.detail}`).join('；')}`
      : '夹宫: 无显著双星夹拱',
  );
  diagLines.push(
    diag.sihuaOverlays.length > 0
      ? `三层叠化: ${diag.sihuaOverlays.map(o => `[${o.kind}·${o.title}]${o.detail}`).join('；')}`
      : '三层叠化: 本/限/年分散未叠冲',
  );
  diagLines.push(
    diag.patternAudits.length > 0
      ? `格局审计: ${diag.patternAudits.map(p => `[${p.status}]${p.name}(${p.palaces.join('、')}):${p.detail}`).join('；')}`
      : '格局审计: 无特殊预设格，直取三方四正主星四化',
  );

  const fmtDx = (d: typeof diag.daXianTimeline[number]) =>
    `${d.startAge}~${d.endAge}岁${d.ganzhi}${d.palaceName}(${d.verdict}/${d.score}分:${d.reasons.join('、') || '平稳'})`;
  const cur = diag.daXianTimeline.find(d => d.isCurrent);
  const dxParts: string[] = [];
  if (diag.bestDaXians.length > 0) dxParts.push(`最起势:${diag.bestDaXians.map(fmtDx).join(' / ')}`);
  if (diag.riskiestDaXians.length > 0) dxParts.push(`最高危:${diag.riskiestDaXians.map(fmtDx).join(' / ')}`);
  if (cur) {
    if (cur.index > 0) dxParts.push(`上步:${fmtDx(diag.daXianTimeline[cur.index - 1])}`);
    dxParts.push(`当前:${fmtDx(cur)}`);
    if (cur.index + 1 < diag.daXianTimeline.length) {
      dxParts.push(`下一限(必防):${fmtDx(diag.daXianTimeline[cur.index + 1])}`);
    }
  } else if (diag.daXianTimeline.length > 0) {
    dxParts.push(`首限:${fmtDx(diag.daXianTimeline[0])}`);
  }
  diagLines.push(`关键大限:\n  ${dxParts.join('\n  ')}`);
  diagLines.push(`人设反差: 外显「${diag.personaContrast.outerMask}」 | 内执「${diag.personaContrast.innerCore}」 | 撕裂「${diag.personaContrast.tearPoint}」`);
  if (diag.calibrationClues.length > 0) {
    diagLines.push(`验盘线索: ${diag.calibrationClues.join('；')}`);
  }
  if (diag.hardJudgments.length > 0) {
    diagLines.push(`核心断语:\n  ${diag.hardJudgments.map(j => `[${j.tag}] ${j.verdict}`).join('\n  ')}`);
  }
  if (diag.starSystemVerdicts && diag.starSystemVerdicts.length > 0) {
    const sysTop = diag.starSystemVerdicts.slice(0, 5).map(m => {
      const pol = m.polarity === 'warning' ? '警' : m.polarity === 'auspicious' ? '吉' : '中';
      return `[${pol}·${m.name}]${m.palaceName}[${m.ganzhi}]${m.borrowed ? '(借)' : ''}:${m.verdict}(${m.source})`;
    });
    diagLines.push(`星系专条(Top5):\n  ${sysTop.join('\n  ')}`);
  }

  return [
    '【命主与四化】',
    `${displayName} | ${yinYang}${genderLabel} | 公历${birthInfo.year}-${String(birthInfo.month).padStart(2, '0')}-${String(birthInfo.day).padStart(2, '0')} ${BRANCHES[birthInfo.hour]}时${birthInfo.isLateZi ? '(晚子)' : ''} | 农历${lunarInfo.lunarYear}年${lunarInfo.isLeapMonth ? '闰' : ''}${lunarInfo.lunarMonth}月${lunarInfo.lunarDay}日(${STEMS[lunarInfo.yearStem]}${BRANCHES[lunarInfo.yearBranch]}年) | ${wuxingJuName} | 虚岁${currentAge}`,
    `命宫:${BRANCHES[mingGongBranch]}[${mingP ? gz(mingP) : ''}](${mingMajors}) | 身宫:${BRANCHES[shenGongBranch]}[${shenP ? `${shenP.name}·${gz(shenP)}` : ''}](${shenMajors}) | 当前大限:${curDxText}`,
    ...timeLines,
    '',
    '【十二宫完整星曜】',
    ...palaceLines,
    '',
    '【宗师精要】',
    ...diagLines,
  ].join('\n');
}

function buildCompactChartPayload(
  birthInfo: BirthInfo,
  viewInput: Partial<ViewState> | undefined,
  store: ProfilesStore,
  isDefaultSample: boolean,
  activeProfileId?: string,
) {
  const chart = generateChart(birthInfo);
  const view: TimeView = viewInput?.view ?? 'mingpan';
  const transit = computeTransitInfo(chart, {
    view,
    year: viewInput?.liunianYear,
    lunarMonth: viewInput?.liuyueMonth,
    solarDate: viewInput?.liuriDate,
    hourBranch: viewInput?.liushiHour,
  });

  const viewState: ViewState = {
    view,
    liunianYear: transit.lunarYear,
    liuyueMonth: transit.lunarMonth,
    liuriDate: transit.solarDate,
    liushiHour: transit.hourBranch,
  };

  const patterns = detectPatterns(chart);
  const diag = analyzeChartDeep(chart, {
    view: viewState.view,
    liunianYear: viewState.liunianYear,
    liuyueMonth: viewState.liuyueMonth,
    liuriDate: viewState.liuriDate,
    liushiHour: viewState.liushiHour,
  });

  const diagnosisSummary = {
    text: formatMasterDiagnosis(diag),
    clampings: diag.clampings,
    sihuaOverlays: diag.sihuaOverlays,
    daXianTimeline: diag.daXianTimeline,
    bestDaXians: diag.bestDaXians,
    riskiestDaXians: diag.riskiestDaXians,
    patternAudits: diag.patternAudits,
    personaContrast: diag.personaContrast,
    calibrationClues: diag.calibrationClues,
    hardJudgments: diag.hardJudgments,
  };

  const starSystems = (diag.starSystemVerdicts ?? []).slice(0, 18);
  const atomicRules = matchAtomicRules(chart, undefined, { limit: 8 }).map(r => ({
    id: r.id,
    title: r.title,
    verdict: r.verdict,
    quote: r.quote.length > 140 ? `${r.quote.slice(0, 139)}…` : r.quote,
    source: r.source,
    tier: r.tier,
  }));

  const fullChartContext = buildChartContext(chart, {
    view: viewState.view as ChartViewMode,
    liunianYear: viewState.liunianYear,
    liuyueMonth: viewState.liuyueMonth,
    liuriDate: viewState.liuriDate,
    liushiHour: viewState.liushiHour,
  });
  const sidebarContext = buildLeanSidebarContext(chart, viewState, transit, diag);

  const { webProfiles, webSancaiByChartKey } = readWebProfilesFromSqlite();
  const cKey = makeChartKey(birthInfo);
  const localSancai = store.sancaiByChartKey?.[cKey];
  const matchedWebSancai = Object.entries(webSancaiByChartKey).find(([k]) => k.includes(`${birthInfo.year}-${birthInfo.month}-${birthInfo.day}`))?.[1];
  const sancaiData: (SancaiInput & { notes?: string }) | null = localSancai
    ? { human: localSancai.human, geo: localSancai.geo, notes: localSancai.notes }
    : matchedWebSancai
      ? { human: matchedWebSancai.human, geo: matchedWebSancai.geo }
      : null;

  let sancaiSummary = '';
  if (sancaiData && (sancaiData.human || sancaiData.geo)) {
    try {
      const sancaiAnalysis = analyzeSancai(chart, {
        human: sancaiData.human,
        geo: sancaiData.geo,
      });
      if (sancaiAnalysis.hasHumanInput || sancaiAnalysis.hasGeoInput) {
        const sCtx = buildSancaiContext(chart, { human: sancaiData.human, geo: sancaiData.geo }, sancaiAnalysis, {
          includeBaseChartDirections: false,
        });
        sancaiSummary = sancaiData.notes ? `${sCtx}\n补充现实背景：${sancaiData.notes}` : sCtx;
      } else if (sancaiData.notes) {
        sancaiSummary = `【补充现实背景】${sancaiData.notes}`;
      }
    } catch {
      sancaiSummary = sancaiData.notes ? `【补充现实背景】${sancaiData.notes}` : '';
    }
  }

  return {
    chart,
    transit,
    patterns,
    diagnosisSummary,
    starSystems,
    atomicRules,
    fullChartContext,
    sidebarContext,
    sancaiData,
    sancaiSummary,
    viewState,
    savedProfiles: store.profiles,
    webProfiles,
    activeProfileId: activeProfileId ?? null,
    isDefaultSample,
  };
}

function buildPalaceInspection(
  chart: ZiweiChart,
  branch: number,
  viewState?: Partial<ViewState>,
) {
  const normalizedBranch = ((Math.trunc(branch) % 12) + 12) % 12;
  const palaceByBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));
  const palace = palaceByBranch.get(normalizedBranch);
  if (!palace) {
    throw new Error(`无效宫位地支索引: ${branch}`);
  }

  const sanFangBranches: [number, number, number, number] = [
    normalizedBranch,
    (normalizedBranch + 6) % 12,
    (normalizedBranch + 4) % 12,
    (normalizedBranch + 8) % 12,
  ];

  const sanFangPalaces = sanFangBranches.map((b, idx) => {
    const p = palaceByBranch.get(b)!;
    const opp = palaceByBranch.get((b + 6) % 12)!;
    const ownMajors = p.stars.filter(s => s.type === 'major');
    const borrowedMajors =
      ownMajors.length === 0 ? opp.stars.filter(s => s.type === 'major') : [];
    const role = idx === 0 ? '本宫' : idx === 1 ? '对宫' : '三合';
    return {
      role,
      branch: p.branch,
      branchName: BRANCHES[p.branch],
      stemName: STEMS[p.stem],
      palaceName: p.name,
      stars: p.stars,
      borrowedMajors,
      borrowedFrom: borrowedMajors.length > 0 ? opp.name : null,
    };
  });

  const diag = analyzeChartDeep(chart, {
    view: viewState?.view ?? 'mingpan',
    liunianYear: viewState?.liunianYear,
    liuyueMonth: viewState?.liuyueMonth,
    liuriDate: viewState?.liuriDate,
    liushiHour: viewState?.liushiHour,
  });

  const clampings = diag.clampings.filter(
    c => c.palaceBranch === normalizedBranch || c.palaceName === palace.name,
  );
  const sihuaOverlays = diag.sihuaOverlays.filter(
    o => o.palaceBranch === normalizedBranch || o.palaceName === palace.name,
  );
  const starSystems = (diag.starSystemVerdicts ?? []).filter(
    s => s.palaceBranch === normalizedBranch || s.palaceName === palace.name,
  );
  const atomicRules = matchAtomicRules(chart, palace.name, {
    targetPalace: palace.name,
    limit: 8,
  }).map(r => ({
    id: r.id,
    title: r.title,
    verdict: r.verdict,
    quote: r.quote.length > 140 ? `${r.quote.slice(0, 139)}…` : r.quote,
    source: r.source,
    tier: r.tier,
  }));
  const daXianRating =
    diag.daXianTimeline.find(d => d.palaceBranch === normalizedBranch) ?? null;

  return {
    palace,
    ganzhi: `${STEMS[palace.stem]}${BRANCHES[palace.branch]}`,
    zangFu: BRANCH_ZANGFU_SUMMARY[normalizedBranch] ?? '',
    sanFangBranches,
    sanFangPalaces,
    clampings,
    sihuaOverlays,
    starSystems,
    atomicRules,
    daXianRating,
  };
}

function parseFactsIntoInferenceInput(
  base: {
    year: number;
    month: number;
    day: number;
    gender: 'male' | 'female';
    hairWhorl?: HairWhorlType;
  },
  factsStr?: string,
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

function getFallbackNoDbAdapter(): LibraryDbAdapter {
  return {
    getLibraryVersion: () => 0,
    bumpLibraryVersion: () => 0,
    listLibraryDocs: () => [],
    getLibraryDocById: () => null,
    upsertLibraryDocs: () => undefined,
    markLibraryDocsDeleted: () => undefined,
    getMeta: () => null,
    setMeta: () => undefined,
  };
}

function resolveLibraryDbPath(): string | null {
  const envPath = process.env.ZIWEI_DB_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) return envPath;
  const cwdPath = path.join(process.cwd(), 'data', 'ziwei.db');
  if (fs.existsSync(cwdPath)) return cwdPath;
  return null;
}

function mapSynastryRelation(raw?: string): { relation: SynastryRelation; requested: string } {
  const v = (raw ?? 'love').trim().toLowerCase();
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

const TIME_VIEW_SCHEMA = z.enum([
  'mingpan',
  'daxian',
  'liunian',
  'liuyue',
  'liuri',
  'liushi',
]);

const GENDER_SCHEMA = z.enum(['male', 'female']);

const BIRTH_OBJECT_SCHEMA = z.object({
  year: z.number().int().min(1900).max(2100),
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31),
  hour: z.number().int().min(0).max(11),
  isLateZi: z.boolean().optional(),
  gender: GENDER_SCHEMA,
  name: z.string().optional(),
});

const VIEW_STATE_SCHEMA = z.object({
  view: TIME_VIEW_SCHEMA.optional(),
  liunianYear: z.number().int().min(1900).max(2100).optional(),
  liuyueMonth: z.number().int().min(1).max(12).optional(),
  liuriDate: z.string().optional(),
  liushiHour: z.number().int().min(0).max(11).optional(),
});

const OPEN_CHART_INPUT_SCHEMA = z.object({
  year: z.number().int().min(1900).max(2100).optional().describe('出生年（默认公历；若 calendarType=lunar 则为农历年）'),
  month: z.number().int().min(1).max(12).optional().describe('出生月 1-12'),
  day: z.number().int().min(1).max(31).optional().describe('出生日 1-31'),
  calendarType: z.enum(['solar', 'lunar']).optional().describe('历法：solar(公历，默认) | lunar(农历)'),
  isLeapMonth: z.boolean().optional().describe('当 calendarType=lunar 时是否闰月'),
  hour: z
    .number()
    .int()
    .min(0)
    .max(11)
    .optional()
    .describe('出生时辰地支索引 0=子..11=亥（如 6=午时）'),
  isLateZi: z.boolean().optional().describe('是否晚子时（23:00-24:00）'),
  gender: GENDER_SCHEMA.optional().describe('性别 male | female'),
  name: z.string().optional().describe('命主姓名或备注'),
  view: TIME_VIEW_SCHEMA.optional().describe('时间视图：mingpan | daxian | liunian | liuyue | liuri | liushi'),
  liunianYear: z.number().int().min(1900).max(2100).optional().describe('流年目标公历年'),
  liuyueMonth: z.number().int().min(1).max(12).optional().describe('流月农历月份 1-12'),
  liuriDate: z.string().optional().describe('流日公历日期 YYYY-MM-DD'),
  liushiHour: z.number().int().min(0).max(11).optional().describe('流时地支索引 0-11'),
});

const SANCAI_PAYLOAD_SCHEMA = z.object({
  human: z.record(z.string(), z.unknown()).optional(),
  geo: z.record(z.string(), z.unknown()).optional(),
  notes: z.string().optional(),
});

const DIVINE_INPUT_SCHEMA = z.object({
  method: z.enum(['xiaoliuren', 'iching']).describe('起占方式：xiaoliuren(小六壬) | iching(《天纪》易经金钱卦)'),
  question: z.string().optional().describe('所问具体事项（选填）'),
  mode: z.string().optional().describe('小六壬: time|numbers；金钱卦: auto|coins|six_coins|numbers'),
  numbers: z.array(z.number().int()).optional().describe('数字起课/起卦整数数组'),
  coins: z.array(z.number().int()).optional().describe('三钱六摇手录 6 个 6/7/8/9（初爻至上爻）'),
  sixCoins: z.array(z.number().int()).optional().describe('倪师六枚铜板 6 个 0(阴背)/1(阳面)（初爻至上爻）'),
  movingLine: z.number().int().min(1).max(6).optional().describe('动爻位置 1..6（供 six_coins 模式选用）'),
  solarDate: z.string().optional().describe('小六壬指定公历日期 YYYY-MM-DD'),
  hourBranch: z.number().int().min(0).max(11).optional().describe('小六壬指定时辰地支 0(子)..11(亥)'),
});

const CHART_ACTION_INPUT_SCHEMA = z.object({
  action: z.enum([
    'compute',
    'saveProfile',
    'loadProfile',
    'deleteProfile',
    'deleteWebProfile',
    'loadWebProfile',
    'saveSancai',
    'synastry',
    'inspectPalace',
    'inferHour',
    'divine',
  ]),
  birth: BIRTH_OBJECT_SCHEMA.extend({
    calendarType: z.enum(['solar', 'lunar']).optional(),
    isLeapMonth: z.boolean().optional(),
  }).optional(),
  partnerBirth: BIRTH_OBJECT_SCHEMA.extend({
    calendarType: z.enum(['solar', 'lunar']).optional(),
    isLeapMonth: z.boolean().optional(),
  }).optional(),
  relation: z.string().optional(),
  targetYear: z.number().int().min(1900).max(2100).optional(),
  viewState: VIEW_STATE_SCHEMA.optional(),
  profileId: z.string().optional(),
  profileName: z.string().optional(),
  branch: z.number().int().min(0).max(11).optional(),
  sancai: SANCAI_PAYLOAD_SCHEMA.optional(),
  divineInput: DIVINE_INPUT_SCHEMA.optional(),
  inferInput: z
    .object({
      year: z.number().int().min(1900).max(2100),
      month: z.number().int().min(1).max(12),
      day: z.number().int().min(1).max(31),
      gender: GENDER_SCHEMA,
      facts: z.string().optional(),
      hairWhorl: z.enum(['center_left', 'right', 'double']).optional(),
    })
    .optional(),
});

export function createZiweiMcpServer(argv: string[] = process.argv.slice(2)) {
  const dataDir = resolveDataDir(argv);

  const server = new McpServer({
    name: 'ziwei-studio',
    version: '1.0.0',
  });

  // 1. Register interactive Chart UI Resource
  registerAppResource(
    server,
    '紫微斗数交互命盘',
    CHART_RESOURCE_URI,
    {
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: CHART_RESOURCE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: loadChartHtml(argv),
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    }),
  );

  // 2. Primary UI Tool: ziwei_open_chart
  registerAppTool(
    server,
    'ziwei_open_chart',
    {
      title: '紫微命盘',
      description:
        '依倪海厦《天纪·天机道》三合派六档口径排紫微斗数命盘，并在侧边栏/内嵌视图渲染交互式 4×4 古典方盘、三方四正连线与大限流运推演。支持空参数 `{}` 启动（自动加载最近保存命盘或默认示例命盘）。',
      inputSchema: OPEN_CHART_INPUT_SCHEMA,
      _meta: {
        ui: { resourceUri: CHART_RESOURCE_URI },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: '紫微命盘' },
            { type: 'global', title: '紫微命盘' },
          ],
        },
      },
    },
    async (args: z.infer<typeof OPEN_CHART_INPUT_SCHEMA>) => {
      try {
        const store = readProfilesStore(dataDir);
        const resolved = resolveActiveContextState(store, {
          year: args.year,
          month: args.month,
          day: args.day,
          hour: args.hour,
          isLateZi: args.isLateZi,
          gender: args.gender,
          name: args.name,
          calendarType: args.calendarType,
          isLeapMonth: args.isLeapMonth,
        });

        const hasExplicitView =
          args.view !== undefined ||
          args.liunianYear !== undefined ||
          args.liuyueMonth !== undefined ||
          args.liuriDate !== undefined ||
          args.liushiHour !== undefined;

        const targetView: Partial<ViewState> = hasExplicitView
          ? {
              view: args.view ?? resolved.viewState?.view ?? 'mingpan',
              liunianYear: args.liunianYear ?? resolved.viewState?.liunianYear,
              liuyueMonth: args.liuyueMonth ?? resolved.viewState?.liuyueMonth,
              liuriDate: args.liuriDate ?? resolved.viewState?.liuriDate,
              liushiHour: args.liushiHour ?? resolved.viewState?.liushiHour,
            }
          : (resolved.viewState ?? { view: 'mingpan' });

        const payload = buildCompactChartPayload(
          resolved.birthInfo,
          targetView,
          store,
          resolved.isDefaultSample,
          resolved.activeProfileId,
        );

        if (resolved.resolvedFrom === 'explicit' || hasExplicitView) {
          store.activeSession = {
            birthInfo: resolved.birthInfo,
            viewState: payload.viewState,
            activeProfileId: resolved.activeProfileId,
            updatedAt: new Date().toISOString(),
          };
          writeProfilesStore(dataDir, store);
        }

        const headerNote = resolved.isDefaultSample
          ? '[提示] 当前未传入具体生辰且暂无本地存档，已加载默认示例命盘（1990-05-15 午时 男）。用户可在侧边栏表单直接输入自己的生辰重排。\n\n'
          : '';

        return {
          content: [{ type: 'text', text: `${headerNote}${payload.fullChartContext}${payload.sancaiSummary ? `\n\n${payload.sancaiSummary}` : ''}` }],
          structuredContent: payload,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `排盘失败: ${msg}` }],
        };
      }
    },
  );

  // 3. App-only Tool: ziwei_chart_action
  registerAppTool(
    server,
    'ziwei_chart_action',
    {
      title: '紫微交互面板动作',
      description: '供交互式命盘 UI 内部调用：重算命盘/视图、存取本地/Web库命盘档案、保存三才、双盘合参、探查宫位及定生时。',
      inputSchema: CHART_ACTION_INPUT_SCHEMA,
      _meta: {
        ui: { visibility: ['app'] },
      },
    },
    async (args: z.infer<typeof CHART_ACTION_INPUT_SCHEMA>) => {
      try {
        const store = readProfilesStore(dataDir);

        switch (args.action) {
          case 'compute': {
            if (!args.birth) {
              throw new Error('compute 动作需要 birth 参数');
            }
            const birthInfo = convertCalendarBirthInput(args.birth);
            const payload = buildCompactChartPayload(
              birthInfo,
              args.viewState,
              store,
              false,
              args.profileId,
            );
            store.activeSession = {
              birthInfo,
              viewState: payload.viewState,
              activeProfileId: args.profileId,
              updatedAt: new Date().toISOString(),
            };
            writeProfilesStore(dataDir, store);
            return {
              content: [{ type: 'text', text: `已重算命盘：${birthInfo.name || '命主'} (${payload.chart.wuxingJuName})` }],
              structuredContent: payload,
            };
          }

          case 'saveProfile': {
            if (!args.birth) {
              throw new Error('saveProfile 动作需要 birth 参数');
            }
            const birthInfo = convertCalendarBirthInput(args.birth);
            const displayName =
              args.profileName?.trim() ||
              birthInfo.name?.trim() ||
              `${birthInfo.year}-${birthInfo.month}-${birthInfo.day} ${BRANCHES[birthInfo.hour]}时`;
            const savedBirth: BirthInfo = { ...birthInfo, name: displayName };
            const id = args.profileId?.trim() || makeProfileId(savedBirth, displayName);
            const nowIso = new Date().toISOString();
            const existingIdx = store.profiles.findIndex(p => p.id === id);
            const record: SavedProfile = {
              id,
              name: displayName,
              birthInfo: savedBirth,
              updatedAt: nowIso,
              source: 'local',
            };
            if (existingIdx >= 0) {
              store.profiles[existingIdx] = record;
            } else {
              store.profiles.unshift(record);
            }
            store.lastProfileId = id;
            const payload = buildCompactChartPayload(
              savedBirth,
              args.viewState,
              store,
              false,
              id,
            );
            store.activeSession = {
              birthInfo: savedBirth,
              viewState: payload.viewState,
              activeProfileId: id,
              updatedAt: nowIso,
            };
            writeProfilesStore(dataDir, store);
            return {
              content: [{ type: 'text', text: `已保存命盘档案「${displayName}」` }],
              structuredContent: payload,
            };
          }

          case 'loadProfile': {
            if (!args.profileId) {
              throw new Error('loadProfile 动作需要 profileId 参数');
            }
            const found = store.profiles.find(p => p.id === args.profileId);
            if (!found) {
              throw new Error(`未找到命盘档案: ${args.profileId}`);
            }
            store.lastProfileId = found.id;
            const payload = buildCompactChartPayload(
              found.birthInfo,
              args.viewState,
              store,
              false,
              found.id,
            );
            store.activeSession = {
              birthInfo: found.birthInfo,
              viewState: payload.viewState,
              activeProfileId: found.id,
              updatedAt: new Date().toISOString(),
            };
            writeProfilesStore(dataDir, store);
            return {
              content: [{ type: 'text', text: `已加载命盘档案「${found.name}」` }],
              structuredContent: payload,
            };
          }

          case 'loadWebProfile': {
            if (!args.profileId) {
              throw new Error('loadWebProfile 动作需要 profileId 参数');
            }
            const { webProfiles } = readWebProfilesFromSqlite();
            const found = webProfiles.find(p => p.id === args.profileId);
            if (!found) {
              throw new Error(`未在 Web 同步库找到档案: ${args.profileId}`);
            }
            const cKey = makeChartKey(found.birthInfo);
            if (found.sancai && !(store.sancaiByChartKey && store.sancaiByChartKey[cKey])) {
              store.sancaiByChartKey = store.sancaiByChartKey ?? {};
              store.sancaiByChartKey[cKey] = {
                human: found.sancai.human,
                geo: found.sancai.geo,
                updatedAt: new Date().toISOString(),
              };
            }
            const payload = buildCompactChartPayload(
              found.birthInfo,
              args.viewState,
              store,
              false,
              found.id,
            );
            store.activeSession = {
              birthInfo: found.birthInfo,
              viewState: payload.viewState,
              activeProfileId: found.id,
              updatedAt: new Date().toISOString(),
            };
            writeProfilesStore(dataDir, store);
            return {
              content: [{ type: 'text', text: `已从 Web 档案库载入「${found.name}」` }],
              structuredContent: payload,
            };
          }

          case 'saveSancai': {
            const targetBirth = args.birth
              ? convertCalendarBirthInput(args.birth)
              : resolveActiveContextState(store).birthInfo;
            const cKey = makeChartKey(targetBirth);
            store.sancaiByChartKey = store.sancaiByChartKey ?? {};
            store.sancaiByChartKey[cKey] = {
              human: (args.sancai?.human as HumanProfile | undefined) ?? undefined,
              geo: (args.sancai?.geo as GeoProfile | undefined) ?? undefined,
              notes: typeof args.sancai?.notes === 'string' ? args.sancai.notes.trim() : undefined,
              updatedAt: new Date().toISOString(),
            };
            const payload = buildCompactChartPayload(
              targetBirth,
              args.viewState,
              store,
              false,
              args.profileId,
            );
            store.activeSession = {
              birthInfo: targetBirth,
              viewState: payload.viewState,
              activeProfileId: args.profileId,
              updatedAt: new Date().toISOString(),
            };
            writeProfilesStore(dataDir, store);
            return {
              content: [{ type: 'text', text: '已保存三才人·地档案并同步至当前命盘上下文' }],
              structuredContent: payload,
            };
          }

          case 'synastry': {
            const primaryBirth = args.birth
              ? convertCalendarBirthInput(args.birth)
              : resolveActiveContextState(store).birthInfo;
            if (!args.partnerBirth) {
              throw new Error('synastry 动作需要 partnerBirth 参数');
            }
            const partnerBirth = convertCalendarBirthInput(args.partnerBirth);
            const chartA = generateChart(primaryBirth);
            const chartB = generateChart(partnerBirth);
            const { relation, requested } = mapSynastryRelation(args.relation);
            const analysis = analyzeSynastry(chartA, chartB, {
              relation,
              targetYear: args.targetYear,
              labelA: primaryBirth.name || '命主',
              labelB: partnerBirth.name || '合盘对象',
            });
            const diagnosisText = formatSynastryDiagnosis(analysis);
            return {
              content: [{ type: 'text', text: diagnosisText }],
              structuredContent: {
                synastry: {
                  requestedRelation: requested,
                  diagnosisText,
                  summary: analysis.headline,
                  relation: analysis.relation,
                  riskYears: analysis.sharedYears,
                  analysis,
                },
              },
            };
          }

          case 'deleteProfile': {
            if (!args.profileId) {
              throw new Error('deleteProfile 动作需要 profileId 参数');
            }
            store.profiles = store.profiles.filter(p => p.id !== args.profileId);
            if (store.lastProfileId === args.profileId) {
              store.lastProfileId = store.profiles[0]?.id;
            }
            if (store.activeSession?.activeProfileId === args.profileId) {
              store.activeSession = undefined;
            }
            writeProfilesStore(dataDir, store);

            const nextProfile =
              (store.lastProfileId && store.profiles.find(p => p.id === store.lastProfileId)) ||
              store.profiles[0];
            const birthInfo = nextProfile ? nextProfile.birthInfo : DEFAULT_SHOWCASE_BIRTH;
            const payload = buildCompactChartPayload(
              birthInfo,
              args.viewState,
              store,
              !nextProfile,
              nextProfile?.id,
            );
            return {
              content: [{ type: 'text', text: `已删除档案 ${args.profileId}` }],
              structuredContent: payload,
            };
          }

          case 'deleteWebProfile': {
            if (!args.profileId) {
              throw new Error('deleteWebProfile 动作需要 profileId 参数');
            }
            deleteWebProfileFromSqlite(args.profileId);
            if (store.activeSession?.activeProfileId === args.profileId) {
              store.activeSession = undefined;
              writeProfilesStore(dataDir, store);
            }

            let birthInfo: BirthInfo;
            let nextProfileId: string | undefined;
            let isDefaultSample = false;

            if (store.activeSession?.birthInfo) {
              birthInfo = store.activeSession.birthInfo;
              nextProfileId = store.activeSession.activeProfileId;
            } else {
              const nextLocal =
                (store.lastProfileId && store.profiles.find(p => p.id === store.lastProfileId)) ||
                store.profiles[0];
              const nextWeb = nextLocal ? undefined : readWebProfilesFromSqlite().webProfiles[0];
              if (nextLocal) {
                birthInfo = nextLocal.birthInfo;
                nextProfileId = nextLocal.id;
              } else if (nextWeb) {
                birthInfo = nextWeb.birthInfo;
                nextProfileId = nextWeb.id;
              } else {
                birthInfo = DEFAULT_SHOWCASE_BIRTH;
                isDefaultSample = true;
              }
            }

            const payload = buildCompactChartPayload(
              birthInfo,
              args.viewState,
              store,
              isDefaultSample,
              nextProfileId,
            );
            return {
              content: [{ type: 'text', text: `已删除 Web 同步档案 ${args.profileId}` }],
              structuredContent: payload,
            };
          }

          case 'inspectPalace': {
            if (!args.birth || typeof args.branch !== 'number') {
              throw new Error('inspectPalace 动作需要 birth 和 branch 参数');
            }
            const birthInfo = normalizeBirthInfo(args.birth, DEFAULT_SHOWCASE_BIRTH);
            const chart = generateChart(birthInfo);
            const inspection = buildPalaceInspection(chart, args.branch, args.viewState);
            return {
              content: [
                {
                  type: 'text',
                  text: `宫位探查：${inspection.palace.name}[${inspection.ganzhi}]（星系命中 ${inspection.starSystems.length} 条，原子规则 ${inspection.atomicRules.length} 条）`,
                },
              ],
              structuredContent: { inspection },
            };
          }

          case 'inferHour': {
            if (!args.inferInput) {
              throw new Error('inferHour 动作需要 inferInput 参数');
            }
            assertValidSolarDate(
              args.inferInput.year,
              args.inferInput.month,
              args.inferInput.day,
            );
            const inferReq = parseFactsIntoInferenceInput(
              {
                year: args.inferInput.year,
                month: args.inferInput.month,
                day: args.inferInput.day,
                gender: args.inferInput.gender,
                hairWhorl: args.inferInput.hairWhorl,
              },
              args.inferInput.facts,
            );
            const result = inferBirthHours(inferReq);
            const compactCandidates = result.candidates.map(c => ({
              hour: c.hour,
              branchName: c.branchName,
              timeRange: c.timeRange,
              score: c.score,
              mingPalaceLabel: c.mingPalaceLabel,
              shenPalaceLabel: c.shenPalaceLabel,
              fuMuPalaceLabel: c.fuMuPalaceLabel,
              matchedEvidence: c.matchedEvidence,
              conflicts: c.conflicts,
            }));
            return {
              content: [
                {
                  type: 'text',
                  text: `12 时辰盲推定盘完成，Top 候选：${result.top3.map(c => `${c.branchName}时(${c.score}分)`).join('、')}`,
                },
              ],
              structuredContent: {
                top3: compactCandidates.slice(0, 3),
                candidates12: compactCandidates,
                distinguishingQuestions: result.distinguishingQuestions,
              },
            };
          }

          case 'divine': {
            if (!args.divineInput) {
              throw new Error('divine 动作需要 divineInput 参数');
            }
            const di = args.divineInput;
            if (di.method === 'xiaoliuren') {
              const raw = castXiaoLiuRen({
                mode: di.mode === 'numbers' ? 'numbers' : 'time',
                numbers: di.numbers?.length === 3 ? (di.numbers as [number, number, number]) : undefined,
                solarDate: di.solarDate,
                hourBranch: di.hourBranch,
                question: di.question,
              });
              const text = formatXiaoLiuRenText(raw);
              return {
                content: [{ type: 'text', text }],
                structuredContent: {
                  divination: {
                    method: 'xiaoliuren',
                    summary: raw.summary,
                    text,
                    raw,
                  },
                },
              };
            }
            const raw = castJinQianGua({
              mode:
                di.mode === 'coins' || di.mode === 'six_coins' || di.mode === 'numbers' || di.mode === 'auto'
                  ? di.mode
                  : undefined,
              coins: di.coins,
              sixCoins: di.sixCoins,
              numbers: di.numbers,
              movingLine: di.movingLine,
              question: di.question,
            });
            const text = formatJinQianGuaText(raw);
            return {
              content: [{ type: 'text', text }],
              structuredContent: {
                divination: {
                  method: 'iching',
                  summary: raw.summary,
                  text,
                  raw,
                },
              },
            };
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `动作执行失败: ${msg}` }],
        };
      }
    },
  );

  // 4. Model-visible tool: ziwei_infer_hour
  server.registerTool(
    'ziwei_infer_hour',
    {
      title: '盲推定生时',
      description:
        '当已知公历出生年月日与性别但缺少准确出生时辰时，依《天机道》遍历 12 时辰盘，结合发旋、外貌、性格、双亲、职业与关键流年事件筛选最吻合时辰或输出全天 12 盘骨架对照。',
      inputSchema: z.object({
        year: z.number().int().min(1900).max(2100),
        month: z.number().int().min(1).max(12),
        day: z.number().int().min(1).max(31),
        gender: GENDER_SCHEMA,
        facts: z
          .string()
          .optional()
          .describe('生活/性格/相貌/父母/恋爱或变故年份线索，分号或逗号分隔'),
        hairWhorl: z
          .enum(['center_left', 'right', 'double'])
          .optional()
          .describe('头顶发旋位置：center_left(居中偏左) | right(偏右) | double(双旋)'),
        all12: z.boolean().optional().describe('是否输出全部 12 时辰骨架对照'),
      }),
    },
    async args => {
      try {
        assertValidSolarDate(args.year, args.month, args.day);
        const input = parseFactsIntoInferenceInput(
          {
            year: args.year,
            month: args.month,
            day: args.day,
            gender: args.gender,
            hairWhorl: args.hairWhorl,
          },
          args.facts,
        );
        const result = inferBirthHours(input);

        const compactAll = result.candidates.map(c => ({
          hour: c.hour,
          branchName: c.branchName,
          timeRange: c.timeRange,
          score: c.score,
          mingPalaceLabel: c.mingPalaceLabel,
          shenPalaceLabel: c.shenPalaceLabel,
          fuMuPalaceLabel: c.fuMuPalaceLabel,
          matchedEvidence: c.matchedEvidence,
          conflicts: c.conflicts,
        }));

        const listToFormat = args.all12
          ? compactAll.slice().sort((a, b) => a.hour - b.hour)
          : compactAll.slice(0, 3);

        const lines: string[] = [
          `【盲推定生时分析】${args.year}-${args.month}-${args.day} (${args.gender === 'male' ? '男' : '女'})`,
          args.facts ? `线索: ${args.facts}` : '线索: 未提供具体事件线索（建议补充发旋/父母/近视/重大恋爱或变故年份）',
          '',
          args.all12 ? '一、十二时辰全盘骨架对照：' : '一、高匹配候选时辰（Top 3）：',
          ...listToFormat.map(
            (c, i) =>
              `${i + 1}. ${c.branchName}时 (${c.timeRange}) [得分 ${c.score}] | 命:${c.mingPalaceLabel} | 身:${c.shenPalaceLabel} | 父:${c.fuMuPalaceLabel}${c.matchedEvidence.length ? ` | 吻合:${c.matchedEvidence.join('；')}` : ''}`,
          ),
          '',
          '二、向命主核验的区分问题：',
          ...result.distinguishingQuestions.map((q, i) => `${i + 1}. ${q}`),
        ];

        return {
          content: [{ type: 'text', text: lines.join('\n') }],
          structuredContent: {
            top3: compactAll.slice(0, 3),
            ...(args.all12 ? { all12: compactAll } : {}),
            distinguishingQuestions: result.distinguishingQuestions,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `定生时失败: ${msg}` }],
        };
      }
    },
  );

  // 5. Model-visible tool: ziwei_synastry
  server.registerTool(
    'ziwei_synastry',
    {
      title: '双盘合参',
      description:
        '确定性双盘合参引擎：计算双方命迁/身宫轴线互扣、夫妻/官禄/财帛对接、双煞共振、大限压力同步与近四年同步流年扫描。',
      inputSchema: z.object({
        yearA: z.number().int().min(1900).max(2100),
        monthA: z.number().int().min(1).max(12),
        dayA: z.number().int().min(1).max(31),
        hourA: z.number().int().min(0).max(11),
        genderA: GENDER_SCHEMA,
        isLateZiA: z.boolean().optional(),
        nameA: z.string().optional(),
        yearB: z.number().int().min(1900).max(2100),
        monthB: z.number().int().min(1).max(12),
        dayB: z.number().int().min(1).max(31),
        hourB: z.number().int().min(0).max(11),
        genderB: GENDER_SCHEMA,
        isLateZiB: z.boolean().optional(),
        nameB: z.string().optional(),
        relation: z
          .enum([
            'love',
            'business',
            'family',
            'spouse',
            'partner',
            'parent_child',
            'boss_subordinate',
            'crush',
            'friend',
          ])
          .optional(),
        targetYear: z.number().int().min(1900).max(2100).optional(),
      }),
    },
    async args => {
      try {
        const chartA = generateChart({
          year: args.yearA,
          month: args.monthA,
          day: args.dayA,
          hour: args.hourA,
          isLateZi: args.isLateZiA,
          gender: args.genderA,
          name: args.nameA,
        });
        const chartB = generateChart({
          year: args.yearB,
          month: args.monthB,
          day: args.dayB,
          hour: args.hourB,
          isLateZi: args.isLateZiB,
          gender: args.genderB,
          name: args.nameB,
        });
        const { relation, requested } = mapSynastryRelation(args.relation);
        const analysis = analyzeSynastry(chartA, chartB, {
          relation,
          targetYear: args.targetYear,
          labelA: args.nameA,
          labelB: args.nameB,
        });
        const text = formatSynastryDiagnosis(analysis);
        return {
          content: [{ type: 'text', text }],
          structuredContent: {
            requestedRelation: requested,
            analysis,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `双盘合参失败: ${msg}` }],
        };
      }
    },
  );

  // 6. Model-visible tool: ziwei_search_library
  server.registerTool(
    'ziwei_search_library',
    {
      title: '检索《天机道》原典与康奈尔笔记',
      description:
        '离线极速检索 832 条《天机道》原典原子规则、视频精读康奈尔笔记以及本地 SQLite/典籍动态库片段（当 data/ziwei.db 缺席时自动优雅降级）。',
      inputSchema: z.object({
        query: z.string().min(1).describe('检索关键词或问题，如「廉贞化忌」「夫妻宫空宫」「太阳落陷」'),
        year: z.number().int().min(1900).max(2100).optional(),
        month: z.number().int().min(1).max(12).optional(),
        day: z.number().int().min(1).max(31).optional(),
        hour: z.number().int().min(0).max(11).optional(),
        isLateZi: z.boolean().optional(),
        gender: GENDER_SCHEMA.optional(),
        limit: z.number().int().min(1).max(15).optional(),
      }),
    },
    async args => {
      try {
        const limit = args.limit ?? 6;
        const store = readProfilesStore(dataDir);
        const resolved = resolveActiveContextState(store, {
          year: args.year,
          month: args.month,
          day: args.day,
          hour: args.hour,
          isLateZi: args.isLateZi,
          gender: args.gender,
        });
        const hasExplicitChart = resolved.resolvedFrom === 'explicit';
        const birthInfo = resolved.birthInfo;

        const chart = generateChart(birthInfo);
        const atomicRules = matchAtomicRules(chart, args.query, { limit });
        const knowledgeEntries = retrieveKnowledge(chart, {
          query: args.query,
          limit: Math.max(limit, 8),
        });
        const citations = toKnowledgeCitations(knowledgeEntries).slice(0, limit);

        const dbPath = resolveLibraryDbPath();
        let dynamicSnippets: ReturnType<typeof retrieveDynamicLibrarySnippets> = [];
        let librarySourceMode = 'in-memory-fallback';

        if (dbPath) {
          process.env.ZIWEI_DB_PATH = dbPath;
          librarySourceMode = `sqlite:${dbPath}`;
          dynamicSnippets = retrieveDynamicLibrarySnippets(args.query, chart, {
            limit: Math.min(limit, 6),
            db: sqliteDb,
            forceScan: false,
            includeCornellNotes: true,
          });
        } else {
          dynamicSnippets = retrieveDynamicLibrarySnippets(args.query, chart, {
            limit: Math.min(limit, 6),
            db: getFallbackNoDbAdapter(),
            forceScan: false,
            includeCornellNotes: true,
          });
        }

        const sections: string[] = [
          `【检索关键词】${args.query}${hasExplicitChart ? '' : '（未传具体生辰，已附带当前/示例盘特征辅助加权）'}`,
          '',
          `一、原典原子规则命中 (${atomicRules.length} 条)：`,
          atomicRules.length > 0
            ? atomicRules
                .map((r, i) => `${i + 1}. [${r.source}] ${r.title}：${r.verdict}\n   原文：「${r.quote}」`)
                .join('\n')
            : '（无匹配原子规则）',
          '',
          `二、视频精读康奈尔笔记 (${citations.length} 条)：`,
          knowledgeEntries.length > 0
            ? formatKnowledgeForPrompt(knowledgeEntries.slice(0, limit))
            : '（无匹配视频条目）',
          '',
          `三、全量教材/典籍库片段 (${dynamicSnippets.length} 条 · ${librarySourceMode})：`,
          dynamicSnippets.length > 0
            ? dynamicSnippets
                .map(
                  (s, i) =>
                    `${i + 1}. [${s.category} · ${s.title}${s.heading ? ` / ${s.heading}` : ''}]\n${s.snippet}`,
                )
                .join('\n\n')
            : '（当前环境未挂载本地典籍 SQLite 库，以上原子规则与康奈尔笔记完整可用）',
        ];

        return {
          content: [{ type: 'text', text: sections.join('\n') }],
          structuredContent: {
            query: args.query,
            librarySourceMode,
            atomicRules: atomicRules.map(r => ({
              id: r.id,
              title: r.title,
              verdict: r.verdict,
              quote: r.quote.length > 220 ? `${r.quote.slice(0, 219)}…` : r.quote,
              source: r.source,
              tier: r.tier,
            })),
            knowledgeCitations: citations,
            dynamicSnippets,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `知识库检索失败: ${msg}` }],
        };
      }
    },
  );

  // 7. Model-visible tool: ziwei_audit_draft
  server.registerTool(
    'ziwei_audit_draft',
    {
      title: '零Token红队质量审计',
      description:
        '对紫微解盘草稿执行 6 道零 Token 确定性红队审计门禁（星曜庙陷四化幻觉、紧接下一大限警报、巴纳姆废话黑名单、三合飞星混流、引用出处核验、医疗绝对化红线）。生辰参数可省略，省略时自动对齐侧边栏当前激活命盘。',
      inputSchema: z.object({
        year: z.number().int().min(1900).max(2100).optional(),
        month: z.number().int().min(1).max(12).optional(),
        day: z.number().int().min(1).max(31).optional(),
        hour: z.number().int().min(0).max(11).optional(),
        gender: GENDER_SCHEMA.optional(),
        isLateZi: z.boolean().optional(),
        draftText: z.string().describe('待审计的紫微解盘草稿文本'),
        injectedContext: z.string().optional().describe('解盘时实际注入的上下文原文，用于校验引用标签'),
        allowedTags: z.array(z.string()).optional().describe('额外允许的引用标签'),
        strictCitations: z.boolean().optional().describe('是否将未落地引用视为硬错误'),
        view: TIME_VIEW_SCHEMA.optional(),
        liunianYear: z.number().int().min(1900).max(2100).optional(),
      }),
    },
    async args => {
      try {
        const store = readProfilesStore(dataDir);
        const resolved = resolveActiveContextState(store, {
          year: args.year,
          month: args.month,
          day: args.day,
          hour: args.hour,
          isLateZi: args.isLateZi,
          gender: args.gender,
        });
        const chart = generateChart(resolved.birthInfo);
        const result = auditReadingDraft(chart, args.draftText, {
          ...(args.injectedContext !== undefined ? { injectedContext: args.injectedContext } : {}),
          ...(args.allowedTags !== undefined ? { allowedTags: args.allowedTags } : {}),
          ...(args.strictCitations !== undefined ? { strictCitations: args.strictCitations } : {}),
          ...(args.view !== undefined ? { view: args.view } : {}),
          ...(args.liunianYear !== undefined ? { liunianYear: args.liunianYear } : {}),
        });

        const lines = [
          result.passed ? `[PASS] ${result.summary}` : `[FAIL] ${result.summary}`,
        ];
        if (result.errors.length > 0) {
          lines.push('', '错误 (Errors):');
          result.errors.forEach((e, idx) =>
            lines.push(
              `  ${idx + 1}. [${e.gate}/${e.code}] ${e.message}${e.excerpt ? ` | 片段: "${e.excerpt}"` : ''}`,
            ),
          );
        }
        if (result.warnings.length > 0) {
          lines.push('', '提醒 (Warnings):');
          result.warnings.forEach((w, idx) =>
            lines.push(
              `  ${idx + 1}. [${w.gate}/${w.code}] ${w.message}${w.excerpt ? ` | 片段: "${w.excerpt}"` : ''}`,
            ),
          );
        }

        return {
          content: [{ type: 'text', text: lines.join('\n') }],
          structuredContent: {
            resolvedFrom: resolved.resolvedFrom,
            birthInfo: resolved.birthInfo,
            passed: result.passed,
            score: result.score,
            summary: result.summary,
            errors: result.errors,
            warnings: result.warnings,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `红队审计失败: ${msg}` }],
        };
      }
    },
  );

  // 8. Model-visible tool: ziwei_sancai
  server.registerTool(
    'ziwei_sancai',
    {
      title: '天人地三才确定性合参',
      description:
        '结合紫微命盘（天）、个人发旋/婚恋/职业/体征（人）与现居城市/阳宅坐向/厨厕方位（地），输出确定性八卦九宫诊断、发旋生时核验与《地脉道》《人间道》避忌方位指南。',
      inputSchema: z.object({
        year: z.number().int().min(1900).max(2100).optional(),
        month: z.number().int().min(1).max(12).optional(),
        day: z.number().int().min(1).max(31).optional(),
        hour: z.number().int().min(0).max(11).optional(),
        isLateZi: z.boolean().optional(),
        gender: GENDER_SCHEMA.optional(),
        human: z.record(z.string(), z.unknown()).optional(),
        geo: z.record(z.string(), z.unknown()).optional(),
        query: z.string().optional(),
      }),
    },
    async args => {
      try {
        const store = readProfilesStore(dataDir);
        const resolved = resolveActiveContextState(store, {
          year: args.year,
          month: args.month,
          day: args.day,
          hour: args.hour,
          isLateZi: args.isLateZi,
          gender: args.gender,
        });
        const chart = generateChart(resolved.birthInfo);
        const cKey = makeChartKey(resolved.birthInfo);
        const stored = store.sancaiByChartKey?.[cKey];
        const human = (args.human as HumanProfile | undefined) ?? stored?.human;
        const geo = (args.geo as GeoProfile | undefined) ?? stored?.geo;

        const analysis = analyzeSancai(chart, { human, geo });
        const sancaiContext = buildSancaiContext(chart, { human, geo }, analysis, {
          includeBaseChartDirections: true,
        });
        const knowledge = retrieveSancaiKnowledge(chart, {
          query: args.query ?? '阳宅 方位 脏腑',
          human,
          geo,
          analysis,
        });
        const knowledgeText = formatSancaiKnowledgeForPrompt(knowledge);

        return {
          content: [
            {
              type: 'text',
              text: `${sancaiContext}${knowledgeText ? `\n\n【三才原典参考】\n${knowledgeText}` : ''}`,
            },
          ],
          structuredContent: {
            resolvedFrom: resolved.resolvedFrom,
            birthInfo: resolved.birthInfo,
            analysis,
            sancaiContext,
            knowledgeCount: knowledge.length,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `三才合参失败: ${msg}` }],
        };
      }
    },
  );

  // 9. Model-visible tool: ziwei_build_dossier
  server.registerTool(
    'ziwei_build_dossier',
    {
      title: '极限会诊全量底稿打包器',
      description:
        '零外部 API 一键组装极限宗师会诊所需的全部确定性底稿：完整十二宫与宗师推理、多流年与过往事件精确回溯时间轴、三才人地诊断、Top 10 原典原子规则、Top 12 康奈尔笔记与 SQLite 全量典籍原文。',
      inputSchema: z.object({
        year: z.number().int().min(1900).max(2100).optional(),
        month: z.number().int().min(1).max(12).optional(),
        day: z.number().int().min(1).max(31).optional(),
        hour: z.number().int().min(0).max(11).optional(),
        isLateZi: z.boolean().optional(),
        gender: GENDER_SCHEMA.optional(),
        query: z.string().optional().describe('本次提问主题或关注事件（用于多流年回溯与精准检索）'),
        userFacts: z.string().optional().describe('用户已给出的现实背景线索（自动并入多流年回溯）'),
        view: TIME_VIEW_SCHEMA.optional(),
        liunianYear: z.number().int().min(1900).max(2100).optional(),
      }),
    },
    async args => {
      try {
        const store = readProfilesStore(dataDir);
        const resolved = resolveActiveContextState(store, {
          year: args.year,
          month: args.month,
          day: args.day,
          hour: args.hour,
          isLateZi: args.isLateZi,
          gender: args.gender,
        });
        const birthInfo = resolved.birthInfo;
        const chart = generateChart(birthInfo);
        const view: TimeView = args.view ?? resolved.viewState?.view ?? 'mingpan';
        const anchorYear = args.liunianYear ?? resolved.viewState?.liunianYear ?? new Date().getFullYear();

        const chartContext = buildChartContext(chart, {
          view: view as ChartViewMode,
          liunianYear: anchorYear,
          liuyueMonth: resolved.viewState?.liuyueMonth,
          liuriDate: resolved.viewState?.liuriDate,
          liushiHour: resolved.viewState?.liushiHour,
        });

        const multiYearTimeline = buildMultiYearTransitTimeline(chart, {
          anchorYear,
          queryTexts: [args.query ?? '', args.userFacts ?? ''].filter(Boolean),
        });

        const cKey = makeChartKey(birthInfo);
        const storedSancai = store.sancaiByChartKey?.[cKey];
        const { webSancaiByChartKey } = readWebProfilesFromSqlite();
        const webSancai = Object.entries(webSancaiByChartKey).find(([k]) =>
          k.includes(`${birthInfo.year}-${birthInfo.month}-${birthInfo.day}`),
        )?.[1];
        const human = storedSancai?.human ?? webSancai?.human;
        const geo = storedSancai?.geo ?? webSancai?.geo;
        const sancaiAnalysis = analyzeSancai(chart, { human, geo });
        const hasSancai = sancaiAnalysis.hasHumanInput || sancaiAnalysis.hasGeoInput || Boolean(storedSancai?.notes);
        const sancaiContext = hasSancai
          ? `${buildSancaiContext(chart, { human, geo }, sancaiAnalysis, { includeBaseChartDirections: true })}${storedSancai?.notes ? `\n补充现实背景：${storedSancai.notes}` : ''}`
          : '';

        const searchQ = args.query?.trim() || '命宫 夫妻 财帛 官禄 化忌 大限';
        const atomicRules = matchAtomicRules(chart, searchQ, { limit: 10 });
        const knowledgeEntries = retrieveKnowledge(chart, {
          query: searchQ,
          view: view as ChartViewMode,
          limit: 12,
          maxChars: 4200,
        });

        const dbPath = resolveLibraryDbPath();
        let dynamicSnippets: ReturnType<typeof retrieveDynamicLibrarySnippets> = [];
        let librarySourceMode = 'in-memory-fallback';
        if (dbPath) {
          process.env.ZIWEI_DB_PATH = dbPath;
          librarySourceMode = `sqlite:${dbPath}`;
          dynamicSnippets = retrieveDynamicLibrarySnippets(searchQ, chart, {
            limit: 8,
            maxChars: 3600,
            db: sqliteDb,
            forceScan: false,
            includeCornellNotes: true,
          });
        } else {
          dynamicSnippets = retrieveDynamicLibrarySnippets(searchQ, chart, {
            limit: 8,
            maxChars: 3600,
            db: getFallbackNoDbAdapter(),
            forceScan: false,
            includeCornellNotes: true,
          });
        }

        const dossierParts = [
          chartContext,
          multiYearTimeline ? `\n---\n${multiYearTimeline}` : '',
          sancaiContext ? `\n---\n【三才人·地确定性档案】\n${sancaiContext}` : '',
          `\n---\n【Top ${atomicRules.length} 原典原子规则命中】\n${atomicRules.map((r, i) => `${i + 1}. [${r.source}] ${r.title}：${r.verdict}\n   原文：「${r.quote}」`).join('\n')}`,
          `\n---\n【Top ${knowledgeEntries.length} 《天纪》康奈尔精读笔记】\n${formatKnowledgeForPrompt(knowledgeEntries)}`,
          dynamicSnippets.length > 0
            ? `\n---\n【全量本地教材与典籍补充 (${dynamicSnippets.length} 条 · ${librarySourceMode})】\n${dynamicSnippets.map((s, i) => `${i + 1}. [${s.category} · ${s.title}]\n${s.snippet}`).join('\n\n')}`
            : '',
        ].filter(Boolean);

        return {
          content: [{ type: 'text', text: dossierParts.join('\n') }],
          structuredContent: {
            resolvedFrom: resolved.resolvedFrom,
            birthInfo,
            viewState: { view, anchorYear },
            librarySourceMode,
            counts: {
              atomicRules: atomicRules.length,
              knowledgeEntries: knowledgeEntries.length,
              dynamicSnippets: dynamicSnippets.length,
            },
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `构建极限会诊底稿失败: ${msg}` }],
        };
      }
    },
  );

  // 9. Model-visible tool: ziwei_divine (XiaoLiuRen + TianJi JinQianGua)
  server.registerTool(
    'ziwei_divine',
    {
      title: '小六壬与《天纪》易经金钱卦快占',
      description:
        '确定性急事快占工具：支持「小六壬」（按当下农历时辰或报 3 个数秒断大安/留连/速喜/赤口/小吉/空亡）与《天纪·人间道》「易经金钱卦」（支持三钱六摇、倪师六枚铜板、手录 6/7/8/9 或先天数起卦，返回本卦/互卦/变卦及《人间道》原典摘要）。',
      inputSchema: DIVINE_INPUT_SCHEMA,
    },
    async args => {
      try {
        if (args.method === 'xiaoliuren') {
          const raw = castXiaoLiuRen({
            mode: args.mode === 'numbers' ? 'numbers' : 'time',
            numbers: args.numbers?.length === 3 ? (args.numbers as [number, number, number]) : undefined,
            solarDate: args.solarDate,
            hourBranch: args.hourBranch,
            question: args.question,
          });
          const text = formatXiaoLiuRenText(raw);
          return {
            content: [{ type: 'text', text }],
            structuredContent: {
              method: 'xiaoliuren',
              summary: raw.summary,
              text,
              raw,
            },
          };
        }

        const raw = castJinQianGua({
          mode:
            args.mode === 'coins' ||
            args.mode === 'six_coins' ||
            args.mode === 'numbers' ||
            args.mode === 'auto'
              ? args.mode
              : undefined,
          coins: args.coins,
          sixCoins: args.sixCoins,
          numbers: args.numbers,
          movingLine: args.movingLine,
          question: args.question,
        });
        const text = formatJinQianGuaText(raw);
        return {
          content: [{ type: 'text', text }],
          structuredContent: {
            method: 'iching',
            summary: raw.summary,
            text,
            raw,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `起占失败: ${msg}` }],
        };
      }
    },
  );

  return server;
}

async function main() {
  const server = createZiweiMcpServer(process.argv.slice(2));
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntrypoint = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  const resolved = path.resolve(entry);
  return resolved.endsWith(`${path.sep}server.ts`) || resolved.endsWith(`${path.sep}server.mjs`);
})();

if (isEntrypoint) {
  main().catch(err => {
    console.error('[ziwei-mcp-server error]', err);
    process.exit(1);
  });
}
