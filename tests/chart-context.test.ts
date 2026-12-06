import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart } from '../lib/ziwei/algorithm';
import { buildChartContext } from '../lib/ziwei/context';
import { detectPatterns } from '../lib/ziwei/patterns';

test('buildChartContext：输出本命四化、三方四正、空宫借星、长生十二神与十二宫档案', () => {
  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5, // 巳时
    gender: 'male',
    name: '测试命造',
  });

  const ctx = buildChartContext(chart);

  assert.match(ctx, /【命主基本信息】/);
  assert.match(ctx, /测试命造/);
  assert.match(ctx, /癸未年/);
  assert.match(ctx, /金四局/);

  assert.match(ctx, /【本命生年四化落宫】/);
  assert.match(ctx, /本命禄:破军→命宫\[乙丑\]/);
  assert.match(ctx, /本命忌:贪狼→官禄宫\[丁巳\]/);

  assert.match(ctx, /【命宫三方四正】/);
  assert.match(ctx, /命宫\(本宫\)\[乙丑\]/);
  assert.match(ctx, /财帛宫\(三合\)\[辛酉\]/);
  assert.match(ctx, /官禄宫\(三合\)\[丁巳\]/);
  assert.match(ctx, /迁移宫\(对宫\)\[己未\]/);

  assert.match(ctx, /【空宫借星】/);
  assert.match(ctx, /夫妻宫\[癸亥\] 为空宫 → 借对宫 官禄宫\[丁巳\] 主星：廉贞\(陷\) 贪狼\(陷\)\[化忌\]/);

  assert.match(ctx, /【程序预检格局（已按教材与古籍口径校验）】/);
  assert.match(ctx, /【十二宫完整星曜档案】/);
  assert.match(ctx, /命宫\[命\]\[乙丑·帝旺\]/);
});

test('buildChartContext：同步流年视图与流年四化飞星', () => {
  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
  });

  const ctx = buildChartContext(chart, {
    view: 'liunian',
    liunianYear: 2026,
    liuyueMonth: 12,
  });

  assert.match(ctx, /当前界面视图: 2026年流年/);
  assert.match(ctx, /流年命宫（2026 丙午年）/);
  assert.match(ctx, /流年四化（2026 丙干）：年禄:天同→.*\| 年权:天机→.*\| 年科:文昌→.*\| 年忌:廉贞→/);
});

test('buildChartContext：命中预检格局时原样注入格局描述', () => {
  // 1957-7-7 午时 女（教材案例之一，检查 detectPatterns 结果均出现在 context 中）
  const chart = generateChart({
    year: 1957,
    month: 7,
    day: 7,
    hour: 6,
    gender: 'female',
  });
  const patterns = detectPatterns(chart);
  const ctx = buildChartContext(chart);

  assert.ok(patterns.length > 0, '测试案例应命中至少一个预设格局');
  for (const pat of patterns) {
    assert.ok(ctx.includes(pat.name), `context 应包含预检格局 ${pat.name}`);
  }
});
