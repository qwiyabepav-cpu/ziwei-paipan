import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

import { generateChart } from '../lib/ziwei/algorithm';
import { closeDbForTesting } from '../lib/server/db';
import { getOrCreateSyncToken } from '../lib/server/auth';
import {
  runMasterCouncil,
  setAnthropicClientForTesting,
  type AnthropicClientLike,
  type AnthropicCreateParams,
  type AnthropicStreamEvent,
  type CouncilSsePayload,
} from '../lib/server/council';
import { POST as interpretPost } from '../app/api/interpret/route';
import type { BirthInfo } from '../lib/ziwei/types';

const SAMPLE_BIRTH: BirthInfo = {
  year: 1992,
  month: 8,
  day: 16,
  hour: 4, // 辰时
  gender: 'male',
  name: '测试命主',
};

function makeTempDb(): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-council-test-'));
  return { dir, dbPath: path.join(dir, 'ziwei.db') };
}

function makeTextStream(chunks: string[]): AsyncIterable<AnthropicStreamEvent> {
  return {
    async *[Symbol.asyncIterator]() {
      yield { type: 'content_block_delta', delta: { type: 'thinking_delta' } };
      for (const text of chunks) {
        await new Promise(resolve => setTimeout(resolve, 2));
        yield { type: 'content_block_delta', delta: { type: 'text_delta', text } };
      }
      yield { type: 'message_stop' };
    },
  };
}

function parseSsePayloads(rawText: string): { events: CouncilSsePayload[]; done: boolean } {
  const events: CouncilSsePayload[] = [];
  let done = false;
  for (const line of rawText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data: ')) continue;
    const body = trimmed.slice(6).trim();
    if (body === '[DONE]') {
      done = true;
      continue;
    }
    events.push(JSON.parse(body) as CouncilSsePayload);
  }
  return { events, done };
}

test('runMasterCouncil：阶段1-3严格限制最大并发<=2，且支持runWithClient与ANTHROPIC_COUNCIL_MODEL', async () => {
  const chart = generateChart(SAMPLE_BIRTH);
  const prevCouncilModel = process.env.ANTHROPIC_COUNCIL_MODEL;
  process.env.ANTHROPIC_COUNCIL_MODEL = 'claude-test-council-model';

  let activeAnalysts = 0;
  let maxObservedConcurrency = 0;
  let totalCalls = 0;
  const modelsUsed: string[] = [];
  const emitted: CouncilSsePayload[] = [];

  const mockClient: AnthropicClientLike = {
    messages: {
      create: (async (params: AnthropicCreateParams) => {
        totalCalls += 1;
        modelsUsed.push(params.model);
        if (!params.stream) {
          activeAnalysts += 1;
          maxObservedConcurrency = Math.max(maxObservedConcurrency, activeAnalysts);
          await new Promise(resolve => setTimeout(resolve, 20));
          activeAnalysts -= 1;
          return { content: [{ type: 'text', text: '专委底稿：按三方四正与大限评分直断。' }] };
        }
        return makeTextStream([
          '**【一句话结论】**\n此盘主线清晰，宜先专精后掌权。\n',
          '**【核心判断】**\n◎ 当前大限稳中推进，不可盲目加杠杆。',
        ]);
      }) as AnthropicClientLike['messages']['create'],
    },
  };

  try {
    const result = await runMasterCouncil(
      {
        chart,
        messages: [{ role: 'user', content: '请做命格总览' }],
        onEvent: evt => {
          emitted.push(evt);
        },
      },
      {
        runWithClient: fn => fn(mockClient),
        sleep: () => Promise.resolve(),
        baseBackoffMs: 1,
      },
    );

    assert.equal(totalCalls, 4, '应执行 3 次专委分析 + 1 次宗师流式合成');
    assert.ok(maxObservedConcurrency <= 2, `最大并发不应超过 2，实际为 ${maxObservedConcurrency}`);
    assert.equal(maxObservedConcurrency, 2, '3 个专委应利用并发槽位达到 maxConcurrency = 2');
    assert.ok(modelsUsed.every(m => m === 'claude-test-council-model'));
    assert.equal(result.repaired, false);
    assert.equal(result.audit.passed, true);

    const stages = emitted.filter(e => e.councilStage).map(e => e.councilStage!);
    assert.ok(stages.some(s => s.stage === 1 && s.total === 6 && s.status === 'done'));
    assert.ok(stages.some(s => s.stage === 6 && s.total === 6 && s.status === 'done'));
    assert.ok(emitted.some(e => e.audit?.passed === true));
  } finally {
    if (prevCouncilModel === undefined) delete process.env.ANTHROPIC_COUNCIL_MODEL;
    else process.env.ANTHROPIC_COUNCIL_MODEL = prevCouncilModel;
  }
});

test('runMasterCouncil：429限流触发优雅串行降级并继续完成全流程', async () => {
  const chart = generateChart(SAMPLE_BIRTH);
  const emitted: CouncilSsePayload[] = [];
  let activeAnalysts = 0;
  let fallbackTriggered = false;
  let maxConcurrencyAfterFallback = 0;
  let firstAttempt = true;

  const mockClient: AnthropicClientLike = {
    messages: {
      create: (async (params: AnthropicCreateParams) => {
        if (!params.stream) {
          activeAnalysts += 1;
          if (fallbackTriggered) {
            maxConcurrencyAfterFallback = Math.max(maxConcurrencyAfterFallback, activeAnalysts);
          }
          await new Promise(resolve => setTimeout(resolve, 10));
          if (firstAttempt) {
            firstAttempt = false;
            fallbackTriggered = true;
            activeAnalysts -= 1;
            const err = Object.assign(new Error('429 rate limit exceeded'), { status: 429 });
            throw err;
          }
          activeAnalysts -= 1;
          return { content: [{ type: 'text', text: '限流恢复后生成的专委研判要点。' }] };
        }
        return makeTextStream(['**【一句话结论】**\n先守后攻，切忌合伙垫资。']);
      }) as AnthropicClientLike['messages']['create'],
    },
  };

  const result = await runMasterCouncil(
    {
      chart,
      messages: [{ role: 'user', content: '今年财运如何？' }],
      onEvent: evt => {
        emitted.push(evt);
      },
    },
    {
      client: mockClient,
      sleep: () => Promise.resolve(),
      baseBackoffMs: 1,
    },
  );

  assert.equal(result.audit.passed, true);
  assert.ok(result.text.includes('先守后攻'));
  assert.equal(
    maxConcurrencyAfterFallback,
    1,
    `429 触发降级后剩余及重试请求必须严格串行（并发=1），实际为 ${maxConcurrencyAfterFallback}`,
  );
  const fallbackEvents = emitted.filter(e => e.councilStage?.status === 'fallback');
  assert.ok(fallbackEvents.length >= 1, '应发出 status=fallback 的阶段事件');
});

test('runMasterCouncil：Stage 5 红队检出巴纳姆与错星后触发1次定向修正并最终通过审计', async () => {
  const chart = generateChart(SAMPLE_BIRTH);
  const emitted: CouncilSsePayload[] = [];
  const mingPalace = chart.palaces.find(p => p.isMingGong)!;
  const wrongStar = mingPalace.stars.some(s => s.name === '紫微') ? '破军' : '紫微';

  let repairCalls = 0;
  let capturedRepairPrompt = '';

  const mockClient: AnthropicClientLike = {
    messages: {
      create: (async (params: AnthropicCreateParams) => {
        if (!params.stream) {
          const lastUser = params.messages[params.messages.length - 1]?.content ?? '';
          if (lastUser.includes('0-token红队确定性审计闸门')) {
            repairCalls += 1;
            capturedRepairPrompt = lastUser;
            return {
              content: [
                {
                  type: 'text',
                  text: '**【一句话结论】**\n命盘根基重在专业立身，绝不可轻信熟人口头画饼而代人担保。\n\n**【核心判断】**\n◎ 必须靠一技之长稳扎稳打，严控大限转换期的现金流敞口。',
                },
              ],
            };
          }
          return { content: [{ type: 'text', text: '专委底稿完成。' }] };
        }
        // 初稿故意含巴纳姆黑名单词与错误命宫主星
        return makeTextStream([
          `**【一句话结论】**\n命宫坐${wrongStar}，整体好坏参半，机遇与挑战并存。\n`,
          '**【核心判断】**\n◎ 只要努力、调整心态就值得期待。',
        ]);
      }) as AnthropicClientLike['messages']['create'],
    },
  };

  const result = await runMasterCouncil(
    {
      chart,
      messages: [{ role: 'user', content: '请批断事业与性格' }],
      onEvent: evt => {
        emitted.push(evt);
      },
    },
    {
      client: mockClient,
      sleep: () => Promise.resolve(),
      baseBackoffMs: 1,
    },
  );

  assert.equal(repairCalls, 1, '红队命中硬伤后应且仅触发 1 次定向修正请求');
  assert.ok(capturedRepairPrompt.includes('BARNUM_OR_AI_WATER'));
  assert.ok(capturedRepairPrompt.includes('WRONG_PALACE_MAJOR_STAR'));
  assert.equal(result.repaired, true);
  assert.equal(result.audit.passed, true);
  assert.equal(result.audit.errors.length, 0);

  assert.ok(
    emitted.some(e => typeof e.replaceText === 'string' && e.replaceText.includes('命盘根基重在专业立身')),
    '应发出 replaceText 事件以替换前端草稿',
  );
  assert.ok(
    emitted.some(e => e.councilStage?.stage === 6 && e.councilStage.status === 'repaired'),
    '阶段 6 应发出 repaired 状态',
  );
  const finalAuditEvt = emitted.findLast(e => Boolean(e.audit));
  assert.equal(finalAuditEvt?.audit?.passed, true);
});

test('app/api/interpret/route POST：401鉴权拦截、fast模式注入原子规则与audit、council模式全链路SSE', async () => {
  const prevPath = process.env.ZIWEI_DB_PATH;
  const prevToken = process.env.ZIWEI_SYNC_TOKEN;
  const { dir, dbPath } = makeTempDb();
  const chart = generateChart(SAMPLE_BIRTH);

  try {
    process.env.ZIWEI_DB_PATH = dbPath;
    delete process.env.ZIWEI_SYNC_TOKEN;
    closeDbForTesting();
    const token = getOrCreateSyncToken();

    // 1. 未授权远端请求必须返回 401
    const unauthRes = await interpretPost(
      new NextRequest('http://100.95.246.48:3002/api/interpret', {
        method: 'POST',
        headers: {
          host: '100.95.246.48:3002',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          chart,
          messages: [{ role: 'user', content: '命格总览' }],
        }),
      }),
    );
    assert.equal(unauthRes.status, 401);

    // 2. fast 模式：校验原子规则注入与流尾 { audit }
    let capturedFastSystem = '';
    setAnthropicClientForTesting({
      messages: {
        create: (async (params: AnthropicCreateParams) => {
          capturedFastSystem = params.system ?? '';
          if (!params.stream) {
            return { content: [{ type: 'text', text: '专委底稿完成。' }] };
          }
          return makeTextStream(['**【一句话结论】**\n先立专精后求扩局，避开高杠杆合伙。']);
        }) as AnthropicClientLike['messages']['create'],
      },
    });

    const fastRes = await interpretPost(
      new NextRequest('http://100.95.246.48:3002/api/interpret', {
        method: 'POST',
        headers: {
          host: '100.95.246.48:3002',
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          chart,
          mode: 'fast',
          messages: [{ role: 'user', content: '请分析事业与财运' }],
        }),
      }),
    );
    assert.equal(fastRes.status, 200);
    const fastParsed = parseSsePayloads(await fastRes.text());
    assert.equal(fastParsed.done, true);
    assert.ok(capturedFastSystem.includes('原子规则'), 'fast 模式应注入原子规则上下文');
    assert.ok(fastParsed.events.some(e => e.delta?.text?.includes('先立专精后求扩局')));
    const fastAudit = fastParsed.events.find(e => e.audit)?.audit;
    assert.ok(fastAudit, 'fast 模式应在结束前发出 { audit } 事件');
    assert.equal(fastAudit.passed, true);

    // 3. council 模式：校验 6 阶段事件、流式正文与 { audit }
    const councilRes = await interpretPost(
      new NextRequest('http://127.0.0.1:3002/api/interpret', {
        method: 'POST',
        headers: {
          host: '127.0.0.1:3002',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          chart,
          mode: 'council',
          messages: [{ role: 'user', content: '请做宗师会诊总览' }],
        }),
      }),
    );
    assert.equal(councilRes.status, 200);
    const councilParsed = parseSsePayloads(await councilRes.text());
    assert.equal(councilParsed.done, true);
    assert.ok(councilParsed.events.some(e => e.councilStage?.stage === 1));
    assert.ok(councilParsed.events.some(e => e.councilStage?.stage === 5));
    assert.ok(councilParsed.events.some(e => e.councilStage?.stage === 6 && e.councilStage.status === 'done'));
    assert.ok(councilParsed.events.some(e => e.delta?.text?.includes('先立专精后求扩局')));
    assert.equal(councilParsed.events.findLast(e => e.audit)?.audit?.passed, true);
  } finally {
    setAnthropicClientForTesting(null);
    closeDbForTesting();
    if (prevPath === undefined) delete process.env.ZIWEI_DB_PATH;
    else process.env.ZIWEI_DB_PATH = prevPath;
    if (prevToken === undefined) delete process.env.ZIWEI_SYNC_TOKEN;
    else process.env.ZIWEI_SYNC_TOKEN = prevToken;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
