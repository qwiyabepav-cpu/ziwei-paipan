import Anthropic from '@anthropic-ai/sdk';
import {
  formatAtomicRulesForPrompt,
  matchAtomicRules,
  type AtomicRule,
} from '@/lib/ziwei/atomic-rules';
import { buildChartContext, type ChartContextOptions } from '@/lib/ziwei/context';
import {
  analyzeChartDeep,
  buildMultiYearTransitTimeline,
  formatMasterDiagnosis,
  type MasterDiagnosis,
} from '@/lib/ziwei/inference-engine';
import {
  formatKnowledgeForPrompt,
  retrieveKnowledge,
  toKnowledgeCitations,
  type KnowledgeCitation,
  type KnowledgeEntry,
} from '@/lib/ziwei/knowledge';
import { auditReadingDraft, type RedTeamAuditResult } from '@/lib/ziwei/redteam-audit';
import {
  analyzeSancai,
  buildSancaiContext,
  type GeoProfile,
  type HumanProfile,
} from '@/lib/ziwei/sancai';
import {
  formatSancaiKnowledgeForPrompt,
  retrieveSancaiKnowledge,
} from '@/lib/ziwei/sancai-knowledge';
import {
  analyzeSynastry,
  formatSynastryDiagnosis,
  type SynastryRelation,
} from '@/lib/ziwei/synastry';
import type { ZiweiChart } from '@/lib/ziwei/types';
import {
  retrieveDynamicLibrarySnippets,
  type DynamicLibrarySnippet,
} from '@/lib/server/library';

export type CouncilMode = 'fast' | 'council';

export type CouncilStageStatus = 'running' | 'done' | 'fallback' | 'repaired';

export interface CouncilStageEvent {
  stage: number;
  total: number;
  label: string;
  status: CouncilStageStatus;
}

export interface CouncilSsePayload {
  sources?: KnowledgeCitation[];
  councilStage?: CouncilStageEvent;
  status?: 'thinking';
  delta?: { text: string };
  replaceText?: string;
  audit?: RedTeamAuditResult;
  error?: string;
}

export interface AnthropicTextBlock {
  type: string;
  text?: string;
}

export interface AnthropicMessageResponse {
  content: AnthropicTextBlock[];
}

export interface AnthropicStreamEvent {
  type: string;
  delta?: {
    type?: string;
    text?: string;
  };
}

export interface AnthropicCreateParams {
  model: string;
  max_tokens: number;
  system?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  stream?: boolean;
}

export interface AnthropicClientLike {
  messages: {
    create(params: AnthropicCreateParams & { stream: true }): Promise<AsyncIterable<AnthropicStreamEvent>>;
    create(params: AnthropicCreateParams & { stream?: false }): Promise<AnthropicMessageResponse>;
    create(
      params: AnthropicCreateParams,
    ): Promise<AnthropicMessageResponse | AsyncIterable<AnthropicStreamEvent>>;
  };
}

let cachedClient: AnthropicClientLike | null = null;
let testClientOverride: AnthropicClientLike | null = null;

export function getAnthropicClient(): AnthropicClientLike {
  if (testClientOverride) return testClientOverride;
  if (!cachedClient) {
    cachedClient = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      ...(process.env.ANTHROPIC_BASE_URL ? { baseURL: process.env.ANTHROPIC_BASE_URL } : {}),
    }) as unknown as AnthropicClientLike;
  }
  return cachedClient;
}

export function setAnthropicClientForTesting(client: AnthropicClientLike | null): void {
  testClientOverride = client;
}

export interface PrepareInterpretContextInput {
  chart: ZiweiChart;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  systemPrompt: string;
  view?: ChartContextOptions['view'];
  liunianYear?: number;
  liuyueMonth?: number;
  liuriDate?: string;
  liushiHour?: number;
  human?: HumanProfile;
  geo?: GeoProfile;
  partnerChart?: ZiweiChart;
  partnerRelation?: SynastryRelation;
  partnerLabel?: string;
}

export interface PreparedInterpretContext {
  latestUserQuery: string;
  userQueries: string[];
  chartContext: string;
  diagnosis: MasterDiagnosis;
  diagnosisSummary: string;
  multiYearTimeline: string;
  synastryBlock: string;
  sancaiContext: string;
  sancaiKnowledgeBlock: string;
  retrieved: KnowledgeEntry[];
  knowledgeBlock: string;
  dynamicSnippets: DynamicLibrarySnippet[];
  dynamicLibraryBlock: string;
  atomicRules: AtomicRule[];
  atomicRulesBlock: string;
  citations: KnowledgeCitation[];
  systemWithContext: string;
}

function formatSourceTag(snippet: DynamicLibrarySnippet): string {
  const p = snippet.relPath.replace(/\\/g, '/');
  if (p.includes('07_三家合并精读终版/')) return '三家终版';
  if (p.includes('06_天纪逐讲原话/')) return '逐讲原话';
  if (p.includes('08_古籍原文与三纪精要/')) return '古籍/三纪';
  if (p.includes('09_统一转译资料库/')) return '转译典籍';
  if (p.includes('01_你提供的教材/')) return '教材';
  return snippet.category;
}

export function prepareInterpretContext(input: PrepareInterpretContextInput): PreparedInterpretContext {
  const {
    chart,
    messages,
    systemPrompt,
    view,
    liunianYear,
    liuyueMonth,
    liuriDate,
    liushiHour,
    human,
    geo,
    partnerChart,
    partnerRelation,
    partnerLabel,
  } = input;

  const userQueries = messages.filter(m => m.role === 'user').slice(-3).map(m => m.content);
  const latestUserQuery = userQueries[userQueries.length - 1] ?? '';

  const chartContext = buildChartContext(chart, {
    view,
    liunianYear,
    liuyueMonth,
    liuriDate,
    liushiHour,
  });
  const diagnosis = analyzeChartDeep(chart, {
    view,
    liunianYear,
    liuyueMonth,
    liuriDate,
    liushiHour,
  });
  const diagnosisSummary = formatMasterDiagnosis(diagnosis);

  const multiYearTimeline = buildMultiYearTransitTimeline(chart, {
    anchorYear: liunianYear || new Date().getFullYear(),
    queryTexts: userQueries,
  });

  const synastryBlock = partnerChart
    ? formatSynastryDiagnosis(
        analyzeSynastry(chart, partnerChart, {
          targetYear: liunianYear || new Date().getFullYear(),
          relation: partnerRelation,
          labelA: chart.birthInfo.name || '命主',
          labelB: partnerLabel || partnerChart.birthInfo.name || '合盘对象',
        }),
      )
    : '';

  const retrieved = retrieveKnowledge(chart, {
    query: latestUserQuery,
    view,
    limit: 15,
    maxChars: 4600,
  });

  const sancaiAnalysis = analyzeSancai(chart, { human, geo });
  const includeSancaiContext =
    sancaiAnalysis.hasHumanInput ||
    sancaiAnalysis.hasGeoInput ||
    /阳宅|风水|地脉|方位|三才|人地|搬家|租房/.test(latestUserQuery);
  const sancaiContext = includeSancaiContext
    ? buildSancaiContext(chart, { human, geo }, sancaiAnalysis, { includeBaseChartDirections: true })
    : '';
  const sancaiEntries = retrieveSancaiKnowledge(chart, {
    query: latestUserQuery,
    view,
    human,
    geo,
    analysis: sancaiAnalysis,
  });
  const sancaiKnowledgeBlock = formatSancaiKnowledgeForPrompt(sancaiEntries);

  let dynamicSnippets: DynamicLibrarySnippet[] = [];
  try {
    dynamicSnippets = retrieveDynamicLibrarySnippets(latestUserQuery, chart, {
      limit: 8,
      maxChars: 3600,
    });
  } catch {
    dynamicSnippets = [];
  }

  const dynamicCitations: KnowledgeCitation[] = dynamicSnippets.map((snippet, idx) => ({
    id: `lib-${snippet.docId}-${idx}`,
    episode: snippet.title,
    section: `${formatSourceTag(snippet)} · ${snippet.category}`,
    tier: snippet.category === '校勘与规范' ? 'rule' : 'oral',
    title:
      snippet.heading && snippet.heading !== snippet.title
        ? snippet.heading
        : snippet.relPath,
    excerpt:
      snippet.snippet.length > 180 ? `${snippet.snippet.slice(0, 180)}…` : snippet.snippet,
  }));

  const dynamicLibraryBlock =
    dynamicSnippets.length > 0
      ? dynamicSnippets
          .map((s, idx) => `${idx + 1}. [${formatSourceTag(s)} · ${s.title}]\n${s.snippet}`)
          .join('\n\n')
      : '';

  const atomicRules = matchAtomicRules(chart, latestUserQuery, { limit: 6 });
  const atomicRulesBlock = formatAtomicRulesForPrompt(atomicRules);

  const citations = [
    ...toKnowledgeCitations(retrieved),
    ...toKnowledgeCitations(sancaiEntries),
    ...dynamicCitations,
  ];
  const knowledgeBlock = formatKnowledgeForPrompt(retrieved);

  const contextParts = [
    systemPrompt,
    '---',
    '以下是命主的完整确定性命盘档案：',
    chartContext,
    ...(multiYearTimeline ? ['---', multiYearTimeline] : []),
    ...(synastryBlock ? ['---', synastryBlock] : []),
    ...(sancaiContext ? ['---', '以下是命主的三才「人 · 地」确定性档案与规则引擎诊断：', sancaiContext] : []),
    '---',
    `以下是从倪海夏《天纪》视频精读笔记中为本盘与本次提问检索出的原话参考（共 ${retrieved.length} 条）：`,
    knowledgeBlock,
    ...(atomicRulesBlock
      ? [
          '---',
          `以下是按本盘与提问高速匹配命中的《天机道》及原典原子规则（共 ${atomicRules.length} 条）：`,
          atomicRulesBlock,
        ]
      : []),
    ...(dynamicLibraryBlock
      ? [
          '---',
          `以下是从《天机道》教材原典、三家合并精读终版、逐讲原话、公版古籍及本地新增典籍中按需检索的补充原文（共 ${dynamicSnippets.length} 条）：`,
          dynamicLibraryBlock,
        ]
      : []),
    ...(sancaiKnowledgeBlock
      ? ['---', `以下是按需召回的《地脉道》《人间道》与脏腑常识参考（共 ${sancaiEntries.length} 条）：`, sancaiKnowledgeBlock]
      : []),
  ];

  return {
    latestUserQuery,
    userQueries,
    chartContext,
    diagnosis,
    diagnosisSummary,
    multiYearTimeline,
    synastryBlock,
    sancaiContext,
    sancaiKnowledgeBlock,
    retrieved,
    knowledgeBlock,
    dynamicSnippets,
    dynamicLibraryBlock,
    atomicRules,
    atomicRulesBlock,
    citations,
    systemWithContext: contextParts.join('\n\n'),
  };
}

export interface MasterCouncilOptions {
  chart: ZiweiChart;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  systemPrompt?: string;
  view?: ChartContextOptions['view'];
  liunianYear?: number;
  liuyueMonth?: number;
  liuriDate?: string;
  liushiHour?: number;
  human?: HumanProfile;
  geo?: GeoProfile;
  partnerChart?: ZiweiChart;
  partnerRelation?: SynastryRelation;
  partnerLabel?: string;
  maxTokens?: number;
  model?: string;
  prepared?: PreparedInterpretContext;
  signal?: AbortSignal;
  onEvent: (event: CouncilSsePayload) => void | Promise<void>;
}

export interface MasterCouncilDependencies {
  client?: AnthropicClientLike;
  runWithClient?: <T>(fn: (client: AnthropicClientLike) => Promise<T>) => Promise<T>;
  sleep?: (ms: number) => Promise<void>;
  maxConcurrency?: number;
  baseBackoffMs?: number;
  maxRetries?: number;
}

export interface MasterCouncilResult {
  text: string;
  repaired: boolean;
  audit: RedTeamAuditResult;
  dossiers: Record<string, string>;
}

export function isRateLimitOrOverloadError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { status?: unknown; error?: { type?: unknown }; message?: unknown };
  if (obj.status === 429 || obj.status === 529) return true;
  if (obj.error?.type === 'rate_limit_error' || obj.error?.type === 'overloaded_error') return true;
  if (typeof obj.message === 'string') {
    return /\b(429|529)\b|rate[_\s-]?limit|overloaded|too many requests/i.test(obj.message);
  }
  return false;
}

function extractMessageText(res: AnthropicMessageResponse): string {
  if (!res || !Array.isArray(res.content)) return '';
  return res.content
    .filter(b => b.type === 'text' && typeof b.text === 'string')
    .map(b => b.text as string)
    .join('')
    .trim();
}

const DEFAULT_SLEEP = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const DEFAULT_SYSTEM_PROMPT =
  '你是精通倪海夏《天纪·天机道》正宗三合派紫微斗数体系的宗师级命理家，严格采信后端确定性命盘与原典资料，铁口直断、禁用巴纳姆废话、禁用外派术语，严守六档亮度（庙/旺/平/闲/陷/地）与医疗安全红线。';

interface SpecialistSpec {
  stage: number;
  name: string;
  system: string;
  prompt: string;
  fallbackSummary: string;
}

function buildSpecialistSpecs(ctx: PreparedInterpretContext): SpecialistSpec[] {
  const { diagnosis, chartContext, multiYearTimeline, atomicRulesBlock, knowledgeBlock, dynamicLibraryBlock, sancaiContext, sancaiKnowledgeBlock, synastryBlock, latestUserQuery } =
    ctx;

  const starSystemLines =
    diagnosis.starSystemVerdicts && diagnosis.starSystemVerdicts.length > 0
      ? diagnosis.starSystemVerdicts
          .map(
            m =>
              `- [${m.polarity}] ${m.name} @ ${m.palaceName}[${m.ganzhi}]${m.borrowed ? '(借对宫)' : ''}: ${m.verdict} (${m.source})`,
          )
          .join('\n')
      : '- 无额外星系专条命中';

  const clampingLines =
    diagnosis.clampings.length > 0
      ? diagnosis.clampings.map(c => `- [${c.polarity === 'sha' ? '凶夹' : '吉夹'}·${c.flankName}] ${c.palaceLabel}: ${c.detail}`).join('\n')
      : '- 重点宫位未见显著双星夹拱';

  const patternLines =
    diagnosis.patternAudits.length > 0
      ? diagnosis.patternAudits.map(p => `- [${p.status}] ${p.name}(${p.palaces.join('、')}): ${p.detail}`).join('\n')
      : '- 无预设格局命中';

  const hardLines =
    diagnosis.hardJudgments.length > 0
      ? diagnosis.hardJudgments.map(j => `- [${j.tag}] ${j.verdict}`).join('\n')
      : '- 无额外硬断语';

  const overlayLines =
    diagnosis.sihuaOverlays.length > 0
      ? diagnosis.sihuaOverlays.map(o => `- [${o.kind}·${o.title}] ${o.detail}`).join('\n')
      : '- 三层四化未见集中叠冲';

  const dxLines = diagnosis.daXianTimeline
    .map(d => `- ${d.startAge}~${d.endAge}岁 ${d.ganzhi}${d.palaceName}: [${d.verdict}/${d.score}分] ${d.reasons.join('、')}${d.isCurrent ? ' (当前)' : ''}`)
    .join('\n');

  const curDx = diagnosis.daXianTimeline.find(d => d.isCurrent);
  const nextDx =
    curDx && curDx.index + 1 < diagnosis.daXianTimeline.length
      ? diagnosis.daXianTimeline[curDx.index + 1]
      : undefined;

  return [
    {
      stage: 2,
      name: '格局与星系组',
      system:
        '你是《天机道》紫微会诊第一专委「格局与星系组」。只输出精炼要点底稿（400字内），严禁巴纳姆水词、严禁七档亮度词、严禁北派飞星自化等外派词。',
      prompt: [
        `命主提问：${latestUserQuery || '全盘总览'}`,
        '【任务聚焦】',
        '1. 命身三方四正、空宫借星与邻宫夹拱（尤其羊陀夹忌、空劫夹、辅弼/魁钺夹）真实成败；',
        '2. `starSystemVerdicts` 与 `patternAudits` 逐条真成格/带瑕/破格定性；',
        '3. 命迁外在人设 vs 福德/疾厄/身宫骨子执念的撕裂点。',
        '【夹宫数据】',
        clampingLines,
        '【格局破格审计】',
        patternLines,
        '【天机道星系专条】',
        starSystemLines,
        '【人设反差扫描】',
        `- 外相：${diagnosis.personaContrast.outerMask}`,
        `- 内核：${diagnosis.personaContrast.innerCore}`,
        `- 撕裂：${diagnosis.personaContrast.tearPoint}`,
        '【确定性硬断】',
        hardLines,
        '【命盘摘要】',
        chartContext.slice(0, 2200),
      ].join('\n\n'),
      fallbackSummary: `【格局与星系组·确定性底稿】\n${clampingLines}\n${patternLines}\n外相vs内核：${diagnosis.personaContrast.tearPoint}`,
    },
    {
      stage: 3,
      name: '四化与大限时间轴组',
      system:
        '你是《天机道》紫微会诊第二专委「四化与大限时间轴组」。只输出精炼要点底稿（400字内），严格采信给定大限评分与流年骨架，严禁跳过高危过渡限。',
      prompt: [
        `命主提问：${latestUserQuery || '全盘总览'}`,
        '【任务聚焦】',
        '1. 本命+大限+流年三层叠化发力宫与双忌/忌冲重灾区；',
        '2. 12大限攻守评级（黄金限 vs 高危限）；',
        '3. 严核「紧接下一大限」风险红线（若下一限为高危严防/守成避险或限忌入命财官夫，必须钉死过渡防线，严禁承诺一帆风顺）；',
        '4. 多流年与历史/未来节点事件回溯。',
        '【三层叠化】',
        overlayLines,
        '【十二大限全周期评级】',
        dxLines,
        nextDx
          ? `【紧接下一大限警戒】${nextDx.startAge}~${nextDx.endAge}岁 ${nextDx.ganzhi}${nextDx.palaceName} -> ${nextDx.verdict} (${nextDx.score}分: ${nextDx.reasons.join('、')})`
          : '',
        multiYearTimeline || '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      fallbackSummary: `【四化与大限时间轴组·确定性底稿】\n${overlayLines}\n${nextDx ? `紧接下一大限：${nextDx.startAge}~${nextDx.endAge}岁 ${nextDx.ganzhi}${nextDx.palaceName} [${nextDx.verdict}]` : ''}`,
    },
    {
      stage: 4,
      name: '原典与三才破局组',
      system:
        '你是《天机道》紫微会诊第三专委「原典与三才破局组」。只输出精炼要点底稿（450字内）。严禁编造未提供的[Pxx]或典籍标签，严禁开中药处方/剂量/针灸穴位。',
      prompt: [
        `命主提问：${latestUserQuery || '全盘总览'}`,
        '【任务聚焦】',
        '1. 核对原子规则、视频康奈尔笔记与补充典籍原文的真实出处（仅引用下方实际出现的标签）；',
        '2. 提取 1–2 条前事/体质校准线索；',
        '3. 结合三才人地或双盘合参（若有），给出落到实处的人间止损红线与「首选 > 次选 > 绝对排除」路线。',
        diagnosis.calibrationClues.length ? `【前事体质线索】\n${diagnosis.calibrationClues.join('\n')}` : '',
        atomicRulesBlock ? `【原子规则】\n${atomicRulesBlock}` : '',
        knowledgeBlock ? `【康奈尔笔记】\n${knowledgeBlock}` : '',
        dynamicLibraryBlock ? `【典籍补充】\n${dynamicLibraryBlock}` : '',
        sancaiContext ? `【三才人地】\n${sancaiContext}` : '',
        sancaiKnowledgeBlock ? `【三才典籍】\n${sancaiKnowledgeBlock}` : '',
        synastryBlock ? `【双盘合参】\n${synastryBlock}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      fallbackSummary: `【原典与三才破局组·确定性底稿】\n${diagnosis.calibrationClues.join('\n')}\n${atomicRulesBlock}`,
    },
  ];
}

export async function runMasterCouncil(
  options: MasterCouncilOptions,
  dependencies?: MasterCouncilDependencies,
): Promise<MasterCouncilResult> {
  const {
    chart,
    messages,
    systemPrompt = DEFAULT_SYSTEM_PROMPT,
    view,
    liunianYear,
    liuyueMonth,
    liuriDate,
    liushiHour,
    human,
    geo,
    partnerChart,
    partnerRelation,
    partnerLabel,
    signal,
    onEvent,
  } = options;

  const sleep = dependencies?.sleep ?? DEFAULT_SLEEP;
  const baseBackoffMs = dependencies?.baseBackoffMs ?? 800;
  const maxRetries = dependencies?.maxRetries ?? 2;

  const parsedMaxTokens = Number(process.env.ANTHROPIC_MAX_TOKENS);
  const maxTokens =
    options.maxTokens ??
    (Number.isFinite(parsedMaxTokens) && parsedMaxTokens > 0 ? parsedMaxTokens : 8192);
  const councilModel =
    options.model ||
    process.env.ANTHROPIC_COUNCIL_MODEL ||
    process.env.ANTHROPIC_MODEL ||
    'sonnet';

  const invokeWithClient = async <T>(fn: (client: AnthropicClientLike) => Promise<T>): Promise<T> => {
    if (dependencies?.runWithClient) {
      return dependencies.runWithClient(fn);
    }
    const client = dependencies?.client ?? getAnthropicClient();
    return fn(client);
  };

  // ── Stage 0 (UI 1/6): 0-Token Deterministic Context ─────────────────────────
  await onEvent({
    councilStage: {
      stage: 1,
      total: 6,
      label: '0-token 确定性推演、规则与典籍召回中...',
      status: 'running',
    },
  });

  const ctx =
    options.prepared ??
    prepareInterpretContext({
      chart,
      messages,
      systemPrompt,
      view,
      liunianYear,
      liuyueMonth,
      liuriDate,
      liushiHour,
      human,
      geo,
      partnerChart,
      partnerRelation,
      partnerLabel,
    });

  if (ctx.citations.length > 0) {
    await onEvent({ sources: ctx.citations });
  }

  await onEvent({
    councilStage: {
      stage: 1,
      total: 6,
      label: '确定性命盘底稿、原子规则与原典召回完成',
      status: 'done',
    },
  });

  // ── Stages 1–3 (UI 2/6..4/6): 3 Specialist Analysts (maxConcurrency=2) ──────
  const specs = buildSpecialistSpecs(ctx);
  let concurrencyLimit = Math.max(1, Math.min(2, dependencies?.maxConcurrency ?? 2));
  let activeCount = 0;
  let remainingTasks = specs.length;

  interface TaskState {
    spec: SpecialistSpec;
    attempt: number;
  }
  const pending: TaskState[] = specs.map(spec => ({ spec, attempt: 0 }));
  const dossiers: Record<string, string> = {};

  let progressSignaled = false;
  let wake: (() => void) | null = null;
  const notify = () => {
    progressSignaled = true;
    if (wake) {
      const fn = wake;
      wake = null;
      fn();
    }
  };
  const waitForProgress = () => {
    if (progressSignaled) {
      progressSignaled = false;
      return Promise.resolve();
    }
    return new Promise<void>(resolve => {
      wake = () => {
        progressSignaled = false;
        resolve();
      };
    });
  };

  const runAnalystTask = async (task: TaskState): Promise<void> => {
    const { spec } = task;
    try {
      await onEvent({
        councilStage: {
          stage: spec.stage,
          total: 6,
          label: `${spec.name}深度研判中...`,
          status: 'running',
        },
      });

      const res = await invokeWithClient(client =>
        client.messages.create({
          model: councilModel,
          max_tokens: Math.min(maxTokens, 1600),
          system: spec.system,
          messages: [{ role: 'user', content: spec.prompt }],
          stream: false,
        }),
      );
      const text = extractMessageText(res as AnthropicMessageResponse);
      dossiers[spec.name] = text || spec.fallbackSummary;
      activeCount -= 1;
      remainingTasks -= 1;
      await onEvent({
        councilStage: {
          stage: spec.stage,
          total: 6,
          label: `${spec.name}研判完成`,
          status: 'done',
        },
      });
      notify();
    } catch (err) {
      if (signal?.aborted) {
        activeCount -= 1;
        remainingTasks = 0;
        notify();
        return;
      }

      if (isRateLimitOrOverloadError(err) && task.attempt < maxRetries) {
        concurrencyLimit = 1;
        activeCount -= 1;
        await onEvent({
          councilStage: {
            stage: spec.stage,
            total: 6,
            label: `${spec.name}遇限流/繁忙，已自动降级串行重试...`,
            status: 'fallback',
          },
        });
        notify();
        const delayMs = baseBackoffMs * Math.pow(2, task.attempt);
        await sleep(delayMs);
        task.attempt += 1;
        pending.unshift(task);
        notify();
        return;
      }

      dossiers[spec.name] = spec.fallbackSummary;
      activeCount -= 1;
      remainingTasks -= 1;
      await onEvent({
        councilStage: {
          stage: spec.stage,
          total: 6,
          label: `${spec.name}已切换确定性底稿兜底`,
          status: 'fallback',
        },
      });
      notify();
    }
  };

  while (remainingTasks > 0) {
    if (signal?.aborted) {
      throw new Error('流式解读已取消');
    }
    while (activeCount < concurrencyLimit && pending.length > 0) {
      const nextTask = pending.shift()!;
      activeCount += 1;
      void runAnalystTask(nextTask);
    }
    if (remainingTasks > 0) {
      await waitForProgress();
    }
  }

  // ── Stage 4 (UI 5/6): Chief Master Synthesizer (Streaming) ──────────────────
  if (signal?.aborted) {
    throw new Error('流式解读已取消');
  }

  await onEvent({
    councilStage: {
      stage: 5,
      total: 6,
      label: '首席宗师正在会诊合参并流式输出总断...',
      status: 'running',
    },
  });

  const dossierBlock = specs
    .map(s => `### 【${s.name}底稿】\n${dossiers[s.name] ?? s.fallbackSummary}`)
    .join('\n\n');

  const synthesizerSystem = [
    ctx.systemWithContext,
    '---',
    '以下是三位会诊专委针对本盘先期拆解的内部会诊底稿（供你综合定夺，严禁照抄流水账或提及“专委一/二/三”字样，请融会贯通以倪海夏宗师第一人称直接下判）：',
    dossierBlock,
  ].join('\n\n');

  const createSynthStream = async () => {
    let attempt = 0;
    while (true) {
      try {
        return await invokeWithClient(client =>
          client.messages.create({
            model: councilModel,
            max_tokens: maxTokens,
            system: synthesizerSystem,
            messages: messages.map(m => ({ role: m.role, content: m.content })),
            stream: true,
          }),
        );
      } catch (err) {
        if (isRateLimitOrOverloadError(err) && attempt < maxRetries && !signal?.aborted) {
          await onEvent({
            councilStage: {
              stage: 5,
              total: 6,
              label: '首席宗师遇限流保护，正在退避重试...',
              status: 'fallback',
            },
          });
          await sleep(baseBackoffMs * Math.pow(2, attempt));
          attempt += 1;
          continue;
        }
        throw err;
      }
    }
  };

  const stream = (await createSynthStream()) as AsyncIterable<AnthropicStreamEvent>;
  let accumulatedText = '';
  let sentThinking = false;

  for await (const event of stream) {
    if (signal?.aborted) break;
    if (event.type === 'content_block_delta' && event.delta) {
      if (event.delta.type === 'thinking_delta' && !sentThinking) {
        sentThinking = true;
        await onEvent({ status: 'thinking' });
      } else if (event.delta.type === 'text_delta' && typeof event.delta.text === 'string') {
        accumulatedText += event.delta.text;
        await onEvent({ delta: { text: event.delta.text } });
      }
    }
    if (event.type === 'message_stop') {
      break;
    }
  }

  if (!accumulatedText.trim()) {
    throw new Error('宗师会诊未返回正文内容，请重试');
  }

  await onEvent({
    councilStage: {
      stage: 5,
      total: 6,
      label: '宗师初稿生成完毕',
      status: 'done',
    },
  });

  // ── Stage 5 (UI 6/6): 0-Token Red-Team Audit Gate + At Most 1 Repair Pass ───
  const auditOpts = {
    injectedContext: ctx.systemWithContext,
    view,
    liunianYear,
  };
  let finalText = accumulatedText;
  let repaired = false;
  let audit = auditReadingDraft(chart, finalText, auditOpts);

  if (audit.errors.length > 0 && !signal?.aborted) {
    await onEvent({
      councilStage: {
        stage: 6,
        total: 6,
        label: '红队审计发现偏差，正在定向修正...',
        status: 'running',
      },
    });

    const errorListText = audit.errors
      .map(
        (e, i) =>
          `${i + 1}. [${e.code}] ${e.message}${e.excerpt ? `（问题片段：${e.excerpt}）` : ''}`,
      )
      .join('\n');

    const repairPrompt = [
      '以下是刚生成的紫微解盘初稿，已被【0-token红队确定性审计闸门】拦截到以下硬伤错误：',
      errorListText,
      '',
      '请严格对照命盘真源事实与《天机道》规范，**仅针对上述错误进行定向重写修正**，同时保留原有清晰分栏结构（如 `**【标题】**`）与所有正确断语：',
      '- 严禁出现任何巴纳姆水词（好坏参半、机遇与挑战并存、整体顺中有变、外柔内刚、聪明善良、只要努力、综上所述等）；',
      '- 严禁写错任何宫位地支、主星、空宫、生年四化或七档亮度词（仅限庙/旺/平/闲/陷/地）；',
      '- 若紧接下一大限属高危严防/守成避险或限忌入命财官夫，严禁空口承诺一帆风顺/买房置业无忧，必须明确写明过渡风险；',
      '- 严禁混入北派飞星自化/来因宫等外派术语，严禁开具中药方剂或针灸穴位；',
      '- 直接输出修正后的完整最终解读正文，不要添加“好的，已修正”之类解释性开场白。',
      '',
      '【待修正初稿】',
      accumulatedText,
    ].join('\n');

    try {
      const repairCall = async (): Promise<AnthropicMessageResponse> => {
        let attempt = 0;
        while (true) {
          try {
            return (await invokeWithClient(client =>
              client.messages.create({
                model: councilModel,
                max_tokens: maxTokens,
                system: ctx.systemWithContext,
                messages: [
                  ...messages.map(m => ({ role: m.role, content: m.content })),
                  { role: 'assistant', content: accumulatedText },
                  { role: 'user', content: repairPrompt },
                ],
                stream: false,
              }),
            )) as AnthropicMessageResponse;
          } catch (err) {
            if (isRateLimitOrOverloadError(err) && attempt < 1 && !signal?.aborted) {
              await sleep(baseBackoffMs);
              attempt += 1;
              continue;
            }
            throw err;
          }
        }
      };

      const repairRes = await repairCall();
      const repairedText = extractMessageText(repairRes);
      if (repairedText) {
        finalText = repairedText;
        repaired = true;
        audit = auditReadingDraft(chart, finalText, auditOpts);
        await onEvent({ replaceText: finalText });
      }
    } catch {
      // Keep original draft + original audit if repair call fails
    }

    await onEvent({
      councilStage: {
        stage: 6,
        total: 6,
        label: repaired
          ? audit.errors.length === 0
            ? '红队审计发现偏差，已完成定向修正并通过'
            : `红队已定向修正（余 ${audit.errors.length} 项待复核）`
          : '红队审计已完成（修正请求失败，保留初稿并附审计明细）',
        status: repaired ? 'repaired' : 'fallback',
      },
    });
  } else {
    await onEvent({
      councilStage: {
        stage: 6,
        total: 6,
        label: '0-token红队审计通过',
        status: 'done',
      },
    });
  }

  await onEvent({ audit });

  return {
    text: finalText,
    repaired,
    audit,
    dossiers,
  };
}
