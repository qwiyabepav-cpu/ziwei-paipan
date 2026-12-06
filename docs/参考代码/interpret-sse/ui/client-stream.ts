/**
 * 客户端共享的 `/api/interpret` 流式读取与错误分类。
 *
 * 纯浏览器 / Node 通用代码：不 import 任何 server-only 模块，
 * 只依赖 Web 标准（fetch Response / ReadableStream / TextDecoder）。
 *
 * 契约见 docs/interpret-api-contract.md：
 *   成功 → text/event-stream，每帧 `data: {"delta":{"text":"..."}}\n\n`，末尾 `data: [DONE]\n\n`
 *   失败 → 404 / 400 / 502 / 503 / 405，body `{ "error": string }`
 */

export type InterpretErrorCode =
  | 'api-missing'
  | 'not-configured'
  | 'upstream'
  | 'bad-request'
  | 'method-not-allowed'
  | 'empty-body'
  | 'network'
  | 'unknown';

export interface InterpretErrorInfo {
  code: InterpretErrorCode;
  /** 直接展示给用户的文案（已分类，不再复用同一句兜底） */
  message: string;
  /** 同一请求原样重发是否有意义 */
  retryable: boolean;
  status?: number;
}

/** 兼容旧行为：接口根本不存在（未部署后端 / 开源版）的文案 */
export const API_MISSING_MESSAGE =
  '开源版不含 AI 解读接口（/api/interpret），需要你自己实现后才能用，详见 README「快速开始」。排盘本身不需要任何 API Key。';

export const NOT_CONFIGURED_MESSAGE =
  'AI 服务未配置：请在 .env.local 里设置 DEEPSEEK_API_KEY（或 AI_PROVIDER=mimo + MIMO_* 三项）';

export const UPSTREAM_ERROR_MESSAGE = 'AI 服务暂时不可用，请稍后重试';

export class InterpretRequestError extends Error {
  readonly info: InterpretErrorInfo;

  constructor(info: InterpretErrorInfo) {
    super(info.message);
    this.name = 'InterpretRequestError';
    this.info = info;
  }

  get code(): InterpretErrorCode {
    return this.info.code;
  }

  get retryable(): boolean {
    return this.info.retryable;
  }
}

function extractServerMessage(body: unknown): string | null {
  if (typeof body === 'string') {
    const text = body.trim();
    return text ? text.slice(0, 300) : null;
  }
  if (body && typeof body === 'object') {
    const record = body as { error?: unknown; message?: unknown };
    const value = record.error ?? record.message;
    if (typeof value === 'string' && value.trim()) {
      return value.trim().slice(0, 300);
    }
  }
  return null;
}

/**
 * 状态码 → 用户可理解的错误。纯函数，便于测试。
 *
 * 503 与 404 必须分开：503 是「后端存在但没配 Key」，404 是「后端根本没实现」。
 */
export function classifyInterpretFailure(status: number, body?: unknown): InterpretErrorInfo {
  const serverMessage = extractServerMessage(body);

  switch (status) {
    case 404:
      return { code: 'api-missing', message: API_MISSING_MESSAGE, retryable: false, status };
    case 503:
      return { code: 'not-configured', message: NOT_CONFIGURED_MESSAGE, retryable: true, status };
    case 502:
    case 504:
      return { code: 'upstream', message: UPSTREAM_ERROR_MESSAGE, retryable: true, status };
    case 400:
    case 422:
      return {
        code: 'bad-request',
        message: serverMessage ?? '请求参数有误，请检查后重试',
        retryable: false,
        status,
      };
    case 405:
      return {
        code: 'method-not-allowed',
        message: '接口调用方式错误（405），请刷新页面后重试',
        retryable: false,
        status,
      };
    default:
      return {
        code: 'unknown',
        message: serverMessage ?? '解读失败，请稍后重试',
        retryable: status >= 500 || status === 429,
        status,
      };
  }
}

/** 读取失败响应的 body 并分类；body 不可读时按状态码兜底。 */
export async function describeHttpFailure(res: Response): Promise<InterpretErrorInfo> {
  let body: unknown;
  try {
    const text = await res.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
  } catch {
    // body 已被消费 / 读取失败：仅凭状态码分类
  }
  return classifyInterpretFailure(res.status, body);
}

/** 非 2xx → InterpretRequestError；由流式读取函数在开始迭代时抛出。 */
export async function interpretHttpError(res: Response): Promise<InterpretRequestError> {
  return new InterpretRequestError(await describeHttpFailure(res));
}

/** 把任意异常归一成可展示的错误；fetch 抛错一律视为网络问题（可重试）。 */
export function normalizeInterpretError(err: unknown): InterpretErrorInfo {
  if (err instanceof InterpretRequestError) return err.info;
  if (err instanceof Error && err.name === 'AbortError') {
    return { code: 'network', message: '请求已取消，请重试', retryable: true };
  }
  return { code: 'network', message: '网络连接失败，请检查网络后重试', retryable: true };
}

const DONE = Symbol('sse-done');

/** 解析一行 SSE 帧；非 data 行、空行、非法 JSON 均返回 null（跳过）。 */
function parseFrameLine(rawLine: string): string | null | typeof DONE {
  const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
  if (!line.startsWith('data:')) return null;

  let data = line.slice(5);
  if (data.startsWith(' ')) data = data.slice(1);
  if (data === '[DONE]') return DONE;

  try {
    const parsed: unknown = JSON.parse(data);
    if (parsed && typeof parsed === 'object') {
      const delta = (parsed as { delta?: { text?: unknown } }).delta;
      if (delta && typeof delta.text === 'string' && delta.text.length > 0) {
        return delta.text;
      }
    }
  } catch {
    // 非法帧忽略，不影响后续帧
  }
  return null;
}

type FrameEvent = { type: 'delta'; text: string } | { type: 'done' };

/**
 * 从 buffer 中切出所有完整行。flushAll=true 时把剩余的不完整尾行也当作一行处理
 * （流结束时的兜底）。
 */
function consumeBuffer(buffer: string, flushAll: boolean): { events: FrameEvent[]; rest: string } {
  const events: FrameEvent[] = [];
  let rest = buffer;

  for (;;) {
    const newlineAt = rest.indexOf('\n');
    if (newlineAt === -1) break;

    const rawLine = rest.slice(0, newlineAt);
    rest = rest.slice(newlineAt + 1);

    const frame = parseFrameLine(rawLine);
    if (frame === DONE) {
      events.push({ type: 'done' });
      return { events, rest: '' };
    }
    if (typeof frame === 'string') events.push({ type: 'delta', text: frame });
  }

  if (flushAll && rest.length > 0) {
    const frame = parseFrameLine(rest);
    rest = '';
    if (frame === DONE) events.push({ type: 'done' });
    else if (typeof frame === 'string') events.push({ type: 'delta', text: frame });
  }

  return { events, rest };
}

/**
 * 逐帧产出 delta 文本。
 *
 * 两个必须做对的地方：
 * 1. 行可能被 TCP 切成两个 chunk —— 维护 buffer，只处理完整的 `\n` 结尾行，
 *    流结束时再 flush decoder + buffer（含跨 chunk 被截断的多字节字符）。
 * 2. `[DONE]` 是终止信号 —— 直接结束整个生成器并取消 reader，
 *    而不是只 break 掉某一层循环。
 */
export async function* readSseDeltas(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finishedNaturally = false;

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        // flush 掉 decoder 中残留的半个多字节字符，再处理没有换行结尾的末帧
        buffer += decoder.decode();
        const { events } = consumeBuffer(buffer, true);
        for (const event of events) {
          if (event.type === 'done') return; // finally 会 cancel reader
          yield event.text;
        }
        finishedNaturally = true;
        return;
      }

      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = consumeBuffer(buffer, false);
      buffer = rest;
      for (const event of events) {
        if (event.type === 'done') return; // finally 会 cancel reader
        yield event.text;
      }
    }
  } finally {
    if (!finishedNaturally) {
      try {
        await reader.cancel();
      } catch {
        // 流已关闭 / 被 cancel 过，忽略
      }
    }
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}

/**
 * 面向组件的入口：先校验状态码（404/400/502/503 抛 InterpretRequestError），
 * 再逐帧产出 delta。
 */
export async function* readInterpretDeltas(
  res: Response,
): AsyncGenerator<string, void, unknown> {
  if (!res.ok) {
    throw await interpretHttpError(res);
  }
  if (!res.body) {
    throw new InterpretRequestError({
      code: 'empty-body',
      message: 'AI 服务未返回数据流，请稍后重试',
      retryable: true,
      status: res.status,
    });
  }
  yield* readSseDeltas(res.body);
}
