import test from 'node:test';
import assert from 'node:assert/strict';
import { inferBirthHours } from '../lib/ziwei/birth-hour-finder';

test('inferBirthHours：2004-12-18 女命真实特征反推时辰，精准锁定巳时(hour=5)第一名', () => {
  const res = inferBirthHours({
    year: 2004,
    month: 12,
    day: 18,
    gender: 'female',
    appearanceTraits: ['facial_scar_childhood', 'high_myopia_headache', 'sleepy_soft_build'],
    personalityTraits: ['social_anxiety_but_polite', 'logic_never_admit_wrong'],
    familyTraits: ['father_kind_mechanical', 'sibling_few_or_adopted', 'grandparent_gamble_longevity'],
    careerTraits: ['audit_finance_law', 'language_media'],
    loveStartYear: 2024,
    loveStartMonth: 4,
    conflictYear: 2025,
  });

  assert.equal(res.candidates.length, 12);
  assert.equal(res.top3.length, 3);
  assert.equal(res.top3[0].hour, 5, '依据真实特征与时间锚点，巳时应稳居第一候选');
  assert.equal(res.top3[0].branchName, '巳');
  assert.equal(res.top3[0].representativeClockHour, 10);
  assert.ok(res.top3[0].matchedEvidence.length >= 5);
  assert.ok(res.distinguishingQuestions.length >= 2);
});

test('inferBirthHours：头顶发旋分组加权在纯发旋输入时按分组提升对应四时辰', () => {
  const res = inferBirthHours({
    year: 2003,
    month: 6,
    day: 8,
    gender: 'male',
    hairWhorl: 'right',
  });
  const topHours = new Set(res.candidates.slice(0, 4).map(c => c.hour));
  assert.deepEqual(topHours, new Set([2, 5, 8, 11]), '单旋偏右应将寅申巳亥排在前四位');
});
