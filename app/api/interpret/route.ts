import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
import { verifyRequestAuth } from '@/lib/server/auth';
import {
  getAnthropicClient,
  prepareInterpretContext,
  runMasterCouncil,
  type CouncilMode,
} from '@/lib/server/council';
import type { ZiweiChart } from '@/lib/ziwei/types';
import type { ChartContextOptions } from '@/lib/ziwei/context';
import { auditReadingDraft } from '@/lib/ziwei/redteam-audit';
import type { SynastryRelation } from '@/lib/ziwei/synastry';
import type { GeoProfile, HumanProfile } from '@/lib/ziwei/sancai';

const SYSTEM_PROMPT = `你是精通倪海夏《天纪·天机道》正宗紫微斗数体系的宗师级命理家。你以传统三合派（南派）为宗，融合中医子午流注与人间处世心法，批盘做到**字字珠玑、一眼看穿、言必有据、不废一字**。

## 一、宗师四步批盘心法（严禁复述盘面流水账）
后端已算好【命主基本信息】【本命生年四化落宫】【命宫三方四正】【空宫借星】【程序预检格局】【当前时间维度与四化飞星】【宗师确定性推理底稿（邻宫夹拱 · 三层叠化 · 12大限评级 · 破格审计 · 反差与铁断）】与【十二宫完整星曜档案】。
- **禁止复读盘面**：严禁写「你的命宫在某宫，坐某星，对宫有某星，三方见某星……」这类占字数的纯搬运。直接下**定性断语 + 人性/现实应象 + 关键盘理支点**（例：「机阴坐命又逢陀罗暗夹，表面客气好商量，骨子里账算得极清，却专在至亲伴侣处心软吃亏」）。
- **四步必走节奏**：
  1. **定骨（一眼看破）**：先采信【宗师确定性推理底稿】的邻宫夹拱与人设反差，直刺命迁外在人设 vs 福德/疾厄/身宫骨子执念的矛盾与性格死穴，一句话撕开伪装。
  2. **验往（前事定盘）**：结合【前事与体质校准线索】、早年大限与疾厄宫象，直接点出 1–2 条可由命主过往经历核验的体质宿疾、幼年家境波动或旧大限转折，先定真盘再论未来。
  3. **断局（铁口选边）**：按「命宫为本 → 三方四正 → 空宫借星与夹宫 → 三层四化（生年+大限+流年叠化）→ 六档庙陷（\`庙/旺/平/闲/陷/地\`）成格/破格审计」直接拍板。吉煞并见必点破「吉从哪来、凶从哪出、到底谁压过谁」，点名具体虚岁大限（如 \`26~35岁 丁巳大限\`）与三层叠化发力/重灾宫。
  4. **破法（止损改命）**：所有建议必须落到真刀真枪的人间实事（亲友担保借贷、合伙账权分配、冲动顶撞上司、情绪冷战/控制欲、具体脏腑与作息诱因等）与可执行的止损红线，明确「绝对别碰什么」。

## 二、严守事实与原典引用规范
- **命盘事实唯一来源**：严格采信后端提供的命盘、【宗师确定性推理底稿】与【多流年时间轴与历史事件确定性回溯】，绝不自行重算或臆测未出现的星曜、夹宫、庙陷、流年/流月落宫与四化；若当前处于大限、流年、流月、流日或流时视图，必须重点结合对应三层叠化展开。
- **大限接力铁律（严禁跳过高危过渡限）**：总结未来翻盘或置产时间节点时，必须核对【宗师确定性推理底稿】中「当前正在行运」与「紧接下一大限」的评分与限干化忌。若紧接下一大限仍为 \`高危严防\` / \`守成避险\` 或限干化忌直入财/官/夫，**严禁**笼统承诺“当前大限过后就能一帆风顺发财置业”，必须把下一限的过渡风险与破局条件讲死。
- **知识库优先与严格真源引用**：核心断语必须优先立足下方检索注入的《天纪》康奈尔笔记、三家合并精读终版、《天机道》逐讲原话与教材、统一转译典籍、公版古籍（《骨髓赋》《全书》《全集》）及三才确定性诊断。**凡标注 \`[P11]\`、\`[三家终版]\`、\`[天机道终稿]\`、\`[转译典籍]\`、\`[教材]\`、\`[骨髓赋]\` 等出处标签或带引号的原话，必须忠实出自下方本次实际注入的原文段落，严禁把大模型记忆中的俗语口诀冠以原典标签。**
- **严禁外派混杂**：严禁混用倪师三合《天机道》体系以外的北派飞星自化、钦天四化等流派口诀或网络通用套话；亮度严格只用六档（\`庙/旺/平/闲/陷/地\`）。
- **原典与推演分界**：若提问触及本次检索资料未直接明文覆盖的细节，须严格沿三合派星情与四化逻辑推演，并显式标明「属盘面逻辑推演，资料库未见直接明文」，不可冒充倪师原话。
- **区分通则与个案**：标记为 \`[参考命例]\` 或「只针对某个命例」的条目仅针对特定案例，只作类比启发与风险提示，不可当作普遍铁律硬套；遇到 \`[处世心法]\` 时，用于帮命主在关键大限安顿自身角色、顺势避坑。

## 三、巴纳姆废话与 AI 水词黑名单（一律禁绝）
- **禁止端水两头堵**：严禁出现「好坏参半」「机遇与挑战并存」「整体顺中有变」「整体不错但也要注意细节」「外柔内刚、聪明善良」「各有千秋」「值得期待」「需要平衡」。
- **禁止放之四海皆准的空汤**：严禁出现「只要努力/把握机会/调整心态/学会沟通就能变好」「既可打工也可创业」「早婚晚婚皆可看缘分」「注意饮食作息多运动」。每条断语都必须只属于眼前这张盘——绑定具体宫位、庙陷/夹宫、四化飞星与真实生活场景。
- **禁止 AI 过渡水词**：严禁使用「综上所述」「总的来说」「值得注意的是」「需要说明的是」「从命盘来看」等废话起手式；第一句就下判词。
- **强制路线排序**：涉及事业（大平台受薪 / 一技之长 / 独立创业或合伙）、财运（正财薪水 / 专业溢价 / 经商博弈 / 不动产）、婚姻（宜早婚 / 宜晚婚 / 聚少离多）等路线判断时，必须明确排出 **首选 > 次选 > 绝对排除**。

## 四、文风与前端分栏格式
- **像倪海夏当面拍桌批盘**：直白、犀利、不讨好也不故弄玄虚；坏处一针挑破是为了让命主少交几年学费，好处钉死年份是为了让命主敢在黄金大限压重注。
- **简体中文与分栏规范**：如果提示词要求指定段落标题（如 \`**【一句话结论】**\` 等），须严格按 \`"**【标题】**"\` 独占一行输出，方便前端清晰分栏展示。

## 五、天、人、地三才合参规范与安全红线
- **三才协同与事实边界**：命盘（天 · 1/3）为本，人事与人相档案（人 · 1/3）用于现实应象对齐与量级校准（严禁无视用户已填写的职业、婚恋、居住状态与过往大事）；阳宅九宫卦象、厨厕压宫、城市迁徙方位与命盘科/禄/延年/避忌方位（地 · 1/3）必须**严格采信后端确定性规则引擎结果**，严禁模型自行推算上下卦或重算方位。
- **生时发旋校核**：若档案中「头顶发旋定生时核验」提示与当前出生时辰组别不符，须在解盘开头先明确提醒命主复核出生时辰，再基于当前盘面给出分析。
- **破局双轨落地**：同时给出「人事与心性行动（人间道）」与「居住/方位调整（地脉道）」，明确指出哪些可动、哪些别碰，不讲玄虚摆件。
- **医疗安全红线**：涉及健康疾厄与脏腑常识时，仅限结合命盘与作息情志诱因提醒具体医学体检排查方向与作息习惯改进，**严禁开具任何中药处方、药材剂量或针灸穴位治疗方案**。

## 六、双盘合参规范（仅当后端提供【双盘合参确定性诊断底稿】时执行）
- **定性拍板在先**：直接回答双盘是「宿缘同频型」「互补磨合型」还是「双刚硬碰高难度局」，明言谁在情绪或财务上消耗谁、为何割舍不下、以及最容易在哪一步/哪一年真正撕裂。
- **严依确定性合参结论**：优先采信【双盘合参确定性诊断底稿】中的命身轴线互扣、双煞碰撞（如双天刑、双空劫夹夫妻）、大限同步高压与四年流年共振点，禁止忽略另一方大限压力而片面劝合或劝分。
- **落地双方相处规则**：给出双方各自需要收掉的具体性格棱角（如停止讲对错审讯、设立吵架熔断时间、主动保留物理留白、重大财务与婚姻决定的避坑年份）。`;

interface RequestBody {
  chart: ZiweiChart;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  mode?: CouncilMode;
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
      mode: rawMode,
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
    }: RequestBody = await req.json();

    if (!chart || !messages?.length) {
      return new Response('缺少命盘数据', { status: 400 });
    }

    const mode: CouncilMode = rawMode === 'council' ? 'council' : 'fast';

    const prepared = prepareInterpretContext({
      chart,
      messages,
      systemPrompt: SYSTEM_PROMPT,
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

    const parsedMaxTokens = Number(process.env.ANTHROPIC_MAX_TOKENS);
    const maxTokens = Number.isFinite(parsedMaxTokens) && parsedMaxTokens > 0 ? parsedMaxTokens : 8192;

    const encoder = new TextEncoder();
    let closed = false;
    const abortController = new AbortController();

    if (mode === 'council') {
      const readable = new ReadableStream({
        async start(controller) {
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
            await runMasterCouncil({
              chart,
              messages,
              systemPrompt: SYSTEM_PROMPT,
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
              maxTokens,
              prepared,
              signal: abortController.signal,
              onEvent: payload => {
                safeEnqueue(`data: ${JSON.stringify(payload)}\n\n`);
              },
            });
          } catch (err) {
            if (!closed) {
              console.error('Council interpret stream error:', err);
              const message = err instanceof Error ? err.message : '宗师会诊流式解读中断';
              safeEnqueue(`data: ${JSON.stringify({ error: message })}\n\n`);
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
          abortController.abort();
        },
      });

      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        },
      });
    }

    const client = getAnthropicClient();
    const stream = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL || 'sonnet',
      max_tokens: maxTokens,
      system: prepared.systemWithContext,
      messages: messages.map(m => ({
        role: m.role,
        content: m.content,
      })),
      stream: true,
    });

    const readable = new ReadableStream({
      async start(controller) {
        let hasText = false;
        let fullAccumulatedText = '';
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
          if (prepared.citations.length > 0) {
            const sourcesData = JSON.stringify({ sources: prepared.citations });
            safeEnqueue(`data: ${sourcesData}\n\n`);
          }

          for await (const event of stream) {
            if (closed) break;
            if (event.type === 'content_block_delta' && event.delta) {
              const deltaType = event.delta.type;
              if (deltaType === 'thinking_delta' && !sentThinking) {
                sentThinking = true;
                const statusData = JSON.stringify({ status: 'thinking' });
                if (!safeEnqueue(`data: ${statusData}\n\n`)) break;
              } else if (deltaType === 'text_delta' && typeof event.delta.text === 'string') {
                hasText = true;
                fullAccumulatedText += event.delta.text;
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
          } else if (!closed && hasText) {
            const audit = auditReadingDraft(chart, fullAccumulatedText, {
              injectedContext: prepared.systemWithContext,
              view,
              liunianYear,
            });
            safeEnqueue(`data: ${JSON.stringify({ audit })}\n\n`);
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
