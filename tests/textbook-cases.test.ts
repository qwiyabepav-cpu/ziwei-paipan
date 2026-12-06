import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateChart } from '../lib/ziwei/algorithm';
import { BRANCHES } from '../lib/ziwei/constants';

interface Expected {
  ming: string;
  shen: string;
  ju: string;
  ziwei: string;
  主星: Record<string, string>;
  四化: Record<'禄' | '权' | '科' | '忌', string>;
  宫名: Record<string, string>;
}

interface TextbookCase {
  id: string;
  year?: number;
  month?: number;
  day?: number;
  hour?: string;
  gender?: 'male' | 'female';
  genderRaw?: string;
  source?: string;
  skip?: boolean;
  skipReason?: string;
  期望?: Expected;
}

const HOUR_BRANCH: Record<string, number> = Object.fromEntries(
  [...'子丑寅卯辰巳午未申酉戌亥'].map((char, index) => [char, index]),
);

// 教材沿用「事业宫」，算法输出「官禄宫」，仅名称口径不同。
function normalizePalaceName(name: string): string {
  return name === '事业宫' ? '官禄宫' : name;
}

const fixturePath = path.join(__dirname, 'fixtures', 'textbook-cases.json');
const cases: TextbookCase[] = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('教材 39 案例盘 fixture 完整性', () => {
  assert.equal(cases.length, 39);
  assert.equal(cases.filter(c => c.skip).length, 2);
  assert.equal(cases.filter(c => !c.skip).length, 37);
});

for (const testCase of cases) {
  if (testCase.skip) {
    // 教材图像不清，生日/时辰无法确定；保持跳过，不臆造数据。
    test.skip(`${testCase.id}（跳过：${testCase.skipReason}）`, () => {});
    continue;
  }

  const expected = testCase.期望!;

  // p43-b 庚年案例图自身笔误：图上作太阴忌/天同科，与本书第19页
  // 《安干系诸星表》庚年「太阴科/天同忌」矛盾。以四化表为准。
  const siHuaNote = testCase.id === 'p43-b'
    ? '（教材案例图自身笔误，以四化表为准）'
    : '';

  test(`${testCase.id}：${testCase.year}-${testCase.month}-${testCase.day} ${testCase.hour}时 ${testCase.genderRaw}`, () => {
    const chart = generateChart({
      year: testCase.year!,
      month: testCase.month!,
      day: testCase.day!,
      hour: HOUR_BRANCH[testCase.hour!],
      gender: testCase.gender!,
    });

    assert.equal(BRANCHES[chart.mingGongBranch], expected.ming, '命宫');
    assert.equal(BRANCHES[chart.shenGongBranch], expected.shen, '身宫');
    assert.equal(chart.wuxingJuName, expected.ju, '五行局');

    const starsByBranch: Record<string, string> = {};
    const siHuaByType: Record<string, string> = {};
    const palaceNames: Record<string, string> = {};

    for (const palace of chart.palaces) {
      const branch = BRANCHES[palace.branch]!;
      palaceNames[branch] = palace.name;
      for (const star of palace.stars) {
        if (star.type === 'major') starsByBranch[star.name] = branch;
        if (star.siHua) siHuaByType[star.siHua] = star.name;
      }
    }

    assert.equal(starsByBranch['紫微'], expected.ziwei, '紫微星位置');

    const expectedStars = Object.keys(expected.主星).sort();
    const actualStars = Object.keys(starsByBranch).sort();
    assert.deepEqual(actualStars, expectedStars, '十四主星集合');
    for (const star of expectedStars) {
      assert.equal(starsByBranch[star], expected.主星[star], `主星 ${star}`);
    }

    for (const hua of ['禄', '权', '科', '忌'] as const) {
      assert.equal(siHuaByType[hua], expected.四化[hua], `四化 ${hua}${siHuaNote}`);
    }

    for (const [branch, name] of Object.entries(expected.宫名)) {
      assert.equal(palaceNames[branch], normalizePalaceName(name), `宫名 ${branch}`);
    }
  });
}
