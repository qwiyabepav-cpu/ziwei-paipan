'use client';
import { useMemo, useState } from 'react';
import type { HistoryEntry } from '@/lib/ziwei/history';
import { analyzeSynastry, type SynastryRelation } from '@/lib/ziwei/synastry';
import type { ZiweiChart } from '@/lib/ziwei/types';

interface SynastryDrawerProps {
  chart: ZiweiChart;
  partnerChart: ZiweiChart | null;
  targetYear: number;
  history: HistoryEntry[];
  partnerEntryId: string;
  relation: SynastryRelation;
  onPartnerChange: (entryId: string) => void;
  onRelationChange: (relation: SynastryRelation) => void;
  onRunSynastry: () => void;
  disabled?: boolean;
}

const RELATION_OPTIONS: Array<{ value: SynastryRelation; label: string }> = [
  { value: 'love', label: '感情伴侣' },
  { value: 'business', label: '事业合伙' },
  { value: 'family', label: '亲友家人' },
];

export default function SynastryDrawer({
  chart,
  partnerChart,
  targetYear,
  history,
  partnerEntryId,
  relation,
  onPartnerChange,
  onRelationChange,
  onRunSynastry,
  disabled,
}: SynastryDrawerProps) {
  const [expanded, setExpanded] = useState(false);

  const otherEntries = useMemo(() => {
    const b = chart.birthInfo;
    return history.filter(e => {
      const y = parseInt(e.form.year, 10);
      const m = parseInt(e.form.month, 10);
      const d = parseInt(e.form.day, 10);
      const sameCore =
        y === b.year &&
        m === b.month &&
        d === b.day &&
        e.form.gender === b.gender &&
        (e.form.name || '') === (b.name || '');
      return !sameCore;
    });
  }, [chart.birthInfo, history]);

  const synastry = useMemo(() => {
    if (!partnerChart) return null;
    return analyzeSynastry(chart, partnerChart, {
      targetYear,
      relation,
      labelA: chart.birthInfo.name || '本盘命主',
      labelB: partnerChart.birthInfo.name || '合盘对象',
    });
  }, [chart, partnerChart, targetYear, relation]);

  return (
    <div
      style={{
        marginBottom: '10px',
        border: '1px solid var(--bdr)',
        borderRadius: 'var(--r-sm)',
        background: 'var(--bg-0)',
        flexShrink: 0,
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '7px 10px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '10px',
              fontWeight: 700,
              color: 'var(--seal)',
              background: 'rgba(166,52,41,0.08)',
              border: '1px solid rgba(166,52,41,0.25)',
              borderRadius: '2px',
              padding: '0 5px',
              lineHeight: '16px',
              flexShrink: 0,
            }}
          >
            合参
          </span>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--tx-0)' }}>
            双盘合参引擎
          </span>
          {synastry ? (
            <span style={{ fontSize: '11px', color: 'var(--lu)', fontWeight: 500 }}>
              已选：{synastry.labelB}（提问与解读自动合参）
            </span>
          ) : (
            <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>
              {otherEntries.length > 0
                ? '从卷宗选入伴侣/合伙人，算清宿缘轴线与共同凶年'
                : '在左侧「卷宗」多保存 1 份命盘即可双盘合参'}
            </span>
          )}
        </div>
        <span style={{ fontSize: '11px', color: 'var(--tx-2)', flexShrink: 0 }}>
          {expanded ? '收起 ▴' : '展开选择 ▾'}
        </span>
      </button>

      {expanded && (
        <div
          style={{
            borderTop: '1px solid var(--bdr)',
            background: 'var(--surface)',
            padding: '10px',
            borderBottomLeftRadius: 'var(--r-sm)',
            borderBottomRightRadius: 'var(--r-sm)',
            display: 'flex',
            flexDirection: 'column',
            gap: '9px',
          }}
        >
          {otherEntries.length === 0 ? (
            <p style={{ fontSize: '11.5px', color: 'var(--tx-3)', lineHeight: 1.6 }}>
              当前卷宗里暂无其他可对比命盘。点击顶部「新建命盘」再排一份伴侣或合伙人的八字并保存后，即可在这里一键做双盘宿缘轴线、煞忌共振与四年凶险年份对比。
            </p>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px', alignItems: 'center' }}>
                <select
                  value={partnerEntryId}
                  onChange={e => onPartnerChange(e.target.value)}
                  style={{
                    width: '100%',
                    fontSize: '12px',
                    padding: '6px 8px',
                    borderRadius: 'var(--r-sm)',
                    border: '1px solid var(--bdr-med)',
                    background: 'var(--bg-0)',
                    color: 'var(--tx-0)',
                  }}
                >
                  <option value="">（不启用合参 · 仅单盘分析）</option>
                  {otherEntries.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>

                <div style={{ display: 'flex', gap: '4px' }}>
                  {RELATION_OPTIONS.map(opt => {
                    const active = relation === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onRelationChange(opt.value)}
                        style={{
                          padding: '5px 8px',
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

              {synastry && (
                <div
                  style={{
                    background: 'var(--bg-0)',
                    border: '1px solid var(--bdr)',
                    borderRadius: 'var(--r-sm)',
                    padding: '9px 10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--tx-0)', lineHeight: 1.5 }}>
                    {synastry.headline}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {synastry.axesLinks.map((ax, i) => (
                      <span
                        key={i}
                        style={{
                          fontSize: '10.5px',
                          padding: '2px 7px',
                          borderRadius: 'var(--r-xs)',
                          border: `1px solid ${
                            ax.polarity === 'warning' ? 'rgba(166,52,41,0.3)' : 'var(--ac-bdr)'
                          }`,
                          background:
                            ax.polarity === 'warning' ? 'rgba(166,52,41,0.06)' : 'var(--ac-bg)',
                          color: ax.polarity === 'warning' ? 'var(--seal)' : 'var(--ac-dim)',
                        }}
                      >
                        {ax.title}
                      </span>
                    ))}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--tx-2)', lineHeight: 1.55 }}>
                    {synastry.daXianSync}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
                    {synastry.sharedYears.map(yr => (
                      <div
                        key={yr.year}
                        title={yr.summary}
                        style={{
                          padding: '4px 6px',
                          borderRadius: 'var(--r-xs)',
                          border: '1px solid var(--bdr)',
                          background: 'var(--surface)',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--tx-0)' }}>
                          {yr.year} {yr.ganzhi}
                        </div>
                        <div
                          style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            color:
                              yr.level === '高危爆破'
                                ? 'var(--ji)'
                                : yr.level === '磨合波动'
                                  ? 'var(--ac-dim)'
                                  : 'var(--lu)',
                          }}
                        >
                          {yr.level}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '2px' }}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={onRunSynastry}
                      className="btn-primary"
                      style={{
                        padding: '5px 12px',
                        fontSize: '11.5px',
                        opacity: disabled ? 0.55 : 1,
                        cursor: disabled ? 'not-allowed' : 'pointer',
                      }}
                    >
                      一键双盘宗师合参
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
