import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../app/api/generate/route';
import { formToSearchParams, searchParamsToForm, formToBirthInfo } from '../lib/ziwei/share';
import { historyDedupKey } from '../lib/ziwei/history';
import type { BirthFormState } from '../components/BirthForm';

const valid = { year: 1990, month: 5, day: 20, hour: 6, gender: 'male' };

async function post(body: unknown) {
  const req = new NextRequest('http://localhost/api/generate', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  const res = await POST(req);
  return { status: res.status, body: await res.json() };
}

test('generate：合法输入返回完整盘', async () => {
  const { status, body } = await post(valid);
  assert.equal(status, 200);
  assert.equal(body.palaces.length, 12);
  assert.equal(body.birthInfo.gender, 'male');
});

for (const [label, body] of [
  ['非法日期', { ...valid, month: 2, day: 30 }],
  ['非闰年2月29日', { ...valid, year: 2025, month: 2, day: 29 }],
  ['非法时辰', { ...valid, hour: 12 }],
  ['小数时辰', { ...valid, hour: 6.5 }],
  ['非法性别', { ...valid, gender: 'other' }],
  ['字符串日期', { ...valid, year: '1990' }],
  ['非对象', []],
] as const) {
  test(`generate：${label}返回400`, async () => {
    assert.equal((await post(body)).status, 400);
  });
}

test('generate：坏JSON返回400', async () => {
  assert.equal((await post('{')).status, 400);
});

const form: BirthFormState = {
  name: '测试 & 返 回', year: '1990', month: '5', day: '20',
  clockHour: '23', clockMinute: '30', unknownTime: false,
  province: '四川省', city: '成都市', longitude: 104.07,
  trueSolar: true, gender: 'female',
};

test('share：完整表单URL往返，再生成排盘入参一致', () => {
  const restored = searchParamsToForm(formToSearchParams(form));
  assert.deepEqual(restored, form);
  assert.deepEqual(formToBirthInfo(restored as BirthFormState), formToBirthInfo(form));
});

test('share：时辰不详、非120经度、特殊字符均可往返', () => {
  const unknown = { ...form, unknownTime: true, trueSolar: false };
  const restored = searchParamsToForm(formToSearchParams(unknown));
  assert.deepEqual(restored, unknown);
});

test('history：同排盘输入改名去重，城市文字变化不去重', () => {
  assert.equal(historyDedupKey(form), historyDedupKey({ ...form, name: '另一个姓名' }));
  assert.notEqual(historyDedupKey(form), historyDedupKey({ ...form, city: '' }));
});

test('history：性别、时辰、校正与农历日输入参与去重', () => {
  assert.notEqual(historyDedupKey(form), historyDedupKey({ ...form, gender: 'male' }));
  assert.notEqual(historyDedupKey(form), historyDedupKey({ ...form, clockHour: '0' }));
  assert.notEqual(historyDedupKey(form), historyDedupKey({ ...form, trueSolar: false }));
  assert.notEqual(historyDedupKey(form), historyDedupKey({ ...form, day: '21' }));
});
