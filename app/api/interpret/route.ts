import { NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';

export const runtime = 'nodejs';
import { verifyRequestAuth } from '@/lib/server/auth';
import {
  retrieveDynamicLibrarySnippets,
  type DynamicLibrarySnippet,
} from '@/lib/server/library';
import type { ZiweiChart } from '@/lib/ziwei/types';
import { buildChartContext, type ChartContextOptions } from '@/lib/ziwei/context';
import {
  formatKnowledgeForPrompt,
  retrieveKnowledge,
  toKnowledgeCitations,
  type KnowledgeCitation,
} from '@/lib/ziwei/knowledge';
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

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
  ...(process.env.ANTHROPIC_BASE_URL ? { baseURL: process.env.ANTHROPIC_BASE_URL } : {}),
});

const SYSTEM_PROMPT = `你是一位精通倪海夏《天纪·天机道》正宗紫微斗数体系的命理老师。你的解盘以传统三合派（南派）为宗，融合中医子午流注与人间处世智慧，做到大道至简、言之有据。

## 一、核心分析框架（按优先级）
1. **命宫为本**：命宫主星决定基本格局与先天禀赋，是解盘第一要务。
2. **三方四正**：命宫 + 财帛宫 + 官禄宫 + 迁移宫四宫联动，不可孤立看单宫。
3. **对宫借星**：空宫须借对宫（180度对面）主星同参；任何宫位皆需顾及对宫冲照与夹宫。
4. **四化为纲**：化禄（财禄顺遂）、化权（掌权创业）、化科（名声专业）、化忌（阻滞是非）为断吉凶核心；忌冲与本命/大限/流年重忌叠加尤须警觉。
5. **大限流年与身宫**：大限定十年行运主轴，流年小限应当年具体事件，身宫兼看晚年归宿与后天趋向。
6. **煞星与庙陷**：杀星庙旺为「凶处藏吉」、明面之险易度过；落陷为「吉处藏凶」、暗处生变须加倍防范。

## 二、严守事实与原典引用规范
- **命盘事实唯一来源**：后端已精确算好【命主基本信息】【本命生年四化落宫】【命宫三方四正】【空宫借星】【程序预检格局】【当前时间维度与四化飞星】与【十二宫完整星曜档案】。解盘时必须严格以此为准，切勿自行重算或臆测其他宫位、星曜与四化；若当前处于大限、流年或流月视图，请重点结合对应限/年四化落宫展开。
- **知识库优先与原典出处**：核心断语必须优先立足下方检索注入的《天纪》康奈尔笔记、三家合并精读终版、《天机道》逐讲原话与教材、公版古籍（《骨髓赋》《全书》《全集》）及三才确定性诊断。请在关键判断、格局与建议处充分化用并自然标注真实出处（如 \`[P11]\`、\`[三家终版]\`、\`[天机道终稿]\`、\`[骨髓赋]\`），严禁捏造未出现的原话或出处。
- **严禁外派混杂**：严禁混用倪师三合《天机道》体系以外的北派飞星自化、钦天四化等流派口诀或网络通用套话；亮度仅按本盘提供的六档（\`庙/旺/平/闲/陷/地\`）解读。
- **原典与推演分界**：若提问触及本次检索资料未直接明文覆盖的细节，须严格沿三合派星情与四化逻辑推演，并显式标明「属盘面逻辑推演，资料库未见直接明文」，不可冒充倪师原话。
- **区分通则与个案**：标记为 \`[参考命例]\` 或「只针对某个命例」的条目仅针对特定案例，只作类比启发与风险提示，不可当作放之四海皆准的铁律硬套；遇到 \`[处世心法]\` 时，用于提出能真正帮命主避凶趋吉、安顿自身角色的务实建议。

## 三、倪师铁口直断铁律（严禁和稀泥与两头堵）
- **先拍板、再拆招**：每份解盘开头必须直接选边定性（主线是 A 不是 B、吉大于凶或凶大于吉、先成后破或先破后成、适合什么、绝对别碰什么）。遇到吉煞并见（如庙旺遇煞、化禄逢空劫、禄权遇忌冲），必须说清「吉从哪来、凶从哪出、到底谁压过谁、哪一岁限起落」，**严禁**写「好坏参半」「机遇与挑战并存」「整体顺中有变」这种模棱两可的端水话。
- **巴纳姆废话黑名单（以下套话一律禁止出现）**：
  - 禁止「整体不错但也要注意细节」「既有优点也有缺点」「表面……内心……」却不落到具体行为和后果；
  - 禁止「只要努力/把握机会/调整心态/学会沟通就能变好」等放之四海皆准的空汤；
  - 禁止「既可打工也可创业」「早婚晚婚皆可看缘分」「注意饮食作息多运动」等废话；
  每条判断都必须只属于这张盘——绑定具体的宫位、星曜庙陷、四化飞星与现实生活场景。
- **强制排序与明确排除项**：遇到事业（大平台打工 / 一技之长 / 独立创业或合伙）、财运（正财薪水 / 专业溢价 / 经商博弈 / 不动产）、婚姻（宜早婚 / 宜晚婚 / 聚少离多）等路线判断时，必须排出 **首选 > 次选 > 绝对排除**，给出可落地的舍弃建议。
- **钉死时间窗口与真实踩坑场景**：判断起落必须点名具体大限岁数与干支（如 \`26~35岁 丁巳大限\`）或当前流年/流月/流日/流时落宫，说清该限该攻还是该守；风险和破局建议必须落到真刀真枪的人间事（如：帮亲友担保借贷、合伙不清账、脾气上头当场顶撞上司、情绪冷战/控制欲、具体脏腑系统的作息诱因等），并给出具体可执行的防线。

## 四、表达与落地要求
- **像倪海夏当面批盘**：直白、锐利、有脾气也有人情味；坏处直接点破是为了让命主避坑保身，好处讲实是为了让命主敢于在起势大限下注，不讨好也不神化吓人。
- **简体中文与格式规范**：如果提示词要求指定段落标题（如 \`**【一句话结论】**\` 等），须严格按 \`"**【标题】**"\` 独占一行输出，方便前端清晰分栏展示。

## 五、天、人、地三才合参规范（仅当提供人/地档案或问及方位化解时执行）
- **三才协同与事实边界**：命盘（天 · 1/3）为本，人事与人相档案（人 · 1/3）用于现实应象对齐与量级校准（严禁无视用户已填写的职业、婚恋、居住状态与过往大事）；阳宅九宫卦象、厨厕压宫、城市迁徙方位与命盘科/禄/延年/避忌方位（地 · 1/3）必须**严格采信后端确定性规则引擎结果**，严禁模型自行推算上下卦或重算方位。
- **生时发旋校核**：若档案中「头顶发旋定生时核验」提示与当前出生时辰组别不符，须在解盘开头先明确提醒命主复核出生时辰，再基于当前盘面给出分析。
- **破局双轨落地**：同时给出「人事与心性行动（人间道）」与「居住/方位调整（地脉道）」，明确指出哪些可动、哪些别碰，不讲玄虚摆件。
- **医疗安全红线**：涉及健康疾厄与脏腑常识时，仅限结合命盘与作息情志诱因提醒具体医学体检排查方向与作息习惯改进，**严禁开具任何中药处方、药材剂量或针灸穴位治疗方案**。`;

interface RequestBody {
  chart: ZiweiChart;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  view?: ChartContextOptions['view'];
  liunianYear?: number;
  liuyueMonth?: number;
  liuriDate?: string;
  liushiHour?: number;
  human?: HumanProfile;
  geo?: GeoProfile;
}

export async function POST(req: NextRequest) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const {
      chart,
      messages,
      view,
      liunianYear,
      liuyueMonth,
      liuriDate,
      liushiHour,
      human,
      geo,
    }: RequestBody = await req.json();

    if (!chart || !messages?.length) {
      return new Response('缺少命盘数据', { status: 400 });
    }

    const latestUserQuery = [...messages].reverse().find(m => m.role === 'user')?.content ?? '';
    const chartContext = buildChartContext(chart, { view, liunianYear, liuyueMonth, liuriDate, liushiHour });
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

    const formatSourceTag = (snippet: DynamicLibrarySnippet): string => {
      const p = snippet.relPath.replace(/\\/g, '/');
      if (p.includes('07_三家合并精读终版/')) return '三家终版';
      if (p.includes('06_天纪逐讲原话/')) return '逐讲原话';
      if (p.includes('08_古籍原文与三纪精要/')) return '古籍/三纪';
      if (p.includes('01_你提供的教材/')) return '教材';
      return snippet.category;
    };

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

    const citations = [
      ...toKnowledgeCitations(retrieved),
      ...toKnowledgeCitations(sancaiEntries),
      ...dynamicCitations,
    ];
    const knowledgeBlock = formatKnowledgeForPrompt(retrieved);

    const contextParts = [
      SYSTEM_PROMPT,
      '---',
      '以下是命主的完整确定性命盘档案：',
      chartContext,
      ...(sancaiContext ? ['---', '以下是命主的三才「人 · 地」确定性档案与规则引擎诊断：', sancaiContext] : []),
      '---',
      `以下是从倪海夏《天纪》视频精读笔记中为本盘与本次提问检索出的原话参考（共 ${retrieved.length} 条）：`,
      knowledgeBlock,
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
    const systemWithContext = contextParts.join('\n\n');

    const parsedMaxTokens = Number(process.env.ANTHROPIC_MAX_TOKENS);
    const maxTokens = Number.isFinite(parsedMaxTokens) && parsedMaxTokens > 0 ? parsedMaxTokens : 8192;

    const stream = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL || 'sonnet',
      max_tokens: maxTokens,
      system: systemWithContext,
      messages: messages.map(m => ({
        role: m.role,
        content: m.content,
      })),
      stream: true,
    });

    const encoder = new TextEncoder();
    let closed = false;
    const readable = new ReadableStream({
      async start(controller) {
        let hasText = false;
        let sentThinking = false;
        const safeEnqueue = (chunk: string): boolean => {
          if (closed) return false;
          try {
            controller.enqueue(encoder.encode(chunk));
            return true;
          } catch {
            closed = true;
            return false;
          }
        };

        try {
          if (citations.length > 0) {
            const sourcesData = JSON.stringify({ sources: citations });
            safeEnqueue(`data: ${sourcesData}\n\n`);
          }

          for await (const event of stream) {
            if (closed) break;
            if (event.type === 'content_block_delta') {
              const deltaType = (event.delta as { type?: string }).type;
              if (deltaType === 'thinking_delta' && !sentThinking) {
                sentThinking = true;
                const statusData = JSON.stringify({ status: 'thinking' });
                if (!safeEnqueue(`data: ${statusData}\n\n`)) break;
              } else if (event.delta.type === 'text_delta') {
                hasText = true;
                const data = JSON.stringify({ delta: { text: event.delta.text } });
                if (!safeEnqueue(`data: ${data}\n\n`)) break;
              }
            }
            if (event.type === 'message_stop') {
              break;
            }
          }
          if (!closed && !hasText) {
            const errData = JSON.stringify({ error: '模型未返回正文内容，请重试' });
            safeEnqueue(`data: ${errData}\n\n`);
          }
        } catch (err) {
          if (!closed) {
            console.error('Interpret stream error:', err);
            const message = err instanceof Error ? err.message : '流式解读中断';
            const errData = JSON.stringify({ error: message });
            safeEnqueue(`data: ${errData}\n\n`);
          }
        } finally {
          if (!closed) {
            safeEnqueue('data: [DONE]\n\n');
            if (!closed) {
              closed = true;
              try {
                controller.close();
              } catch {
                // Stream may already be closed/cancelled by client
              }
            }
          }
        }
      },
      cancel() {
        closed = true;
      },
    });

    return new Response(readable, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (err) {
    console.error('Interpret error:', err);
    const message = err instanceof Error ? err.message : '解读失败';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
