'use client';
import { useMemo, useState } from 'react';
import {
  inferBirthHours,
  type AppearanceTrait,
  type CareerTrait,
  type FamilyTrait,
  type PersonalityTrait,
} from '@/lib/ziwei/birth-hour-finder';
import type { HairWhorlType } from '@/lib/ziwei/sancai';
import type { BirthInfo } from '@/lib/ziwei/types';

interface BirthHourFinderModalProps {
  open: boolean;
  year: number;
  month: number;
  day: number;
  gender: BirthInfo['gender'];
  onSelectHour: (hour: number, clockHour: number) => void;
  onClose: () => void;
}

const HAIR_WHORL_OPTS: Array<{ value: HairWhorlType | ''; label: string }> = [
  { value: '', label: '不确定/跳过' },
  { value: 'right', label: '单旋偏右（寅申巳亥）' },
  { value: 'center_left', label: '居中/偏左（子午卯酉）' },
  { value: 'double', label: '双旋及以上（辰戌丑未）' },
];

const APPEARANCE_OPTS: Array<{ key: AppearanceTrait; label: string }> = [
  { key: 'facial_scar_childhood', label: '幼年头面曾跌碰/磕牙虚惊' },
  { key: 'high_myopia_headache', label: '高度近视或反复头痛/用眼重' },
  { key: 'sleepy_soft_build', label: '体虚嗜睡 / 脂包骨或下肢偏丰腴' },
  { key: 'lean_sharp', label: '骨架清瘦硬朗 / 轮廓凌厉' },
];

const PERSONALITY_OPTS: Array<{ key: PersonalityTrait; label: string }> = [
  { key: 'social_anxiety_but_polite', label: '骨子社恐怕尴尬，但正式交流落落大方' },
  { key: 'logic_never_admit_wrong', label: '极度抠逻辑细节，吵架死不认错' },
  { key: 'strong_control', label: '主见与掌控欲强，爱自己拿主意' },
  { key: 'impulsive_direct', label: '急躁直接，气头上当场顶死不留余地' },
  { key: 'overthink_grudge', label: '表面不动声色，夜里反复反刍记旧账' },
];

const FAMILY_OPTS: Array<{ key: FamilyTrait; label: string }> = [
  { key: 'father_kind_mechanical', label: '父亲老实厚道/顾家（或偏实业机械手艺）' },
  { key: 'father_distant_or_hard', label: '早年与父母疏离/长辈脾气冲少助力' },
  { key: 'sibling_few_or_adopted', label: '独生或手足少助 / 有兄弟姐妹离家过继' },
  { key: 'grandparent_gamble_longevity', label: '祖父辈耗财嗜好 / 祖母辈长寿高龄' },
];

const CAREER_OPTS: Array<{ key: CareerTrait; label: string }> = [
  { key: 'audit_finance_law', label: '审计 / 财会 / 金融 / 法律监察类' },
  { key: 'language_media', label: '外语 / 文教 / 传播表达类' },
  { key: 'tech_engineering', label: '硬技术 / 工程研发 / 实操工艺类' },
];

export default function BirthHourFinderModal({
  open,
  year,
  month,
  day,
  gender,
  onSelectHour,
  onClose,
}: BirthHourFinderModalProps) {
  const [hairWhorl, setHairWhorl] = useState<HairWhorlType | ''>('');
  const [appearance, setAppearance] = useState<AppearanceTrait[]>([]);
  const [personality, setPersonality] = useState<PersonalityTrait[]>([]);
  const [family, setFamily] = useState<FamilyTrait[]>([]);
  const [career, setCareer] = useState<CareerTrait[]>([]);
  const [loveYear, setLoveYear] = useState('');
  const [loveMonth, setLoveMonth] = useState('');
  const [conflictYear, setConflictYear] = useState('');

  const dateReady = year >= 1900 && year <= 2050 && month >= 1 && month <= 12 && day >= 1 && day <= 31;

  const result = useMemo(() => {
    if (!open || !dateReady) return null;
    try {
      return inferBirthHours({
        year,
        month,
        day,
        gender,
        hairWhorl,
        appearanceTraits: appearance,
        personalityTraits: personality,
        familyTraits: family,
        careerTraits: career,
        loveStartYear: /^\d{4}$/.test(loveYear) ? Number(loveYear) : undefined,
        loveStartMonth: /^\d{1,2}$/.test(loveMonth) ? Number(loveMonth) : undefined,
        conflictYear: /^\d{4}$/.test(conflictYear) ? Number(conflictYear) : undefined,
      });
    } catch {
      return null;
    }
  }, [open, dateReady, year, month, day, gender, hairWhorl, appearance, personality, family, career, loveYear, loveMonth, conflictYear]);

  if (!open) return null;

  const toggleItem = <T extends string>(list: T[], val: T, setter: (next: T[]) => void) => {
    setter(list.includes(val) ? list.filter(i => i !== val) : [...list, val]);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="12盘反推定盘向导"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(15, 13, 10, 0.52)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '640px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          padding: '18px 20px',
          overflow: 'hidden',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: '10px',
            marginBottom: '12px',
            borderBottom: '1px solid var(--bdr)',
          }}
        >
          <div>
            <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: '16px', fontWeight: 700, color: 'var(--tx-0)' }}>
              12 盘盲推定盘向导
            </h3>
            <p style={{ fontSize: '11px', color: 'var(--tx-3)', marginTop: '2px' }}>
              {dateReady
                ? `${year}年${month}月${day}日 · ${gender === 'male' ? '男' : '女'}命 · 勾选已知特征实时筛出最吻合时辰`
                : '请先在表单填好公历年、月、日与性别'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '18px',
              color: 'var(--tx-3)',
              cursor: 'pointer',
              padding: '2px 6px',
            }}
          >
            ×
          </button>
        </div>

        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', paddingRight: '4px' }}>
          {/* 发旋 */}
          <div>
            <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--tx-1)', marginBottom: '5px' }}>
              1. 头顶发旋方向（后脑勺视角，可选）
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
              {HAIR_WHORL_OPTS.map(opt => {
                const active = hairWhorl === opt.value;
                return (
                  <button
                    key={opt.value || 'none'}
                    type="button"
                    onClick={() => setHairWhorl(opt.value)}
                    style={{
                      padding: '4px 9px',
                      fontSize: '11px',
                      borderRadius: 'var(--r-sm)',
                      border: `1px solid ${active ? 'var(--ac-bdr)' : 'var(--bdr)'}`,
                      background: active ? 'var(--ac-bg)' : 'var(--bg-0)',
                      color: active ? 'var(--ac-dim)' : 'var(--tx-2)',
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 特征多选分组 */}
          {(
            [
              ['2. 外貌与体质特征（多选）', APPEARANCE_OPTS, appearance, setAppearance],
              ['3. 性格与吵架模式（多选）', PERSONALITY_OPTS, personality, setPersonality],
              ['4. 父母、祖辈与手足家世（多选）', FAMILY_OPTS, family, setFamily],
              ['5. 专业或职业倾向（多选）', CAREER_OPTS, career, setCareer],
            ] as const
          ).map(([title, opts, selected, setter]) => (
            <div key={title}>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--tx-1)', marginBottom: '5px' }}>
                {title}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                {opts.map(opt => {
                  const active = (selected as readonly string[]).includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => toggleItem(selected as string[], opt.key, setter as (n: string[]) => void)}
                      style={{
                        padding: '4px 9px',
                        fontSize: '11px',
                        borderRadius: 'var(--r-sm)',
                        border: `1px solid ${active ? 'var(--ac-bdr)' : 'var(--bdr)'}`,
                        background: active ? 'var(--ac-bg)' : 'var(--bg-0)',
                        color: active ? 'var(--ac-dim)' : 'var(--tx-2)',
                        fontWeight: active ? 600 : 400,
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* 关键事件年份锚点 */}
          <div>
            <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--tx-1)', marginBottom: '5px' }}>
              6. 关键年份锚点（选填，提高命中率）
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              <input
                type="number"
                placeholder="动情年份如 2024"
                value={loveYear}
                onChange={e => setLoveYear(e.target.value)}
                className="input-base"
                style={{ fontSize: '12px', padding: '6px 8px' }}
              />
              <input
                type="number"
                placeholder="动情月份如 4"
                value={loveMonth}
                onChange={e => setLoveMonth(e.target.value)}
                className="input-base"
                style={{ fontSize: '12px', padding: '6px 8px' }}
              />
              <input
                type="number"
                placeholder="磨擦/变故年份如 2025"
                value={conflictYear}
                onChange={e => setConflictYear(e.target.value)}
                className="input-base"
                style={{ fontSize: '12px', padding: '6px 8px' }}
              />
            </div>
          </div>

          {/* 实时排序结果 */}
          {result && (
            <div
              style={{
                borderTop: '1px solid var(--bdr)',
                paddingTop: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ac-dim)' }}>
                Top 3 候选时辰排名（实时运算）
              </div>
              {result.top3.map((cand, idx) => (
                <div
                  key={cand.hour}
                  style={{
                    background: 'var(--bg-0)',
                    border: `1px solid ${idx === 0 ? 'var(--ac-bdr)' : 'var(--bdr)'}`,
                    borderRadius: 'var(--r-sm)',
                    padding: '9px 10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--tx-0)' }}>
                      #{idx + 1} {cand.branchName}时（{cand.timeRange}）
                      <span style={{ marginLeft: '8px', fontSize: '11.5px', color: 'var(--ac-dim)' }}>
                        得分 {cand.score}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectHour(cand.hour, cand.representativeClockHour);
                        onClose();
                      }}
                      className={idx === 0 ? 'btn-primary' : 'btn-ghost'}
                      style={{ padding: '4px 10px', fontSize: '11px' }}
                    >
                      采用此时辰
                    </button>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--tx-2)' }}>
                    命：{cand.mingPalaceLabel} ｜ 父母：{cand.fuMuPalaceLabel}
                  </div>
                  {cand.matchedEvidence.length > 0 && (
                    <div style={{ fontSize: '11px', color: 'var(--lu)', lineHeight: 1.5 }}>
                      ✓ 命中：{cand.matchedEvidence.join('；')}
                    </div>
                  )}
                  {cand.conflicts.length > 0 && (
                    <div style={{ fontSize: '11px', color: 'var(--ji)', lineHeight: 1.5 }}>
                      ✕ 存疑：{cand.conflicts.join('；')}
                    </div>
                  )}
                </div>
              ))}

              {result.distinguishingQuestions.length > 0 && (
                <div style={{ fontSize: '11px', color: 'var(--tx-3)', lineHeight: 1.55, paddingTop: '2px' }}>
                  <strong style={{ color: 'var(--tx-1)' }}>复核关键鉴别题：</strong>
                  {result.distinguishingQuestions.map((q, i) => (
                    <div key={i}>• {q}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
