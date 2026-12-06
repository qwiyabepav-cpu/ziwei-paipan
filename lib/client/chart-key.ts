import type { BirthFormState } from '@/components/BirthForm';
import { formToBirthInfo } from '@/lib/ziwei/share';

/** 以实际排盘输入比较历史记录；旧记录缺少字段时使用默认值规范化。 */
export function historyDedupKey(form: BirthFormState): string {
  const normalized: BirthFormState = {
    ...form,
    name: form.name || '',
    year: form.year || '',
    month: form.month || '',
    day: form.day || '',
    clockHour: form.clockHour || '8',
    clockMinute: form.clockMinute || '0',
    unknownTime: form.unknownTime ?? false,
    province: form.province || '',
    city: form.city || '',
    longitude: Number.isFinite(form.longitude) ? form.longitude : 120,
    trueSolar: form.trueSolar === true,
    gender: form.gender === 'female' ? 'female' : 'male',
  };
  const { name: _name, ...birthInput } = formToBirthInfo(normalized);
  return JSON.stringify({
    ...birthInput,
    unknownTime: normalized.unknownTime,
    trueSolar: normalized.trueSolar,
  });
}

/** 根据排盘表单生成可读命盘档案标题。 */
export function buildChartLabel(form: BirthFormState): string {
  return [
    form.name,
    `${form.year}年${form.month}月${form.day}日`,
    form.city || form.province || '',
    form.gender === 'male' ? '男' : '女',
  ]
    .filter(Boolean)
    .join(' · ');
}
