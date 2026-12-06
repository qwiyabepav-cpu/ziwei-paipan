import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getChangShengByBranch } from '../lib/ziwei/algorithm';
import { BRANCHES, CHANG_SHENG_NAMES } from '../lib/ziwei/constants';
import type { BirthInfo } from '../lib/ziwei/types';

// ─────────────────────────────────────────────────────────────
// 期望值逐格抄自《天纪·天机道》书页16《安五行长生十二星表》
// （PDF 物理页 20，300dpi 渲染后逐格核对）。
//
// 表头两行：上行「阳男／阴男」，下行「阴女／阳女」；
// 即一列 = 阳男+阴女（顺行组），另一列 = 阴男+阳女（逆行组）。
// 「长生」是每局跨两列的合并格 → 同一局阴阳两组同宫起长生。
// 每列按十二神自上而下顺序，给出十二神依次落在的地支。
// ─────────────────────────────────────────────────────────────
interface TextbookColumn {
  ju: number;
  juName: string;
  group: '阳男阴女' | '阴男阳女';
  branches: string;
}

const TEXTBOOK_COLUMNS: TextbookColumn[] = [
  // 水二局
  { ju: 2, juName: '水二局', group: '阳男阴女', branches: '申酉戌亥子丑寅卯辰巳午未' },
  { ju: 2, juName: '水二局', group: '阴男阳女', branches: '申未午巳辰卯寅丑子亥戌酉' },
  // 木三局
  { ju: 3, juName: '木三局', group: '阳男阴女', branches: '亥子丑寅卯辰巳午未申酉戌' },
  { ju: 3, juName: '木三局', group: '阴男阳女', branches: '亥戌酉申未午巳辰卯寅丑子' },
  // 金四局
  { ju: 4, juName: '金四局', group: '阳男阴女', branches: '巳午未申酉戌亥子丑寅卯辰' },
  { ju: 4, juName: '金四局', group: '阴男阳女', branches: '巳辰卯寅丑子亥戌酉申未午' },
  // 土五局
  { ju: 5, juName: '土五局', group: '阳男阴女', branches: '申酉戌亥子丑寅卯辰巳午未' },
  { ju: 5, juName: '土五局', group: '阴男阳女', branches: '申未午巳辰卯寅丑子亥戌酉' },
  // 火六局
  { ju: 6, juName: '火六局', group: '阳男阴女', branches: '寅卯辰巳午未申酉戌亥子丑' },
  { ju: 6, juName: '火六局', group: '阴男阳女', branches: '寅丑子亥戌酉申未午巳辰卯' },
];

// 由教材整列反推「地支 → 长生十二神」，即命盘十二宫应显示的内容。
function expectedByBranch(column: TextbookColumn): Record<string, string> {
  const result: Record<string, string> = {};
  Array.from(column.branches).forEach((branch, i) => {
    result[branch] = CHANG_SHENG_NAMES[i];
  });
  return result;
}

function actualByBranch(yearStem: number, gender: 'male' | 'female', ju: number): Record<string, string> {
  const byBranch = getChangShengByBranch(yearStem, gender, ju);
  return Object.fromEntries(
    Object.entries(byBranch).map(([branch, name]) => [BRANCHES[Number(branch)], name])
  );
}

const columnOf = (ju: number, group: TextbookColumn['group']) =>
  TEXTBOOK_COLUMNS.find(c => c.ju === ju && c.group === group)!;

// 阳干 甲(0)丙(2)戊(4)庚(6)壬(8)；阴干 乙(1)丁(3)己(5)辛(7)癸(9)
const YANG_STEMS = [0, 2, 4, 6, 8];
const YIN_STEMS = [1, 3, 5, 7, 9];

// 顺行组（阳男阴女）的两个身份：阳年男、阴年女；逆行组：阴年男、阳年女。
const IDENTITIES = {
  '阳男阴女': [
    { stems: YANG_STEMS, gender: 'male' as const, label: '阳男' },
    { stems: YIN_STEMS, gender: 'female' as const, label: '阴女' },
  ],
  '阴男阳女': [
    { stems: YIN_STEMS, gender: 'male' as const, label: '阴男' },
    { stems: YANG_STEMS, gender: 'female' as const, label: '阳女' },
  ],
};

// ── 1. 十列逐宫校验：五个五行局 × 阴阳两组 ──
for (const column of TEXTBOOK_COLUMNS) {
  const expected = expectedByBranch(column);
  const other = column.group === '阳男阴女' ? '阴男阳女' : '阳男阴女';
  const otherExpected = expectedByBranch(columnOf(column.ju, other));

  test(`教材书页16 ${column.juName} ${column.group}：十二神逐宫与教材一致`, () => {
    for (const { stems, gender, label } of IDENTITIES[column.group]) {
      for (const stem of stems) {
        assert.deepEqual(
          actualByBranch(stem, gender, column.ju),
          expected,
          `${column.juName} ${label}（年干${stem}）`
        );
      }
    }
  });

  test(`教材书页16 ${column.juName} ${column.group}：阴阳男女分组不得颠倒`, () => {
    // 阴年男/阳年女必须落到「另一列」，否则说明顺逆判断写反。
    for (const { stems, gender, label } of IDENTITIES[other]) {
      for (const stem of stems) {
        assert.deepEqual(
          actualByBranch(stem, gender, column.ju),
          otherExpected,
          `${column.juName} ${label}（年干${stem}）应落「${other}」列`
        );
      }
    }
  });
}

// ── 2. 长生起点：教材每局的合并格 ──
test('长生起点：五局长生位置与教材合并格一致', () => {
  const starts: Array<[number, string, string]> = [
    [2, '水二局', '申'],
    [3, '木三局', '亥'],
    [4, '金四局', '巳'],
    [5, '土五局', '申'],
    [6, '火六局', '寅'],
  ];

  for (const [ju, juName, branch] of starts) {
    // 先确认抄录的教材列本身把「长生」放在该支
    assert.equal(expectedByBranch(columnOf(ju, '阳男阴女'))[branch], '长生', `${juName} 教材长生格在${branch}`);
    assert.equal(expectedByBranch(columnOf(ju, '阴男阳女'))[branch], '长生', `${juName} 教材长生格在${branch}`);

    // 再确认该局任何阴阳男女，长生都落同一支（表中为合并格）
    for (const stem of [...YANG_STEMS, ...YIN_STEMS]) {
      for (const gender of ['male', 'female'] as const) {
        const actual = actualByBranch(stem, gender, ju);
        const found = Object.keys(actual).filter(b => actual[b] === '长生');
        assert.deepEqual(found, [branch], `${juName} 年干${stem} ${gender} 长生应在${branch}`);
      }
    }
  }
});

// ── 3. 端到端：真实生日排盘 ──
// 每个生日由 generateChart 实测选出，覆盖 5 局 × 阴阳两组 共 10 种组合。
const END_TO_END: Array<{
  year: number; month: number; day: number; hour: number;
  gender: 'male' | 'female'; ju: number; note: string;
}> = [
  { year: 1980, month: 1, day: 1, hour: 0, gender: 'male', ju: 2, note: '水二局 阴男' },
  { year: 1980, month: 1, day: 1, hour: 1, gender: 'male', ju: 6, note: '火六局 阴男' },
  { year: 1980, month: 1, day: 1, hour: 3, gender: 'male', ju: 4, note: '金四局 阴男' },
  { year: 1980, month: 1, day: 1, hour: 5, gender: 'male', ju: 5, note: '土五局 阴男' },
  { year: 1980, month: 1, day: 1, hour: 7, gender: 'male', ju: 3, note: '木三局 阴男' },
  { year: 1980, month: 2, day: 16, hour: 0, gender: 'male', ju: 5, note: '土五局 阳男' },
  { year: 1980, month: 2, day: 16, hour: 1, gender: 'male', ju: 6, note: '火六局 阳男' },
  { year: 1980, month: 2, day: 16, hour: 5, gender: 'male', ju: 2, note: '水二局 阳男' },
  { year: 1980, month: 2, day: 16, hour: 7, gender: 'male', ju: 3, note: '木三局 阳男' },
  { year: 1980, month: 2, day: 16, hour: 9, gender: 'male', ju: 4, note: '金四局 阳男' },
];

test('端到端：真实生日排盘，十二宫皆写入长生十二神且与教材列一致', () => {
  const seen = new Set<string>();

  for (const sample of END_TO_END) {
    const chart = generateChart({
      year: sample.year,
      month: sample.month,
      day: sample.day,
      hour: sample.hour,
      gender: sample.gender,
    } satisfies BirthInfo);

    assert.equal(chart.wuxingJu, sample.ju, `${sample.note} 五行局`);

    const isYangYear = chart.lunarInfo.yearStem % 2 === 0;
    const group: TextbookColumn['group'] =
      (isYangYear && sample.gender === 'male') || (!isYangYear && sample.gender === 'female')
        ? '阳男阴女'
        : '阴男阳女';
    const expected = expectedByBranch(columnOf(chart.wuxingJu, group));
    seen.add(`${chart.wuxingJu}-${group}`);

    for (const palace of chart.palaces) {
      const branch = BRANCHES[palace.branch];
      assert.equal(
        palace.changSheng,
        expected[branch],
        `${sample.note} ${branch}宫 应显示「${expected[branch]}」`
      );
    }

    // 十二宫十二神不重不漏
    const names = chart.palaces.map(p => p.changSheng).sort();
    assert.deepEqual(names, [...CHANG_SHENG_NAMES].sort(), `${sample.note} 十二神齐备`);
  }

  assert.equal(seen.size, 10, '应覆盖 5 局 × 阴阳两组，共 10 种组合');
});

// ── 4. 边界 ──
test('非法五行局抛错', () => {
  assert.throws(() => getChangShengByBranch(0, 'male', 7), /五行局/);
  assert.throws(() => getChangShengByBranch(0, 'male', 1), /五行局/);
});
