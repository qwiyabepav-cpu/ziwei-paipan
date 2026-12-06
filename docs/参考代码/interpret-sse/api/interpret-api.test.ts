/**
 * 回归测试 — /api/interpret 后端（2026-11-19）
 *
 * 覆盖：
 * 1. serialize-chart 输出包含十二宫、亮度、四化、大限
 * 2. provider 配置解析在各种 env 组合下的行为
 * 3. 请求体校验对各种非法 body 的拒绝
 * 4. SSE 帧格式（前端按行解析的兼容性）+ 多字节字符不截断
 * 5. route 本身：405 / 503（无 Key 绝不能 404）/ 200 流（fetch 打桩，不调外部 API）
 *
 * 跑: npx tsx scripts/regression/interpret-api.test.ts
 * 不引 vitest，沿用仓库 tsx + node:assert 惯例。
 */
import assert from 'node:assert/strict';
import { generateChart } from '../../lib/ziwei/algorithm';
import { serializeChart, buildSystemPrompt } from '../../lib/interpret/serialize-chart';
import { resolveProvider, chatCompletionsUrl } from '../../lib/interpret/provider';
import { validateInterpretBody } from '../../lib/interpret/validate';
import { encodeDeltaFrame, encodeDoneFrame } from '../../lib/interpret/sse';
import { POST, GET } from '../../app/api/interpret/route';

const chart = generateChart({ year: 1990, month: 5, day: 20, hour: 6, gender: 'male' });
const decoder = new TextDecoder();

let checks = 0;
const ok = (msg: string) => { checks++; console.log(`  ✓ ${msg}`); };
const section = (title: string) => console.log(`\n${title}`);

// ── 1. serialize-chart ─────────────────────────────────────────
section('serialize-chart');
{
  const text = serializeChart(chart);

  const palaceNames = ['命宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫', '疾厄宫', '迁移宫', '交友宫', '官禄宫', '田宅宫', '福德宫', '父母宫'];
  // 盘面宫名可能为「仆役」而非「交友」，取实际盘面名做校验
  for (const p of chart.palaces) {
    assert.ok(text.includes(p.name), `序列化文本缺少宫位「${p.name}」`);
  }
  assert.equal(chart.palaces.length, 12);
  assert.ok(text.includes('【十二宫】'), '缺少十二宫段落');
  assert.ok(text.includes('【生年四化】'), '缺少生年四化段落');
  assert.ok(text.includes('【大限】'), '缺少大限段落');
  ok(`十二宫全部出现（含命宫 ${palaceNames[0]}）`);

  // 生年四化：每颗带 siHua 的星都应以「化X」出现，且都落在四化段落里
  const siHuaStars = chart.palaces.flatMap(p => p.stars.filter(s => s.siHua));
  assert.ok(siHuaStars.length > 0, '采样盘没有四化星，无法测试四化输出');
  const siHuaSection = text.split('【生年四化】')[1].split('【十二宫】')[0];
  for (const hua of ['禄', '权', '科', '忌']) {
    assert.ok(siHuaSection.includes(`化${hua}：`), `生年四化段缺少化${hua}`);
  }
  for (const star of siHuaStars) {
    assert.ok(siHuaSection.includes(`${star.name}`), `生年四化段缺少 ${star.name}化${star.siHua}`);
  }
  ok('生年四化（禄/权/科/忌）与落宫完整');

  // 亮度：至少一颗主星带 brightnessRaw，序列化里体现为括号
  const withBrightness = chart.palaces.flatMap(p => p.stars).find(s => s.brightnessRaw);
  assert.ok(withBrightness, '采样盘没有带亮度的星');
  assert.ok(text.includes(`(${withBrightness!.brightnessRaw})`), '缺少亮度标注');
  ok('亮度以 (庙/旺/…) 标注');

  // 大限：首尾年龄与当前大限
  const first = chart.daXians[0];
  assert.ok(text.includes(`${first.startAge}-${first.endAge}岁`), '缺少首个大限年龄段');
  assert.ok(text.includes('当前大限：'), '缺少当前大限');
  ok('大限年龄段与当前大限出现');

  // 空宫借星信息
  const empty = chart.palaces.find(p => p.isEmpty && p.borrowedStars?.length);
  if (empty) {
    assert.ok(text.includes('空宫'), '空宫未标注');
    assert.ok(text.includes(empty.borrowedStars![0]), '空宫借星缺失');
    ok('空宫借对宫信息出现');
  }

  // system prompt 立场 + 六亲免责
  const prompt = buildSystemPrompt(chart);
  assert.ok(prompt.includes('生年四化'), 'system prompt 缺少生年四化立场');
  assert.ok(prompt.includes('宫干自化') && prompt.includes('来因宫') && prompt.includes('大限四化'), 'system prompt 缺少飞星派禁用项');
  assert.ok(prompt.includes('六亲'), 'system prompt 缺少六亲免责');
  assert.ok(prompt.includes(text), 'system prompt 未内嵌命盘文本');
  ok('system prompt 含倪师立场、飞星派禁用项、六亲免责与命盘');
}

// ── 2. provider 解析 ───────────────────────────────────────────
section('provider 解析');
{
  assert.equal(resolveProvider({}), null, '空 env 应为 null');
  assert.equal(resolveProvider({ DEEPSEEK_API_KEY: '   ' }), null, '空白 key 应为 null');
  assert.equal(resolveProvider({ AI_PROVIDER: 'deepseek' }), null, 'deepseek 无 key 应为 null');
  ok('缺 Key → null（调用方据此返回 503）');

  const ds = resolveProvider({ DEEPSEEK_API_KEY: 'sk-test' });
  assert.deepEqual(ds, {
    baseURL: 'https://api.deepseek.com/v1',
    apiKey: 'sk-test',
    model: 'deepseek-chat',
  });
  ok('deepseek 默认 baseURL/model');

  const dsUpper = resolveProvider({ AI_PROVIDER: 'DeepSeek', DEEPSEEK_API_KEY: ' sk-x ' });
  assert.equal(dsUpper?.apiKey, 'sk-x');
  ok('provider 名大小写不敏感、key 去空白');

  assert.equal(
    resolveProvider({ AI_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'sk', MIMO_API_KEY: 'm' })?.apiKey,
    'sk',
    'AI_PROVIDER=deepseek 时不应误用 MIMO key',
  );
  ok('按 AI_PROVIDER 选择对应 key');

  assert.equal(
    resolveProvider({ AI_PROVIDER: 'mimo', MIMO_API_KEY: 'mk', MIMO_BASE_URL: 'https://x/v1' }),
    null,
    'mimo 缺 model 应为 null',
  );
  assert.equal(
    resolveProvider({ AI_PROVIDER: 'mimo', MIMO_API_KEY: 'mk', MIMO_MODEL: 'm' }),
    null,
    'mimo 缺 baseURL 应为 null',
  );
  assert.equal(
    resolveProvider({ AI_PROVIDER: 'mimo', MIMO_BASE_URL: 'https://x/v1', MIMO_MODEL: 'm' }),
    null,
    'mimo 缺 key 应为 null',
  );
  ok('mimo 三项缺一 → null');

  const mimo = resolveProvider({
    AI_PROVIDER: 'mimo',
    MIMO_API_KEY: 'mk',
    MIMO_BASE_URL: ' https://x.example/v1/ ',
    MIMO_MODEL: ' model-x ',
  });
  assert.deepEqual(mimo, { baseURL: 'https://x.example/v1', apiKey: 'mk', model: 'model-x' });
  assert.equal(chatCompletionsUrl(mimo!.baseURL), 'https://x.example/v1/chat/completions');
  ok('mimo 配置解析 + URL 拼接（去尾斜杠）');

  assert.equal(resolveProvider({ AI_PROVIDER: 'openai', DEEPSEEK_API_KEY: 'sk' }), null);
  ok('未知 provider → null');
}

// ── 3. 请求体校验 ─────────────────────────────────────────────
section('请求体校验');
{
  const good = { chart, messages: [{ role: 'user', content: '我的命格如何？' }] };
  const goodResult = validateInterpretBody(good);
  assert.equal(goodResult.ok, true);
  if (goodResult.ok) assert.equal(goodResult.value.messages.length, 1);
  ok('合法 body 通过');

  const badCases: [string, unknown][] = [
    ['null', null],
    ['数组', []],
    ['字符串', 'x'],
    ['缺 chart', { messages: [{ role: 'user', content: 'hi' }] }],
    ['chart 非对象', { chart: 'x', messages: [{ role: 'user', content: 'hi' }] }],
    ['palaces 缺失', { chart: {}, messages: [{ role: 'user', content: 'hi' }] }],
    ['palaces 非数组', { chart: { palaces: {} }, messages: [{ role: 'user', content: 'hi' }] }],
    ['palaces 11 宫', { chart: { palaces: new Array(11).fill({}) }, messages: [{ role: 'user', content: 'hi' }] }],
    ['palaces 13 宫', { chart: { palaces: new Array(13).fill({}) }, messages: [{ role: 'user', content: 'hi' }] }],
    ['messages 缺失', { chart }],
    ['messages 非数组', { chart, messages: 'hi' }],
    ['messages 空数组', { chart, messages: [] }],
    ['message 非对象', { chart, messages: ['hi'] }],
    ['role 非法', { chart, messages: [{ role: 'system', content: 'x' }] }],
    ['role 缺失', { chart, messages: [{ content: 'x' }] }],
    ['content 缺失', { chart, messages: [{ role: 'user' }] }],
    ['content 非字符串', { chart, messages: [{ role: 'user', content: 1 }] }],
    ['content 空白', { chart, messages: [{ role: 'user', content: '   ' }] }],
    ['content 空串', { chart, messages: [{ role: 'user', content: '' }] }],
    ['第二条非法', { chart, messages: [{ role: 'user', content: 'a' }, { role: 'bot', content: 'b' }] }],
  ];
  for (const [label, body] of badCases) {
    const r = validateInterpretBody(body);
    assert.equal(r.ok, false, `${label} 应被拒绝`);
    if (!r.ok) assert.ok(r.error.length > 0, `${label} 应带错误信息`);
  }
  ok(`拒绝 ${badCases.length} 种非法 body，且均带 error 文案`);

  // role 只接受 user/assistant，content 去空白后保留原文
  const trimmed = validateInterpretBody({ chart, messages: [{ role: 'assistant', content: ' 答 ' }] });
  assert.equal(trimmed.ok, true);
  if (trimmed.ok) assert.equal(trimmed.value.messages[0].content, ' 答 ');
  ok('assistant 合法；content 不做破坏性裁剪');
}

// ── 4. SSE 帧 ─────────────────────────────────────────────────
section('SSE 帧');
{
  const frame = decoder.decode(encodeDeltaFrame('紫微化科'));
  assert.equal(frame, 'data: {"delta":{"text":"紫微化科"}}\n\n');
  ok('增量帧格式严格匹配契约');

  const multiline = decoder.decode(encodeDeltaFrame('第一行\n第二行'));
  assert.equal(multiline.split('\n').filter(l => l.startsWith('data: ')).length, 1, '换行不应产生额外 data 行');
  const parsed = JSON.parse(multiline.slice(6).trim());
  assert.equal(parsed.delta.text, '第一行\n第二行');
  ok('文本内换行被 JSON 转义，不破坏分帧');

  const done = decoder.decode(encodeDoneFrame());
  assert.equal(done, 'data: [DONE]\n\n');
  ok('终止帧格式正确');

  // 服务端按完整字符串编码整帧：帧内只有一条 data 行，中文不被切
  const full = decoder.decode(encodeDeltaFrame('事业宫武曲化权'));
  assert.equal(full.split('\n').filter(l => l.startsWith('data: ')).length, 1);
  assert.equal(JSON.parse(full.slice(6).trim()).delta.text, '事业宫武曲化权');
  ok('服务端帧为完整字符串编码，UTF-8 多字节不被服务端截断');
}

// ── 5. route 行为（fetch 打桩，不调外部 API）──────────────────
section('route');
{
  const validBody = { chart, messages: [{ role: 'user', content: '请分析命宫' }] };
  const makeRequest = (body: unknown) => ({
    json: async () => body,
    signal: new AbortController().signal,
  });

  // 非 POST → 405
  for (const [name, fn] of [['GET', GET]] as const) {
    const res = await fn();
    assert.equal(res.status, 405, `${name} 应 405`);
    assert.deepEqual(await res.json(), { error: 'Method not allowed' });
  }
  ok('非 POST → 405 {error:"Method not allowed"}');

  // 非法 JSON → 400
  {
    const req = { json: async () => { throw new SyntaxError('bad'); }, signal: new AbortController().signal };
    const res = await POST(req as never);
    assert.equal(res.status, 400);
  }
  // 非法 body → 400
  {
    const res = await POST(makeRequest({ chart, messages: [] }) as never);
    assert.equal(res.status, 400);
    assert.ok(typeof (await res.json()).error === 'string');
  }
  ok('非法 JSON / 非法 body → 400');

  // 契约只查 palaces 长度；字段残缺的 chart 必须在序列化阶段被挡住 → 400（不是 502）
  {
    process.env.DEEPSEEK_API_KEY = 'sk-test';
    const realFetch = globalThis.fetch;
    let fetchCalled = false;
    globalThis.fetch = (async () => { fetchCalled = true; return new Response('', { status: 500 }); }) as typeof fetch;
    try {
      const brokenChart = { palaces: new Array(12).fill({}) };
      const res = await POST(makeRequest({ chart: brokenChart, messages: [{ role: 'user', content: 'hi' }] }) as never);
      assert.equal(res.status, 400, '残缺 chart 应 400');
      assert.equal(fetchCalled, false, '残缺 chart 不应打到上游');
    } finally {
      globalThis.fetch = realFetch;
    }
  }
  ok('palaces 长度合规但字段残缺 → 400，不误报 502');

  // 无 Key → 503，且绝不能是 404
  {
    const keys = ['AI_PROVIDER', 'DEEPSEEK_API_KEY', 'MIMO_API_KEY', 'MIMO_BASE_URL', 'MIMO_MODEL'];
    const saved = keys.map(k => process.env[k]);
    for (const k of keys) delete process.env[k];

    const res = await POST(makeRequest(validBody) as never);
    assert.equal(res.status, 503, '未配置 Key 必须 503');
    assert.notEqual(res.status, 404, '绝不能返回 404');
    assert.deepEqual(await res.json(), { error: 'AI provider not configured' });

    keys.forEach((k, i) => {
      if (saved[i] === undefined) delete process.env[k];
      else process.env[k] = saved[i];
    });
  }
  ok('未配置 Key → 503 {error:"AI provider not configured"}');

  // 上游报错 → 502
  {
    process.env.DEEPSEEK_API_KEY = 'sk-test';
    const realFetch = globalThis.fetch;
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response(JSON.stringify({ error: { message: 'upstream boom' } }), { status: 500 });
    }) as typeof fetch;

    try {
      const res = await POST(makeRequest(validBody) as never);
      assert.equal(res.status, 502);
      const body = await res.json();
      assert.ok(body.error.includes('upstream boom') || body.error.includes('500'));
      assert.equal(capturedUrl, 'https://api.deepseek.com/v1/chat/completions');
      const sent = JSON.parse(String(capturedInit?.body));
      assert.equal(sent.stream, true);
      assert.equal(sent.messages[0].role, 'system');
      assert.ok(sent.messages[0].content.includes('【命盘数据】'), 'system prompt 未注入命盘');
      assert.equal(sent.messages[1].content, '请分析命宫');
    } finally {
      globalThis.fetch = realFetch;
    }
  }
  ok('上游非 2xx → 502，请求体带 system prompt 与 stream:true');

  // 成功流 → 200 + 契约帧，前端解析能得到完整文本
  {
    process.env.DEEPSEEK_API_KEY = 'sk-test';
    const realFetch = globalThis.fetch;
    const upstreamText = '命宫紫微，主尊贵独立。\n三方四正见武曲化权，事业有成。';
    const upstreamSse =
      `data: ${JSON.stringify({ choices: [{ delta: { content: '命宫紫微，主尊贵独立。' } }] })}\n\n` +
      `data: ${JSON.stringify({ choices: [{ delta: { content: '\n三方四正见武曲化权，事业有成。' } }] })}\n\n` +
      'data: [DONE]\n\n';

    globalThis.fetch = (async () => {
      // 故意在 UTF-8 多字节字符中间切块，验证服务端 decoder 不截断
      const all = new TextEncoder().encode(upstreamSse);
      const cut = Math.floor(all.length / 2);
      let sent = false;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent) { controller.close(); return; }
          sent = true;
          controller.enqueue(all.slice(0, cut));
          controller.enqueue(all.slice(cut));
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }) as typeof fetch;

    try {
      const res = await POST(makeRequest(validBody) as never);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Content-Type'), 'text/event-stream');
      assert.equal(res.headers.get('Cache-Control'), 'no-cache');
      assert.ok(res.body, '应返回流');

      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let wire = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        wire += dec.decode(value, { stream: true });
      }

      // 与前端 InsightPanel 相同的解析方式
      let assistantText = '';
      let sawDone = false;
      for (const line of wire.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6);
        if (data === '[DONE]') { sawDone = true; continue; }
        const parsed = JSON.parse(data);
        assistantText += parsed.delta?.text ?? '';
      }
      assert.equal(assistantText, upstreamText, '前端解析出的文本应与上游一致');
      assert.equal(sawDone, true, '必须发送 [DONE] 终止帧');
      // 帧内不能有裸换行（除帧分隔）
      for (const line of wire.split('\n')) {
        assert.ok(line === '' || line.startsWith('data: '), `出现非法帧行: ${JSON.stringify(line)}`);
      }
      ok('200 → SSE 帧可被前端逐行解析，文本完整、含 [DONE]');
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  // 上游按 1 字节切块（必然切在 UTF-8 多字节字符中间）+ CRLF + 无空格 data:
  {
    process.env.DEEPSEEK_API_KEY = 'sk-test';
    const realFetch = globalThis.fetch;
    const pieces = ['紫微在命宫，', '主尊贵。\n', '三方见禄存。'];
    const upstreamSse =
      `data:${JSON.stringify({ choices: [{ delta: { content: pieces[0] } }] })}\r\n\r\n` +
      `data: ${JSON.stringify({ choices: [{ delta: { content: pieces[1] } }] })}\r\n\r\n` +
      `data: ${JSON.stringify({ choices: [{ delta: { content: pieces[2] } }] })}\r\n\r\n` +
      'data: [DONE]\r\n\r\n';

    globalThis.fetch = (async () => {
      const all = new TextEncoder().encode(upstreamSse);
      let i = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (i >= all.length) { controller.close(); return; }
          controller.enqueue(all.slice(i, i + 1));
          i++;
        },
      });
      return new Response(body, { status: 200 });
    }) as typeof fetch;

    try {
      const res = await POST(makeRequest(validBody) as never);
      assert.equal(res.status, 200);
      const wire = await new Response(res.body).text();
      let assistantText = '';
      for (const line of wire.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6);
        if (data === '[DONE]') continue;
        assistantText += JSON.parse(data).delta?.text ?? '';
      }
      assert.equal(assistantText, pieces.join(''), '1 字节切块下多字节字符不应损坏');
      ok('上游按字节切块 / CRLF / data:无空格 → 文本无损');
    } finally {
      globalThis.fetch = realFetch;
    }
  }
}

console.log(`\ninterpret-api regression passed (${checks} 组断言)\n`);
