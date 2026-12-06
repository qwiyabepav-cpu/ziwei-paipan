import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart } from '../lib/ziwei/algorithm';
import { buildChartContext } from '../lib/ziwei/context';
import {
  analyzeChartDeep,
  buildMultiYearTransitTimeline,
  formatMasterDiagnosis,
} from '../lib/ziwei/inference-engine';

test('analyzeChartDeep：邻宫夹拱（辅弼夹 / 羊陀夹忌 / 空劫夹）准确检出', () => {
  // 遍历常见真实日期，寻找含 辅弼夹 / 羊陀夹忌 / 空劫夹 的盘面并验证逻辑闭环
  let foundYangTuo = false;
  let foundFuBi = false;
  let foundKongJie = false;

  for (let month = 1; month <= 12; month += 1) {
    for (let hour = 0; hour < 12; hour += 1) {
      const chart = generateChart({
        year: 1990 + (month % 10),
        month,
        day: 12,
        hour,
        gender: month % 2 === 0 ? 'male' : 'female',
      });
      const diag = analyzeChartDeep(chart);
      for (const c of diag.clampings) {
        if (c.flankName.includes('羊陀夹')) {
          foundYangTuo = true;
          const prev = chart.palaces.find(p => p.branch === (c.palaceBranch + 11) % 12)!;
          const next = chart.palaces.find(p => p.branch === (c.palaceBranch + 1) % 12)!;
          const hasFlank =
            (prev.stars.some(s => s.name === '擎羊') && next.stars.some(s => s.name === '陀罗')) ||
            (prev.stars.some(s => s.name === '陀罗') && next.stars.some(s => s.name === '擎羊'));
          assert.equal(hasFlank, true, '羊陀夹必须由擎羊与陀罗分居前后邻宫构成');
        }
        if (c.flankName === '辅弼夹') foundFuBi = true;
        if (c.flankName === '空劫夹') foundKongJie = true;
      }
      if (foundYangTuo && foundFuBi && foundKongJie) break;
    }
    if (foundYangTuo && foundFuBi && foundKongJie) break;
  }

  assert.equal(foundYangTuo, true, '抽样命盘应能检出羊陀夹/羊陀夹忌');
  assert.equal(foundFuBi, true, '抽样命盘应能检出辅弼夹');
  assert.equal(foundKongJie, true, '抽样命盘应能检出空劫夹');
});

test('analyzeChartDeep：三层四化叠宫、12大限全周期评级、破格审计与人格反差', () => {
  const chart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
    name: '测试癸未男',
  });

  const diag = analyzeChartDeep(chart, { view: 'liunian', liunianYear: 2026 });

  assert.equal(diag.daXianTimeline.length, chart.daXians.length);
  assert.ok(diag.bestDaXians.length >= 1);
  assert.ok(diag.riskiestDaXians.length >= 1);
  assert.ok(
    diag.bestDaXians[0].score >= diag.riskiestDaXians[0].score,
    '黄金大限评分必须高于等于高危大限评分'
  );

  // 2003年癸未命造在寅午戌（2026丙午）等三层四化至少有叠宫分析，且人格反差与前事验盘非空
  assert.ok(diag.personaContrast.outerMask.length > 10);
  assert.ok(diag.personaContrast.innerCore.length > 10);
  assert.ok(diag.personaContrast.tearPoint.length > 10);
  assert.ok(diag.calibrationClues.length >= 1);
  assert.ok(diag.hardJudgments.length >= 1);

  // 2003-06-08 巳时男：夫妻为空宫借对宫廉贪(陷)+贪狼化忌，且官禄宫贪狼化忌
  assert.ok(
    diag.patternAudits.some(p => p.name === '半空折翅' && p.status === '破格警示'),
    '廉贪陷落巳亥应命中「半空折翅」破格警示'
  );

  const formatted = formatMasterDiagnosis(diag);
  assert.match(formatted, /1\. 邻宫夹拱/);
  assert.match(formatted, /2\. 三层四化叠宫冲突/);
  assert.match(formatted, /4\. 十二大限全周期攻守评级/);
  assert.match(formatted, /5\. 人设反差/);
  assert.match(formatted, /7\. 核心硬断语直查/);

  const ctx = buildChartContext(chart, { view: 'liunian', liunianYear: 2026 });
  assert.match(ctx, /【宗师确定性推理底稿/);
  assert.match(ctx, /一生最起势黄金限/);
  assert.match(ctx, /一生最易翻车高危限/);
});

test('analyzeChartDeep：三层四化双忌交冲与禄逢冲破识别', () => {
  const chart = generateChart({
    year: 1990,
    month: 5,
    day: 15,
    hour: 6,
    gender: 'male',
  });

  // 遍历数年寻找必然出现三层双忌/禄忌交战的流年
  let sawDoubleJiOrConflict = false;
  for (let y = 2020; y <= 2032; y += 1) {
    const diag = analyzeChartDeep(chart, { view: 'liunian', liunianYear: y });
    if (diag.sihuaOverlays.some(o => o.kind === '重灾警报' || o.kind === '吉凶交战')) {
      sawDoubleJiOrConflict = true;
      break;
    }
  }
  assert.equal(sawDoubleJiOrConflict, true, '12年流年循环内应命中至少一次三层四化重灾警报或禄忌交战');
});

test('analyzeChartDeep：过滤85岁以上超高龄大限且必输出紧接下一大限；buildMultiYearTransitTimeline：精确解析24年劳动节与半年节点', () => {
  const chenChart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 4,
    gender: 'male',
    name: '癸未辰时男',
  });
  const chenDiag = analyzeChartDeep(chenChart, { view: 'liunian', liunianYear: 2026 });
  assert.ok(
    chenDiag.bestDaXians.every(d => d.startAge <= 78),
    '一生最起势黄金限不得选入 80 岁以上超高龄限'
  );
  assert.ok(
    chenDiag.riskiestDaXians.every(d => d.startAge <= 78),
    '一生最易翻车高危限不得选入 112 岁这类超高龄限'
  );
  const chenFmt = formatMasterDiagnosis(chenDiag);
  assert.match(chenFmt, /紧接下一大限（严禁跳过）/);

  const siChart = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
    name: '癸未巳时男',
  });
  const timeline = buildMultiYearTransitTimeline(siChart, {
    anchorYear: 2026,
    queryTexts: ['24年劳动节之前十天左右谈的，谈了半年就同居了，2027和明年怎么走？'],
  });
  assert.match(timeline, /【多流年时间轴与历史事件确定性回溯】/);
  assert.match(timeline, /2024 甲辰/);
  assert.match(timeline, /2024-04-21/);
  assert.match(timeline, /官禄宫\[丁巳\]/);
  assert.match(timeline, /2027 丁未/);
  assert.match(timeline, /2028 戊申/);
});
