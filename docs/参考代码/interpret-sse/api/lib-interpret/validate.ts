/**
 * /api/interpret 请求体校验
 *
 * 契约（docs/interpret-api-contract.md）：
 * - messages 非空数组；每项 role ∈ {'user','assistant'}，content 为非空字符串
 * - chart 必须存在且 palaces 长度为 12
 * - 失败 → 400 { error }
 *
 * 纯函数，返回判别联合，便于单测；不依赖 next/server。
 */

import type { ZiweiChart } from '../ziwei/types';

export interface InterpretMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface InterpretRequest {
  chart: ZiweiChart;
  messages: InterpretMessage[];
}

export type ValidationResult =
  | { ok: true; value: InterpretRequest }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 校验解析后的 JSON body。
 * 这里只做契约要求的形状检查；命盘字段的深层合法性由排盘引擎负责，
 * 上游模型看到不完整字段时应按提示词要求说明数据不足。
 */
export function validateInterpretBody(body: unknown): ValidationResult {
  if (!isRecord(body)) {
    return { ok: false, error: '请求体必须是 JSON 对象' };
  }

  const { chart, messages } = body;

  if (!isRecord(chart)) {
    return { ok: false, error: '缺少 chart' };
  }
  if (!Array.isArray(chart.palaces) || chart.palaces.length !== 12) {
    return { ok: false, error: 'chart.palaces 必须为长度 12 的数组' };
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: false, error: 'messages 必须为非空数组' };
  }

  const cleaned: InterpretMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const item: unknown = messages[i];
    if (!isRecord(item)) {
      return { ok: false, error: `messages[${i}] 必须是对象` };
    }
    const role = item.role;
    if (role !== 'user' && role !== 'assistant') {
      return { ok: false, error: `messages[${i}].role 必须是 user 或 assistant` };
    }
    const content = item.content;
    if (typeof content !== 'string' || content.trim() === '') {
      return { ok: false, error: `messages[${i}].content 必须是非空字符串` };
    }
    cleaned.push({ role, content });
  }

  return {
    ok: true,
    value: { chart: chart as unknown as ZiweiChart, messages: cleaned },
  };
}
