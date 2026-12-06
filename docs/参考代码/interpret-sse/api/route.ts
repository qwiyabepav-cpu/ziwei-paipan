/**
 * POST /api/interpret
 *
 * 契约：docs/interpret-api-contract.md（前端 components/InsightPanel.tsx、ChatPanel.tsx 已绑定）
 * - 成功：200 + SSE 流，帧格式 `data: {"delta":{"text":"..."}}\n\n`，结束 `data: [DONE]\n\n`
 * - 失败：400 请求体非法 / 503 未配置 Key / 502 上游报错 / 405 非 POST
 *
 * 不引 SDK：直接用 fetch 调 OpenAI 兼容的 /chat/completions。
 */

import type { NextRequest } from 'next/server';
import { resolveProvider, chatCompletionsUrl } from '@/lib/interpret/provider';
import { validateInterpretBody, type InterpretMessage } from '@/lib/interpret/validate';
import { buildSystemPrompt } from '@/lib/interpret/serialize-chart';
import { encodeDeltaFrame, encodeDoneFrame } from '@/lib/interpret/sse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPSTREAM_TIMEOUT_MS = 120_000;

interface UpstreamDelta {
  choices?: { delta?: { content?: string | null } }[];
  error?: { message?: string } | string;
}

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function methodNotAllowed(): Response {
  return jsonError(405, 'Method not allowed');
}

// 非 POST 一律 405，且 body 形状符合契约
export async function GET() { return methodNotAllowed(); }
export async function PUT() { return methodNotAllowed(); }
export async function PATCH() { return methodNotAllowed(); }
export async function DELETE() { return methodNotAllowed(); }
export async function OPTIONS() { return methodNotAllowed(); }
export async function HEAD() { return methodNotAllowed(); }

function upstreamMessages(system: string, messages: InterpretMessage[]) {
  return [{ role: 'system' as const, content: system }, ...messages];
}

/** 从上游错误响应体里取一句可读信息（不向上游透传密钥等）。 */
async function upstreamErrorText(res: Response): Promise<string> {
  let detail = '';
  try {
    const raw = await res.text();
    try {
      const parsed = JSON.parse(raw) as UpstreamDelta;
      const err = parsed.error;
      detail = typeof err === 'string' ? err : err?.message ?? '';
    } catch {
      detail = raw;
    }
  } catch {
    // 读不到响应体就只用状态码
  }
  detail = detail.replace(/\s+/g, ' ').trim().slice(0, 300);
  return detail ? `AI provider error (${res.status}): ${detail}` : `AI provider error (${res.status})`;
}

/**
 * 逐块解析上游 SSE：只取 choices[0].delta.content。
 * 上游分块可能从多字节字符中间切开，必须用带 stream:true 的 TextDecoder 处理。
 */
function createUpstreamParser() {
  const decoder = new TextDecoder();
  let buffer = '';

  return {
    /** 喂入一块字节，返回本次可确定的增量文本。 */
    push(value: Uint8Array): string[] {
      buffer += decoder.decode(value, { stream: true });
      const out: string[] = [];
      // 按行处理；保留最后一段不完整行等到下一块
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data) as UpstreamDelta;
          const text = parsed.choices?.[0]?.delta?.content;
          if (typeof text === 'string' && text.length > 0) out.push(text);
        } catch {
          // 上游心跳 / 非 JSON 帧，跳过
        }
      }
      return out;
    },
    /** 流结束时冲刷残留（上游最后一行可能没有换行）。 */
    flush(): string[] {
      const rest = buffer + decoder.decode();
      buffer = '';
      if (!rest.trim()) return [];
      const line = rest.replace(/\r$/, '');
      if (!line.startsWith('data:')) return [];
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') return [];
      try {
        const parsed = JSON.parse(data) as UpstreamDelta;
        const text = parsed.choices?.[0]?.delta?.content;
        return typeof text === 'string' && text.length > 0 ? [text] : [];
      } catch {
        return [];
      }
    },
  };
}

export async function POST(request: NextRequest): Promise<Response> {
  // ── 1. 解析 + 校验请求体 ──
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, '请求体不是合法 JSON');
  }

  const validated = validateInterpretBody(raw);
  if (!validated.ok) {
    return jsonError(400, validated.error);
  }
  const { chart, messages } = validated.value;

  // ── 2. 构造 system prompt ──
  // 契约只校验 palaces 长度，这里必须防住字段残缺的 chart：
  // 序列化失败属于「客户端数据不完整」→ 400，不能落到下面的上游 502 分支。
  let systemPrompt: string;
  try {
    systemPrompt = buildSystemPrompt(chart);
  } catch {
    return jsonError(400, 'chart 数据不完整，无法构造解读上下文');
  }

  // ── 3. provider 配置：缺失 → 503（绝不能 404）──
  const provider = resolveProvider();
  if (!provider) {
    return jsonError(503, 'AI provider not configured');
  }

  // ── 4. 调上游 ──
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  const onClientAbort = () => controller.abort();
  request.signal.addEventListener('abort', onClientAbort);

  let upstream: Response;
  try {
    upstream = await fetch(chatCompletionsUrl(provider.baseURL), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: provider.model,
        stream: true,
        temperature: 0.7,
        messages: upstreamMessages(systemPrompt, messages),
      }),
      signal: controller.signal,
    });
  } catch (e) {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onClientAbort);
    const aborted = e instanceof Error && e.name === 'AbortError';
    return jsonError(502, aborted ? 'AI provider timeout' : 'AI provider request failed');
  }

  if (!upstream.ok) {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onClientAbort);
    return jsonError(502, await upstreamErrorText(upstream));
  }

  if (!upstream.body) {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', onClientAbort);
    return jsonError(502, 'AI provider returned no stream');
  }

  // ── 5. 转成契约规定的 SSE 帧 ──
  const reader = upstream.body.getReader();
  const parser = createUpstreamParser();

  const stream = new ReadableStream<Uint8Array>({
    async start(streamController) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const text of parser.push(value)) {
            streamController.enqueue(encodeDeltaFrame(text));
          }
        }
        for (const text of parser.flush()) {
          streamController.enqueue(encodeDeltaFrame(text));
        }
      } catch {
        // 上游中途断开：已发出 200，无法再改状态码。
        // 结束帧照发，让前端正常收尾而不是挂起。
      } finally {
        clearTimeout(timeout);
        request.signal.removeEventListener('abort', onClientAbort);
        streamController.enqueue(encodeDoneFrame());
        streamController.close();
        // 客户端提前断开时释放上游连接
        reader.cancel().catch(() => {});
      }
    },
    cancel() {
      clearTimeout(timeout);
      request.signal.removeEventListener('abort', onClientAbort);
      reader.cancel().catch(() => {});
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
