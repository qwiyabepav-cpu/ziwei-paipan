import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { BRANCHES, STEMS } from '../lib/ziwei/constants';
import { buildChartContext, type ChartViewMode } from '../lib/ziwei/context';
import {
  analyzeChartDeep,
  formatMasterDiagnosis,
} from '../lib/ziwei/inference-engine';
import {
  formatKnowledgeForPrompt,
  retrieveKnowledge,
  toKnowledgeCitations,
} from '../lib/ziwei/knowledge';
import { detectPatterns } from '../lib/ziwei/patterns';
import { auditReadingDraft } from '../lib/ziwei/redteam-audit';
import type { HairWhorlType } from '../lib/ziwei/sancai';
import {
  analyzeSynastry,
  formatSynastryDiagnosis,
  type SynastryRelation,
} from '../lib/ziwei/synastry';
import { computeTransitInfo, type TimeView } from '../lib/ziwei/transit';
import type { BirthInfo, Palace, ZiweiChart } from '../lib/ziwei/types';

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
}

interface ProfilesStore {
  lastProfileId?: string;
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
    return { profiles: [] };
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
    return {
      lastProfileId: typeof parsed.lastProfileId === 'string' ? parsed.lastProfileId : undefined,
      profiles,
    };
  } catch {
    return { profiles: [] };
  }
}

function writeProfilesStore(dataDir: string, store: ProfilesStore): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(getProfilesFilePath(dataDir), JSON.stringify(store, null, 2), 'utf8');
}

function makeProfileId(birth: BirthInfo, name: string): string {
  const slug = `${birth.year}-${birth.month}-${birth.day}-${birth.hour}-${birth.isLateZi ? 'lz' : 'ez'}-${birth.gender}`;
  const cleanName = name.replace(/[^\p{L}\p{N}_-]+/gu, '').slice(0, 16);
  return cleanName ? `${slug}-${cleanName}` : slug;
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

  return {
    chart,
    transit,
    patterns,
    diagnosisSummary,
    starSystems,
    atomicRules,
    viewState,
    savedProfiles: store.profiles,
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
  year: z.number().int().min(1900).max(2100).optional().describe('公历出生年（如 1990）'),
  month: z.number().int().min(1).max(12).optional().describe('公历出生月 1-12'),
  day: z.number().int().min(1).max(31).optional().describe('公历出生日 1-31'),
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

const CHART_ACTION_INPUT_SCHEMA = z.object({
  action: z.enum([
    'compute',
    'saveProfile',
    'loadProfile',
    'deleteProfile',
    'inspectPalace',
    'inferHour',
  ]),
  birth: BIRTH_OBJECT_SCHEMA.optional(),
  viewState: VIEW_STATE_SCHEMA.optional(),
  profileId: z.string().optional(),
  profileName: z.string().optional(),
  branch: z.number().int().min(0).max(11).optional(),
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
        const hasBirthInput =
          typeof args.year === 'number' &&
          typeof args.month === 'number' &&
          typeof args.day === 'number';

        let birthInfo: BirthInfo;
        let isDefaultSample = false;
        let activeProfileId: string | undefined;

        if (hasBirthInput) {
          birthInfo = normalizeBirthInfo(
            {
              year: args.year,
              month: args.month,
              day: args.day,
              hour: args.hour,
              isLateZi: args.isLateZi,
              gender: args.gender,
              name: args.name,
            },
            {
              ...DEFAULT_SHOWCASE_BIRTH,
              name: args.name?.trim() || '命盘',
            },
          );
        } else {
          const lastSaved =
            (store.lastProfileId && store.profiles.find(p => p.id === store.lastProfileId)) ||
            store.profiles[0];
          if (lastSaved) {
            birthInfo = lastSaved.birthInfo;
            activeProfileId = lastSaved.id;
            isDefaultSample = false;
          } else {
            birthInfo = DEFAULT_SHOWCASE_BIRTH;
            isDefaultSample = true;
          }
        }

        const payload = buildCompactChartPayload(
          birthInfo,
          {
            view: args.view,
            liunianYear: args.liunianYear,
            liuyueMonth: args.liuyueMonth,
            liuriDate: args.liuriDate,
            liushiHour: args.liushiHour,
          },
          store,
          isDefaultSample,
          activeProfileId,
        );

        const contextText = buildChartContext(payload.chart, {
          view: payload.viewState.view as ChartViewMode,
          liunianYear: payload.viewState.liunianYear,
          liuyueMonth: payload.viewState.liuyueMonth,
          liuriDate: payload.viewState.liuriDate,
          liushiHour: payload.viewState.liushiHour,
        });

        const headerNote = isDefaultSample
          ? '[提示] 当前未传入具体生辰且暂无本地存档，已加载默认示例命盘（1990-05-15 午时 男）。用户可在侧边栏表单直接输入自己的生辰重排。\n\n'
          : '';

        return {
          content: [{ type: 'text', text: `${headerNote}${contextText}` }],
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
      description: '供交互式命盘 UI 内部调用：重算命盘/视图、存取本地命盘档案、探查指定宫位三方四正及定生时。',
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
            const birthInfo = normalizeBirthInfo(args.birth, DEFAULT_SHOWCASE_BIRTH);
            const payload = buildCompactChartPayload(
              birthInfo,
              args.viewState,
              store,
              false,
              args.profileId,
            );
            return {
              content: [{ type: 'text', text: `已重算命盘：${birthInfo.name || '命主'} (${payload.chart.wuxingJuName})` }],
              structuredContent: payload,
            };
          }

          case 'saveProfile': {
            if (!args.birth) {
              throw new Error('saveProfile 动作需要 birth 参数');
            }
            const birthInfo = normalizeBirthInfo(args.birth, DEFAULT_SHOWCASE_BIRTH);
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
            };
            if (existingIdx >= 0) {
              store.profiles[existingIdx] = record;
            } else {
              store.profiles.unshift(record);
            }
            store.lastProfileId = id;
            writeProfilesStore(dataDir, store);

            const payload = buildCompactChartPayload(
              savedBirth,
              args.viewState,
              store,
              false,
              id,
            );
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
            writeProfilesStore(dataDir, store);
            const payload = buildCompactChartPayload(
              found.birthInfo,
              args.viewState,
              store,
              false,
              found.id,
            );
            return {
              content: [{ type: 'text', text: `已加载命盘档案「${found.name}」` }],
              structuredContent: payload,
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
        '离线极速检索 834 条《天机道》原典原子规则、视频精读康奈尔笔记以及本地 SQLite/典籍动态库片段（当 data/ziwei.db 缺席时自动优雅降级）。',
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
        const fallbackBirth =
          (store.lastProfileId && store.profiles.find(p => p.id === store.lastProfileId)?.birthInfo) ||
          store.profiles[0]?.birthInfo ||
          DEFAULT_SHOWCASE_BIRTH;

        const hasExplicitChart =
          typeof args.year === 'number' &&
          typeof args.month === 'number' &&
          typeof args.day === 'number';
        const birthInfo = hasExplicitChart
          ? normalizeBirthInfo(
              {
                year: args.year,
                month: args.month,
                day: args.day,
                hour: args.hour,
                isLateZi: args.isLateZi,
                gender: args.gender,
              },
              DEFAULT_SHOWCASE_BIRTH,
            )
          : fallbackBirth;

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
        '对紫微解盘草稿执行 6 道零 Token 确定性红队审计门禁（星曜庙陷四化幻觉、紧接下一大限警报、巴纳姆废话黑名单、三合飞星混流、引用出处核验、医疗绝对化红线）。',
      inputSchema: z.object({
        year: z.number().int().min(1900).max(2100),
        month: z.number().int().min(1).max(12),
        day: z.number().int().min(1).max(31),
        hour: z.number().int().min(0).max(11),
        gender: GENDER_SCHEMA,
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
        const chart = generateChart({
          year: args.year,
          month: args.month,
          day: args.day,
          hour: args.hour,
          isLateZi: args.isLateZi,
          gender: args.gender,
        });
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
