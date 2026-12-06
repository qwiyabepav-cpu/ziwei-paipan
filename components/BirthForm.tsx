'use client';
import { useState, useMemo } from 'react';
import type { BirthInfo } from '@/lib/ziwei/types';
import { SHICHEN } from '@/lib/ziwei/constants';
import { PROVINCES } from '@/lib/ziwei/cities';
import { formToBirthInfo } from '@/lib/ziwei/share';
import BirthHourFinderModal from '@/components/BirthHourFinderModal';
import TaijiIcon from '@/components/ui/TaijiIcon';

export interface BirthFormState {
  name: string;
  year: string;
  month: string;
  day: string;
  clockHour: string;
  clockMinute: string;
  unknownTime: boolean;
  province: string;
  city: string;
  longitude: number;
  trueSolar?: boolean;
  gender: 'male' | 'female';
}

interface BirthFormProps {
  onSubmit: (info: BirthInfo) => void;
  loading?: boolean;
  initialData?: Partial<BirthFormState>;
  onFormSave?: (data: BirthFormState) => void;
}

const SHICHEN_NAMES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

/** 检查公历年月日组合是否有效 */
function isValidDate(y: number, m: number, d: number): boolean {
  if (!y || !m || !d) return false;
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export default function BirthForm({ onSubmit, loading, initialData, onFormSave }: BirthFormProps) {
  const [form, setForm] = useState<BirthFormState>({
    name: initialData?.name ?? '',
    year: initialData?.year ?? '',
    month: initialData?.month ?? '',
    day: initialData?.day ?? '',
    clockHour: initialData?.clockHour ?? '8',
    clockMinute: initialData?.clockMinute ?? '0',
    unknownTime: initialData?.unknownTime ?? false,
    province: initialData?.province ?? '',
    city: initialData?.city ?? '',
    longitude: initialData?.longitude ?? 120,
    trueSolar: initialData?.trueSolar ?? false,
    gender: initialData?.gender ?? 'male',
  });

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);

  const cityList = useMemo(() => {
    const prov = PROVINCES.find(p => p.name === form.province);
    return prov ? prov.cities : [];
  }, [form.province]);

  const birthInfo = useMemo(() => formToBirthInfo(form), [form]);
  const branch = birthInfo.hour;
  const isLateZi = birthInfo.isLateZi === true;

  const offsetMin = Math.round((form.longitude - 120) * 4);
  const shichenInfo = SHICHEN[branch];

  const y = parseInt(form.year) || 0;
  const m = parseInt(form.month) || 0;
  const d = parseInt(form.day) || 0;

  const errors = {
    year: !form.year ? '请选择出生年份' : y < 1900 || y > 2026 ? '年份范围：1900–2026' : '',
    month: !form.month ? '请选择月份' : '',
    day: !form.day ? '请选择日期' : form.year && form.month && !isValidDate(y, m, d) ? `${m}月没有${d}日` : '',
  };
  const hasError = Object.values(errors).some(Boolean);

  const steps = [
    !!form.year && !!form.month && !!form.day && !errors.year && !errors.month && !errors.day,
    !!form.province && !!form.city,
    form.unknownTime || (!!form.clockHour && !!form.clockMinute),
    true,
  ];

  const showSummary = steps[0] && steps[2] && !hasError;
  const summaryText = showSummary
    ? [
        `${birthInfo.year}年${birthInfo.month}月${birthInfo.day}日`,
        form.city || form.province || '',
        form.unknownTime ? '时辰不详' : `${SHICHEN_NAMES[branch]}时${isLateZi ? '（晚子）' : ''}`,
        form.gender === 'male' ? '男' : '女',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const handleProvince = (prov: string) => {
    const provData = PROVINCES.find(p => p.name === prov);
    const firstCity = provData?.cities[0];
    setForm({ ...form, province: prov, city: firstCity?.name || '', longitude: firstCity?.longitude ?? 120 });
  };

  const handleCity = (cityName: string) => {
    const prov = PROVINCES.find(p => p.name === form.province);
    const cityData = prov?.cities.find(c => c.name === cityName);
    setForm({ ...form, city: cityName, longitude: cityData?.longitude ?? 120 });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setTouched({ year: true, month: true, day: true });
    if (hasError) return;
    onFormSave?.({ ...form });
    onSubmit(birthInfo);
  };

  const showErr = (field: string) => touched[field] || submitAttempted;

  const fieldLabelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '11px',
    fontWeight: 500,
    color: 'var(--tx-2)',
    marginBottom: '6px',
    letterSpacing: '0.04em',
  };

  const selectStyle: React.CSSProperties = {
    width: '100%',
    background: 'var(--surface)',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--bdr-med)',
    borderRadius: 'var(--r-sm)',
    padding: '8px 10px',
    fontSize: '13px',
    color: 'var(--tx-0)',
    outline: 'none',
    transition: 'border-color 0.15s',
  };

  return (
    <form
      onSubmit={handleSubmit}
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--bdr-med)',
        borderRadius: 'var(--r-md)',
        padding: '24px',
        boxShadow: 'var(--sh-sm)',
      }}
    >
      {/* 标题栏 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: '14px',
          marginBottom: '16px',
          borderBottom: '1px solid var(--bdr)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <TaijiIcon size={18} ring style={{ color: 'var(--ac)' }} />
          <h3
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: '15px',
              fontWeight: 600,
              color: 'var(--tx-0)',
              letterSpacing: '0.08em',
            }}
          >
            新建命盘档案
          </h3>
        </div>
        <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>公历输入 · 天机道口径</span>
      </div>

      {/* 完成度进度线 */}
      <div style={{ display: 'flex', gap: '4px', marginBottom: '18px' }}>
        {steps.map((done, i) => (
          <div
            key={i}
            style={{
              flex: 1,
              height: '2px',
              borderRadius: '2px',
              background: done ? 'var(--ac)' : 'var(--bdr)',
              transition: 'background 0.25s',
            }}
          />
        ))}
      </div>

      {/* 姓名与性别 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 136px', gap: '10px', marginBottom: '14px' }}>
        <div>
          <label style={fieldLabelStyle}>命主称呼（可选）</label>
          <input
            type="text"
            placeholder="如：本人、某某"
            value={form.name}
            onChange={e => setForm({ ...form, name: e.target.value })}
            className="input-base"
            style={{ padding: '8px 10px' }}
          />
        </div>
        <div>
          <label style={fieldLabelStyle}>性别</label>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '4px',
              background: 'var(--bg-1)',
              border: '1px solid var(--bdr)',
              borderRadius: 'var(--r-sm)',
              padding: '3px',
            }}
          >
            {(['male', 'female'] as const).map(g => {
              const active = form.gender === g;
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => setForm({ ...form, gender: g })}
                  style={{
                    padding: '5px 0',
                    borderRadius: '4px',
                    fontSize: '12px',
                    fontWeight: active ? 600 : 400,
                    border: 'none',
                    cursor: 'pointer',
                    background: active ? 'var(--surface)' : 'transparent',
                    color: active ? (g === 'male' ? 'var(--quan)' : 'var(--seal)') : 'var(--tx-3)',
                    boxShadow: active ? 'var(--sh-xs)' : 'none',
                    transition: 'all 0.15s',
                  }}
                >
                  {g === 'male' ? '男' : '女'}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 出生日期 */}
      <div style={{ marginBottom: '14px' }}>
        <label style={fieldLabelStyle}>出生日期（公历）</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr 1fr', gap: '8px' }}>
          <div>
            <select
              value={form.year}
              onChange={e => {
                setForm({ ...form, year: e.target.value });
                setTouched(t => ({ ...t, year: true }));
              }}
              style={{ ...selectStyle, borderColor: showErr('year') && errors.year ? 'var(--ji)' : 'var(--bdr-med)' }}
              required
            >
              <option value="">年份</option>
              {Array.from({ length: 127 }, (_, i) => 2026 - i).map(yr => (
                <option key={yr} value={String(yr)}>
                  {yr} 年
                </option>
              ))}
            </select>
            {showErr('year') && errors.year && (
              <p style={{ color: 'var(--ji)', fontSize: '11px', marginTop: '4px' }}>{errors.year}</p>
            )}
          </div>
          <div>
            <select
              value={form.month}
              onChange={e => {
                setForm({ ...form, month: e.target.value });
                setTouched(t => ({ ...t, month: true }));
              }}
              style={{ ...selectStyle, borderColor: showErr('month') && errors.month ? 'var(--ji)' : 'var(--bdr-med)' }}
              required
            >
              <option value="">月份</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map(mo => (
                <option key={mo} value={String(mo)}>
                  {mo} 月
                </option>
              ))}
            </select>
            {showErr('month') && errors.month && (
              <p style={{ color: 'var(--ji)', fontSize: '11px', marginTop: '4px' }}>{errors.month}</p>
            )}
          </div>
          <div>
            <select
              value={form.day}
              onChange={e => {
                setForm({ ...form, day: e.target.value });
                setTouched(t => ({ ...t, day: true }));
              }}
              style={{ ...selectStyle, borderColor: showErr('day') && errors.day ? 'var(--ji)' : 'var(--bdr-med)' }}
              required
            >
              <option value="">日期</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map(dy => (
                <option key={dy} value={String(dy)}>
                  {dy} 日
                </option>
              ))}
            </select>
            {showErr('day') && errors.day && (
              <p style={{ color: 'var(--ji)', fontSize: '11px', marginTop: '4px' }}>{errors.day}</p>
            )}
          </div>
        </div>
      </div>

      {/* 出生时间 */}
      <div style={{ marginBottom: '14px' }}>
        <label style={fieldLabelStyle}>出生时间（北京时间）</label>
        <div
          style={{
            borderRadius: 'var(--r-sm)',
            padding: '10px',
            background: 'var(--bg-0)',
            border: '1px solid var(--bdr)',
            opacity: form.unknownTime ? 0.5 : 1,
            pointerEvents: form.unknownTime ? 'none' : 'auto',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
            <select
              value={form.clockHour}
              onChange={e => setForm({ ...form, clockHour: e.target.value })}
              style={selectStyle}
            >
              {Array.from({ length: 24 }, (_, i) => i).map(h => (
                <option key={h} value={String(h)}>
                  {h.toString().padStart(2, '0')} 时
                </option>
              ))}
            </select>
            <select
              value={form.clockMinute}
              onChange={e => setForm({ ...form, clockMinute: e.target.value })}
              style={selectStyle}
            >
              {Array.from({ length: 60 }, (_, i) => i).map(min => (
                <option key={min} value={String(min)}>
                  {min.toString().padStart(2, '0')} 分
                </option>
              ))}
            </select>
          </div>
          {!form.unknownTime && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '12px' }}>
              <span style={{ color: 'var(--tx-3)', fontSize: '11px' }}>
                {form.trueSolar === true && form.province ? '经度校正 →' : '定盘时辰 →'}
              </span>
              <span style={{ fontFamily: 'var(--font-serif)', fontWeight: 700, color: 'var(--ac-dim)', fontSize: '14px' }}>
                {birthInfo.year !== y || birthInfo.month !== m || birthInfo.day !== d
                  ? `${birthInfo.month}月${birthInfo.day}日 `
                  : ''}
                {SHICHEN_NAMES[branch]}时
              </span>
              {shichenInfo && <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>（{shichenInfo.range}）</span>}
            </div>
          )}
          {isLateZi && (
            <p style={{ fontSize: '11px', color: 'var(--ac-dim)', textAlign: 'center', marginTop: '4px' }}>
              晚子时（日柱按当日、时干按次日）
            </p>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '7px', flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={form.unknownTime}
              onChange={e => setForm({ ...form, unknownTime: e.target.checked })}
              style={{ width: '13px', height: '13px', cursor: 'pointer', accentColor: 'var(--ac)' }}
            />
            <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>不知道出生时间，以子时（23:00–01:00）起盘</span>
          </label>
          <button
            type="button"
            onClick={() => setFinderOpen(true)}
            style={{
              fontSize: '11px',
              color: 'var(--ac-dim)',
              background: 'var(--ac-bg)',
              border: '1px solid var(--ac-bdr)',
              borderRadius: 'var(--r-xs)',
              padding: '2px 8px',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            12盘反推定盘
          </button>
        </div>
      </div>

      {/* 出生地点 */}
      <div style={{ marginBottom: '16px' }}>
        <label style={fieldLabelStyle}>出生地点（仅作档案记录）</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <select
            value={form.province}
            onChange={e => handleProvince(e.target.value)}
            style={selectStyle}
          >
            <option value="">省份 / 直辖市</option>
            {PROVINCES.map(p => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={form.city}
            onChange={e => handleCity(e.target.value)}
            disabled={!form.province}
            style={{ ...selectStyle, opacity: form.province ? 1 : 0.5 }}
          >
            <option value="">{form.province ? '城市' : '先选省份'}</option>
            {cityList.map(c => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {form.province && (
          <p style={{ fontSize: '11px', color: 'var(--tx-3)', marginTop: '5px' }}>
            {form.city || '（请选择城市）'} · 经度 {form.longitude.toFixed(1)}°E · 时差 {offsetMin > 0 ? '+' : ''}
            {offsetMin} 分钟
          </p>
        )}
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            marginTop: '7px',
            cursor: form.province ? 'pointer' : 'not-allowed',
          }}
        >
          <input
            type="checkbox"
            checked={form.trueSolar === true}
            disabled={!form.province}
            onChange={e => setForm({ ...form, trueSolar: e.target.checked })}
            style={{ width: '13px', height: '13px', cursor: form.province ? 'pointer' : 'not-allowed', accentColor: 'var(--ac)' }}
          />
          <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>按出生地经度校正真太阳时（非教材口径，默认关）</span>
        </label>
      </div>

      {/* 核对条 */}
      {showSummary && (
        <div
          style={{
            background: 'var(--ac-bg)',
            border: '1px solid var(--ac-bdr)',
            borderRadius: 'var(--r-sm)',
            padding: '8px 12px',
            marginBottom: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '12px',
            color: 'var(--ac-dim)',
          }}
        >
          <span>✓</span>
          <span>{summaryText}</span>
        </div>
      )}

      {/* 提交按钮 */}
      <button
        type="submit"
        disabled={loading}
        className="btn-primary"
        style={{
          width: '100%',
          padding: '11px 16px',
          fontSize: '13px',
          opacity: loading ? 0.65 : 1,
          cursor: loading ? 'not-allowed' : 'pointer',
        }}
      >
        {loading ? (
          <>
            <TaijiIcon size={15} spin />
            <span>起盘推演中…</span>
          </>
        ) : (
          <span>排盘</span>
        )}
      </button>

      <BirthHourFinderModal
        open={finderOpen}
        year={y}
        month={m}
        day={d}
        gender={form.gender}
        onSelectHour={(_hour, clockHour) => {
          setForm(prev => ({
            ...prev,
            unknownTime: false,
            trueSolar: false,
            clockHour: String(clockHour),
            clockMinute: '0',
          }));
        }}
        onClose={() => setFinderOpen(false)}
      />
    </form>
  );
}
