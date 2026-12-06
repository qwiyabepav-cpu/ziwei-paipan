import type { BirthFormState } from '@/components/BirthForm';
import type { BirthInfo } from './types';

export interface SolarBirthTime {
  year: number;
  month: number;
  day: number;
  hour: number;
}

/**
 * 将北京时间按经度差校正为地方平太阳时，并返回完整公历日期与时辰支 (0-11)。
 * 仅计算经度均时差，不含 equation of time（真太阳时均时差），因此不是精确真太阳时。
 * 使用 UTC 日期运算，避免运行环境时区影响跨日、跨月和跨年结果。
 *
 * 非《天机道》教材口径：教材「定生时诀」按发旋或小儿临盆睡相直接定时辰，
 * 没有经度校正、真太阳时或均时差的依据。本函数仅供显式开启的可选校正使用，默认不调用。
 */
export function calcSolarBirthTime(
  year: number,
  month: number,
  day: number,
  clockHour: number,
  clockMinute: number,
  longitude: number,
): SolarBirthTime {
  const clockMins = clockHour * 60 + clockMinute;
  const offset = (longitude - 120) * 4;
  const totalMins = clockMins + offset;
  const dayOffset = Math.floor(totalMins / 1440);
  const solar = ((totalMins % 1440) + 1440) % 1440;
  const date = new Date(Date.UTC(year, month - 1, day + dayOffset));

  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: solar >= 1380 || solar < 60 ? 0 : Math.floor((solar - 60) / 120) + 1,
  };
}

/** 按北京时间的钟表时刻换算时辰支 (0-11)，不改变公历日期。 */
function clockTimeToHourBranch(clockHour: number, clockMinute: number): number {
  const minutes = clockHour * 60 + clockMinute;
  if (minutes >= 23 * 60 || minutes < 60) return 0;
  return Math.floor((minutes - 60) / 120) + 1;
}

/**
 * BirthFormState → BirthInfo。
 * 默认按用户填写的钟表时间直接定时辰，符合教材口径；
 * 仅当 trueSolar === true 且选择了出生地时，才按经度校正并同步跨日。
 */
export function formToBirthInfo(form: BirthFormState): BirthInfo {
  const y = parseInt(form.year) || 0;
  const m = parseInt(form.month) || 0;
  const d = parseInt(form.day) || 0;
  const clockHour = parseInt(form.clockHour) || 0;
  const clockMinute = parseInt(form.clockMinute) || 0;
  const useTrueSolar = form.trueSolar === true && !!form.province;
  // 教材：23:00-24:00 为晚子时，日柱仍按当日，仅时干改用次日日干起五鼠遁。
  const isLateZi = !form.unknownTime && clockHour === 23;
  const corrected = form.unknownTime
    ? { year: y, month: m, day: d, hour: 0 }
    : useTrueSolar
      ? calcSolarBirthTime(y, m, d, clockHour, clockMinute, form.longitude)
      : { year: y, month: m, day: d, hour: clockTimeToHourBranch(clockHour, clockMinute) };
  return {
    year: corrected.year,
    month: corrected.month,
    day: corrected.day,
    hour: corrected.hour,
    isLateZi,
    gender: form.gender,
    name: form.name || undefined,
    province: form.province || undefined,
    city: form.city || undefined,
    longitude: form.province ? form.longitude : undefined,
  };
}

/** BirthFormState → URLSearchParams（用于分享链接） */
export function formToSearchParams(form: BirthFormState): URLSearchParams {
  const p = new URLSearchParams();
  if (form.name) p.set('n', form.name);
  p.set('y', form.year);
  p.set('m', form.month);
  p.set('d', form.day);
  if (form.unknownTime) {
    p.set('u', '1');
  }
  // 即使时辰不详也保留用户填写的钟表时间，取消“不详”时不应变成默认08:00。
  p.set('h', form.clockHour);
  p.set('mi', form.clockMinute);
  if (form.province) p.set('p', form.province);
  if (form.city) p.set('c', form.city);
  if (form.longitude && form.longitude !== 120) p.set('lo', String(form.longitude));
  if (form.trueSolar) p.set('ts', '1');
  p.set('g', form.gender === 'male' ? 'm' : 'f');
  return p;
}

/** URLSearchParams → Partial<BirthFormState>，不完整时返回 null */
export function searchParamsToForm(params: URLSearchParams): Partial<BirthFormState> | null {
  const year = params.get('y');
  const month = params.get('m');
  const day = params.get('d');
  if (!year || !month || !day) return null;
  return {
    name: params.get('n') || '',
    year,
    month,
    day,
    unknownTime: params.get('u') === '1',
    clockHour: params.get('h') || '8',
    clockMinute: params.get('mi') || '0',
    province: params.get('p') || '',
    city: params.get('c') || '',
    longitude: parseFloat(params.get('lo') || '120'),
    trueSolar: params.get('ts') === '1',
    gender: params.get('g') === 'f' ? 'female' : 'male',
  };
}
