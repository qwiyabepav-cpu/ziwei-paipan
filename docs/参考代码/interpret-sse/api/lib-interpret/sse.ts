/**
 * SSE 帧编码（契约固定格式）
 *
 *   data: {"delta":{"text":"片段"}}\n\n
 *   data: [DONE]\n\n
 *
 * 中文按完整字符串编码（TextEncoder），不按字节切，避免多字节字符被截断。
 */

const encoder = new TextEncoder();

/** 一帧增量文本。换行由 JSON.stringify 转义成 \n，帧内不会出现裸换行。 */
export function encodeDeltaFrame(text: string): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify({ delta: { text } })}\n\n`);
}

/** 终止帧。 */
export function encodeDoneFrame(): Uint8Array {
  return encoder.encode('data: [DONE]\n\n');
}
