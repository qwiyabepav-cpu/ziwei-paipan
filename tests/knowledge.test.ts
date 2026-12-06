import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart } from '../lib/ziwei/algorithm';
import {
  formatKnowledgeForPrompt,
  getKnowledgeIndex,
  retrieveKnowledge,
  toKnowledgeCitations,
} from '../lib/ziwei/knowledge';

test('knowledge-index：纯度校验与分集范围（16 集 P01–P37，不含 P48 与噪音标记）', () => {
  const index = getKnowledgeIndex();
  assert.ok(index.entries.length >= 1500, `应至少收录 1500 条有效原话，当前 ${index.entries.length}`);
  assert.equal(index.sourceEpisodes.length, 16);

  const episodes = new Set(index.entries.map(e => e.episode));
  assert.equal(episodes.has('P48'), false, '不得包含 P48 易经推命内容');
  assert.equal(episodes.has('P11'), true);
  assert.equal(episodes.has('P29'), true);

  const forbidden = ['〔叠图〕', '〔推断〕', '〔板书〕', '〔指代〕', '待核'];
  for (const entry of index.entries) {
    const text = `${entry.question ?? ''} ${entry.content}`;
    for (const marker of forbidden) {
      assert.equal(text.includes(marker), false, `${entry.id} 不得包含 ${marker}`);
    }
    if (entry.bilibiliUrl) {
      assert.match(entry.bilibiliUrl, /^https:\/\/www\.bilibili\.com\/video\//);
    }
  }
});

test('retrieveKnowledge：典型命盘检索数量、配额与核心相关性', () => {
  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
  });

  const entries = retrieveKnowledge(chart, { query: '请生成命格总览', limit: 15 });
  assert.ok(entries.length >= 12 && entries.length <= 18, `返回条数应在 12–18 之间，实际 ${entries.length}`);

  const caseCount = entries.filter(e => e.tier === 'case').length;
  const wisdomCount = entries.filter(e => e.tier === 'wisdom').length;
  assert.ok(caseCount <= 2, `参考命例硬上限为 2 条，实际 ${caseCount}`);
  assert.ok(wisdomCount >= 1, `应保底至少 1 条处世心法，实际 ${wisdomCount}`);

  const episodes = new Set(entries.map(e => e.episode));
  assert.ok(episodes.has('P11') || episodes.has('P29'), '紫微在丑/廉贪在巳盘应命中 P11 或 P29');

  const citations = toKnowledgeCitations(entries);
  assert.equal(citations.length, entries.length);
  assert.ok(citations.some(c => Boolean(c.bilibiliUrl)), '应附带可跳转的 B 站时间码链接');

  const formatted = formatKnowledgeForPrompt(entries);
  assert.ok(formatted.includes('[P'), '格式化提示词应包含集数出处标记');
});

test('retrieveKnowledge：不同提问专题动态切换检索结果', () => {
  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
  });

  const loveEntries = retrieveKnowledge(chart, { query: '请深度分析感情婚姻运' });
  const careerEntries = retrieveKnowledge(chart, { query: '请深度分析事业运与财运' });

  const loveIds = new Set(loveEntries.map(e => e.id));
  const overlapCount = careerEntries.filter(e => loveIds.has(e.id)).length;
  assert.ok(overlapCount < 10, `感情与事业提问的检索结果应明显区分，当前重叠 ${overlapCount} 条`);

  assert.ok(
    loveEntries.some(e => e.tags.topics.includes('love') || e.tags.palaces.includes('夫妻宫') || e.tags.palaces.includes('福德宫')),
    '感情提问应命中夫妻/福德/婚姻相关原话',
  );
  assert.ok(
    careerEntries.some(e => e.tags.topics.includes('career') || e.tags.topics.includes('wealth') || e.tags.palaces.includes('官禄宫') || e.tags.palaces.includes('财帛宫')),
    '事业财运提问应命中官禄/财帛/事业相关原话',
  );
});
