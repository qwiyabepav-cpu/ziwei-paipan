/**
 * 回归测试 — /api/interpret 客户端 SSE 解析与错误分类 (2026-11-19)
 *
 * 起因: InsightPanel / ChatPanel 各复制了一份 SSE 解析：
 *   1. 按 chunk.split('\n') 解析，跨 chunk 被切断的行会 JSON.parse 失败并被静默丢弃 → 丢字
 *   2. `[DONE]` 只 break 了内层 for，外层 while 继续读到流关闭
 *   3. 503（未配 Key）/ 502（上游失败）/ 400（参数非法）全被归为同一句兜底文案
 *
 * 本测试锁住共享实现 lib/interpret/client-stream.ts 的行为。
 *
 * 跑: npx tsx scripts/regression/interpret-client.test.ts
 * 不引 vitest / jsdom，沿用仓库 tsx + 自定义断言惯例。
 */
import {
  API_MISSING_MESSAGE,
  NOT_CONFIGURED_MESSAGE,
  UPSTREAM_ERROR_MESSAGE,
  classifyInterpretFailure,
  InterpretRequestError,
  normalizeInterpretError,
  readInterpretDeltas,
  readSseDeltas,
} from '../../lib/interpret/client-stream';

let failures = 0;
const fail = (msg: string) => { console.error(`  ✗ ${msg}`); failures++; };
const ok = (msg: string) => console.log(`  ✓ ${msg}`);

const enc = new TextEncoder();

/** 把若干字节块做成 Response-like 的 ReadableStream，并记录 cancel 是否发生 */
function chunkStream(chunks: Uint8Array[], keepOpen = false) {
  const state = { cancelCalled: false, reads: 0 };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (!keepOpen) controller.close();
    },
    cancel() { state.cancelCalled = true; },
  });
  return { stream, state };
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<string> {
  let text = '';
  for await (const delta of readSseDeltas(stream)) text += delta;
  return text;
}

const frame = (text: string) => `data: ${JSON.stringify({ delta: { text } })}\n\n`;

async function testSseParsing() {
  console.log('\nSSE 解析');

  // 1. 正常多帧 + [DONE]
  {
    const { stream } = chunkStream([enc.encode(frame('你好') + frame('世界') + 'data: [DONE]\n\n')]);
    const text = await collect(stream);
    if (text === '你好世界') ok('多帧按序拼接');
    else fail(`多帧拼接错误: ${JSON.stringify(text)}`);
  }

  // 2. [DONE] 是终止信号：同 chunk 中 [DONE] 之后的帧不得被消费
  {
    const { stream } = chunkStream([
      enc.encode(frame('甲') + 'data: [DONE]\n\n' + frame('不应出现')),
    ]);
    const text = await collect(stream);
    if (text === '甲') ok('[DONE] 后的帧被丢弃');
    else fail(`[DONE] 未终止: ${JSON.stringify(text)}`);
  }

  // 3. [DONE] 后流不关闭也必须立即结束（旧代码会卡在 while read）
  {
    const { stream, state } = chunkStream([enc.encode(frame('收') + 'data: [DONE]\n\n')], true);
    const timeout = new Promise<string>(resolve => setTimeout(() => resolve('__TIMEOUT__'), 1000));
    const text = await Promise.race([collect(stream), timeout]);
    if (text === '收') ok('[DONE] 后读取器被取消，不等待流关闭');
    else fail(`[DONE] 后未停止: ${JSON.stringify(text)}`);
    if (state.cancelCalled) ok('[DONE] 触发 reader.cancel()');
    else fail('[DONE] 未取消底层流');
  }

  // 4. 行被切成两个 chunk（含 CRLF / 任意字节切分）
  {
    const body = frame('你好') + frame('世界') + 'data: [DONE]\n\n';
    const bytes = enc.encode(body);
    let allGood = true;
    let firstBad = '';
    for (let cut = 1; cut < bytes.length; cut++) {
      const { stream } = chunkStream([bytes.slice(0, cut), bytes.slice(cut)]);
      const text = await collect(stream);
      if (text !== '你好世界') { allGood = false; firstBad = `cut=${cut} → ${JSON.stringify(text)}`; break; }
    }
    if (allGood) ok(`任意字节位置切断 ${bytes.length - 1} 种情况均不丢字`);
    else fail(`跨 chunk 断行丢字: ${firstBad}`);
  }

  // 5. 逐字节喂入（最极端的 TCP 分片）
  {
    const bytes = enc.encode(frame('多字节中文测试') + 'data: [DONE]\n\n');
    const { stream } = chunkStream(Array.from(bytes, b => Uint8Array.of(b)));
    const text = await collect(stream);
    if (text === '多字节中文测试') ok('逐字节分片不破坏 UTF-8 多字节字符');
    else fail(`逐字节分片丢字: ${JSON.stringify(text)}`);
  }

  // 6. CRLF 行尾
  {
    const body = 'data: {"delta":{"text":"甲"}}\r\n\r\ndata: {"delta":{"text":"乙"}}\r\n\r\ndata: [DONE]\r\n\r\n';
    const { stream } = chunkStream([enc.encode(body)]);
    const text = await collect(stream);
    if (text === '甲乙') ok('CRLF 行尾');
    else fail(`CRLF 解析错误: ${JSON.stringify(text)}`);
  }

  // 7. 非法 JSON 跳过，后续帧继续
  {
    const body = 'data: {not json}\n\n' + frame('继续') + 'data: {"delta":{}}\n\n' + frame('正常');
    const { stream } = chunkStream([enc.encode(body)]);
    const text = await collect(stream);
    if (text === '继续正常') ok('非法 JSON / 空 delta 被跳过且不中断');
    else fail(`非法 JSON 处理错误: ${JSON.stringify(text)}`);
  }

  // 8. 最后一帧没有换行结尾（流结束时 flush）
  {
    const body = frame('末尾') + 'data: {"delta":{"text":"无换行"}}';
    const { stream } = chunkStream([enc.encode(body)]);
    const text = await collect(stream);
    if (text === '末尾无换行') ok('流结束 flush 无换行结尾的末帧');
    else fail(`末帧 flush 错误: ${JSON.stringify(text)}`);
  }
}

async function expectThrow(res: Response, expectedCode: string, label: string) {
  try {
    for await (const _ of readInterpretDeltas(res)) { /* drain */ }
    fail(`${label}: 未抛错`);
  } catch (e) {
    if (e instanceof InterpretRequestError && e.code === expectedCode) ok(`${label} → ${expectedCode}`);
    else fail(`${label}: 错误类型/码不对 = ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function testErrorClassification() {
  console.log('\n错误分类');

  const cases: Array<[number, string, string, boolean]> = [
    [404, 'api-missing', API_MISSING_MESSAGE, false],
    [503, 'not-configured', NOT_CONFIGURED_MESSAGE, true],
    [502, 'upstream', UPSTREAM_ERROR_MESSAGE, true],
    [400, 'bad-request', 'messages must not be empty', false],
    [405, 'method-not-allowed', '接口调用方式错误（405），请刷新页面后重试', false],
  ];

  for (const [status, code, expectedMessage, retryable] of cases) {
    const body = status === 400
      ? { error: 'messages must not be empty' }
      : { error: 'ignored' };
    const info = classifyInterpretFailure(status, body);
    const messageOk = info.message === expectedMessage;
    const retryOk = info.retryable === retryable;
    if (info.code === code && messageOk && retryOk) ok(`${status} → ${code}（retryable=${retryable}）`);
    else fail(`${status} 映射错误: code=${info.code} message=${JSON.stringify(info.message)} retryable=${info.retryable}`);
  }

  // 503 文案必须明确指向环境变量，且不得与「接口未实现」混淆
  if (NOT_CONFIGURED_MESSAGE.includes('DEEPSEEK_API_KEY') && NOT_CONFIGURED_MESSAGE.includes('MIMO_')) {
    ok('503 文案包含 DEEPSEEK_API_KEY / MIMO_* 指引');
  } else {
    fail('503 文案缺少环境变量指引');
  }

  // 400 优先展示后端 error 字段
  {
    const info = classifyInterpretFailure(400, { error: 'chart.palaces 长度必须为 12' });
    if (info.message === 'chart.palaces 长度必须为 12') ok('400 显示后端 error 字段');
    else fail(`400 未透传后端 error: ${JSON.stringify(info.message)}`);
  }

  // 400 无 body 时有不含误导性的兜底
  {
    const info = classifyInterpretFailure(400);
    if (info.code === 'bad-request' && info.message !== API_MISSING_MESSAGE) ok('400 无 body 时使用独立兜底文案');
    else fail('400 无 body 兜底错误');
  }

  // 读 Response：非 2xx 转成 InterpretRequestError
  await expectThrow(new Response(JSON.stringify({ error: 'AI provider not configured' }), { status: 503 }), 'not-configured', 'Response 503');
  await expectThrow(new Response(JSON.stringify({ error: 'upstream down' }), { status: 502 }), 'upstream', 'Response 502');
  await expectThrow(new Response(JSON.stringify({ error: 'bad payload' }), { status: 400 }), 'bad-request', 'Response 400');
  await expectThrow(new Response('not found', { status: 404 }), 'api-missing', 'Response 404（非 JSON body）');

  // 200 + 无 body
  {
    const res = new Response(null, { status: 200 });
    await expectThrow(res, 'empty-body', 'Response 200 无 body');
  }

  // 网络异常归一（可重试）
  {
    const info = normalizeInterpretError(new TypeError('Failed to fetch'));
    if (info.code === 'network' && info.retryable) ok('网络异常 → network（可重试）');
    else fail(`网络异常归一错误: ${JSON.stringify(info)}`);
  }

  // 非 2xx 不得被吞成空成功
  {
    const res = new Response(JSON.stringify({ error: 'AI provider not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
    try {
      let sawDelta = false;
      for await (const _ of readInterpretDeltas(res)) sawDelta = true;
      fail(`503 被当作成功流（sawDelta=${sawDelta}）`);
    } catch (e) {
      if (e instanceof InterpretRequestError && e.info.status === 503) ok('503 不会产出任何 delta');
      else fail('503 处理异常');
    }
  }
}

async function main() {
  console.log('\n/api/interpret 客户端回归');
  await testSseParsing();
  await testErrorClassification();

  if (failures === 0) {
    console.log('\n✅ interpret 客户端回归全过\n');
    process.exit(0);
  } else {
    console.error(`\n❌ interpret 客户端回归 ${failures} 处失败\n`);
    process.exit(1);
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
