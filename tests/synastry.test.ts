import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart } from '../lib/ziwei/algorithm';
import { analyzeSynastry, formatSynastryDiagnosis } from '../lib/ziwei/synastry';

test('analyzeSynastry：精确识别命迁180°互换、双身入夫妻对冲、双天刑、双空劫夹与2027丁未巨门化忌共振', () => {
  const male = generateChart({
    year: 2003,
    month: 6,
    day: 8,
    hour: 5,
    gender: 'male',
    name: '癸未巳时男',
  });
  const female = generateChart({
    year: 2004,
    month: 12,
    day: 18,
    hour: 5,
    gender: 'female',
    name: '甲申巳时女',
  });

  const syn = analyzeSynastry(male, female, {
    targetYear: 2026,
    relation: 'love',
    labelA: '癸未巳时男',
    labelB: '甲申巳时女',
  });

  assert.ok(
    syn.axesLinks.some(a => a.title.includes('命迁轴 180° 对称互换')),
    '应准确识别 丑—未 命迁轴互换'
  );
  assert.ok(
    syn.axesLinks.some(a => a.title.includes('身宫 180° 正冲')),
    '应准确识别 亥夫妻—巳夫妻 双身宫 180° 正冲'
  );
  assert.ok(
    syn.mutualShaAndPersona.some(s => s.includes('双天刑坐命')),
    '应准确识别双方命宫皆坐天刑'
  );
  assert.ok(
    syn.mutualShaAndPersona.some(s => s.includes('双盘夫妻轴共见空劫夹')),
    '应准确识别双方夫妻轴同见地空地劫夹制'
  );

  const y2027 = syn.sharedYears.find(y => y.year === 2027);
  assert.ok(y2027, '近四年共振扫描应包含 2027 年');
  assert.equal(y2027.level, '高危爆破', '2027 丁未年双方同步引爆巨门化忌应判为高危爆破');
  assert.match(y2027.summary, /巨门化忌/);

  const text = formatSynastryDiagnosis(syn);
  assert.match(text, /【双盘合参确定性诊断底稿/);
  assert.match(text, /2027 丁未/);
});

test('analyzeSynastry：合伙模式增加事业财帛交叉检查', () => {
  const a = generateChart({ year: 1992, month: 3, day: 10, hour: 2, gender: 'male', name: '合伙人A' });
  const b = generateChart({ year: 1995, month: 8, day: 20, hour: 6, gender: 'female', name: '合伙人B' });
  const syn = analyzeSynastry(a, b, { targetYear: 2026, relation: 'business' });
  assert.ok(syn.axesLinks.some(l => l.title.includes('事业财帛交叉')));
  assert.ok(syn.actionRules.some(r => r.includes('股权')));
});
