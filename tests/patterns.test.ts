import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart } from '../lib/ziwei/algorithm';
import { detectPatterns } from '../lib/ziwei/patterns';
import type { Palace, Star, ZiweiChart } from '../lib/ziwei/types';

const PALACE_NAMES = [
  '命宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫', '疾厄宫',
  '迁移宫', '交友宫', '官禄宫', '田宅宫', '福德宫', '父母宫',
];

function makeChart(mingBranch: number, starsByBranch: Record<number, Star[]>): ZiweiChart {
  const palaces: Palace[] = Array.from({ length: 12 }, (_, branch) => ({
    branch,
    stem: 0,
    name: PALACE_NAMES[(mingBranch - branch + 12) % 12],
    stars: starsByBranch[branch] ?? [],
  }));
  return {
    birthInfo: { year: 2000, month: 1, day: 1, hour: 0, gender: 'male' },
    lunarInfo: {
      lunarYear: 2000, lunarMonth: 1, lunarDay: 1,
      yearStem: 0, yearBranch: 0, isLeapMonth: false,
    },
    mingGongBranch: mingBranch,
    shenGongBranch: mingBranch,
    wuxingJu: 2,
    wuxingJuName: '水二局',
    ziweiPos: 0,
    palaces,
    daXians: [],
    currentAge: 1,
    currentDaXianIndex: 0,
  };
}

const sun = (brightness: Star['brightness']): Star => ({ name: '太阳', type: 'major', brightness });
const moon = (brightness: Star['brightness']): Star => ({ name: '太阴', type: 'major', brightness });

test('日月夹命：日月分别在命宫左右相邻宫且命宫空宫时成立', () => {
  const chart = makeChart(9, {
    [8]: [sun('bright')],
    [9]: [],
    [10]: [moon('bright')],
  });
  assert.ok(detectPatterns(chart).some(p => p.name === '日月夹命'));
});

test('日月对拱不得误报为日月夹命', () => {
  const chart = makeChart(9, {
    [3]: [sun('bright')],
    [9]: [moon('bright')],
  });
  assert.ok(!detectPatterns(chart).some(p => p.name === '日月夹命'));
});

test('日月相邻但命宫有主星时不按夹命判定', () => {
  const chart = makeChart(9, {
    [8]: [sun('bright')],
    [9]: [{ name: '巨门', type: 'major', brightness: 'bright' }],
    [10]: [moon('bright')],
  });
  assert.ok(!detectPatterns(chart).some(p => p.name === '日月夹命'));
});

test('日月相邻但未均庙旺时不成日月夹命', () => {
  const chart = makeChart(9, {
    [8]: [sun('normal')],
    [9]: [],
    [10]: [moon('bright')],
  });
  assert.ok(!detectPatterns(chart).some(p => p.name === '日月夹命'));
});

test('机月同梁：仅三颗主星会照时不得误报', () => {
  const chart = makeChart(5, {
    [5]: [{ name: '天机', type: 'major' }],
    [1]: [{ name: '太阴', type: 'major' }],
    [9]: [{ name: '天梁', type: 'major' }],
  });
  assert.ok(!detectPatterns(chart).some(p => p.name === '机月同梁格'));
});

test('机月同梁：四颗主星会齐命财官迁时成立', () => {
  const chart = makeChart(5, {
    [5]: [{ name: '天机', type: 'major' }],
    [1]: [{ name: '太阴', type: 'major' }],
    [9]: [{ name: '天梁', type: 'major' }],
    [11]: [{ name: '天同', type: 'major' }],
  });
  assert.ok(detectPatterns(chart).some(p => p.name === '机月同梁格'));
});

test('杀破狼：三颗主星会齐命财官迁时成立', () => {
  const chart = makeChart(5, {
    [5]: [{ name: '七杀', type: 'major' }],
    [1]: [{ name: '破军', type: 'major' }],
    [9]: [{ name: '贪狼', type: 'major' }],
  });
  assert.ok(detectPatterns(chart).some(p => p.name === '杀破狼格'));
});

test('杀破狼：迁移宫与命宫同样计入三方四正', () => {
  const chart = makeChart(5, {
    [5]: [{ name: '七杀', type: 'major' }],
    [1]: [{ name: '破军', type: 'major' }],
    [11]: [{ name: '贪狼', type: 'major' }],
  });
  assert.ok(detectPatterns(chart).some(p => p.name === '杀破狼格'));
});

test('辅星化忌入命或迁移能被检出', () => {
  const chart = generateChart({ year: 1980, month: 1, day: 1, hour: 1, gender: 'male' });
  const qianPalace = chart.palaces.find(p => p.branch === (chart.mingGongBranch + 6) % 12)!;
  const jiStar = qianPalace.stars.find(s => s.name === '文曲');
  assert.equal(jiStar?.siHua, '忌');
  assert.ok(detectPatterns(chart).some(p => p.name === '文曲化忌入迁移'));
});

test('主星化忌入命仍能被检出', () => {
  const chart = generateChart({ year: 1980, month: 2, day: 17, hour: 1, gender: 'male' });
  assert.ok(detectPatterns(chart).some(p => p.name === '天同化忌入命'));
});
