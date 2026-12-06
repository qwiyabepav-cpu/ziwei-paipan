'use client';
import { useMemo, useState } from 'react';
import type { ZiweiChart, Palace, Star } from '@/lib/ziwei/types';
import { BRANCHES, STEMS, SI_HUA_TABLE } from '@/lib/ziwei/constants';
import { detectPatterns, type Pattern } from '@/lib/ziwei/patterns';
import { computeTransitInfo, formatLunarMonth, type TimeView } from '@/lib/ziwei/transit';
import TaijiIcon from '@/components/ui/TaijiIcon';
import PalaceCell, { type TransitBadge } from './PalaceCell';

// 4×4 网格位置映射（地支 → [row, col]，1-indexed）
const BRANCH_GRID_POS: Record<number, [number, number]> = {
  5: [1, 1], 6: [1, 2], 7: [1, 3], 8: [1, 4],
  4: [2, 1],                                    9: [2, 4],
  3: [3, 1],                                   10: [3, 4],
  2: [4, 1], 1: [4, 2], 0: [4, 3],            11: [4, 4],
};

// SVG 百分比坐标（用于三方四正连线）
const BRANCH_SVG_POS: Record<number, [number, number]> = {
  5: [12.5, 12.5], 6: [37.5, 12.5], 7: [62.5, 12.5], 8: [87.5, 12.5],
  4: [12.5, 37.5],                                      9: [87.5, 37.5],
  3: [12.5, 62.5],                                     10: [87.5, 62.5],
  2: [12.5, 87.5], 1: [37.5, 87.5], 0: [62.5, 87.5], 11: [87.5, 87.5],
};

const RENDER_ORDER = [5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4];

function getSanFang(branch: number): [number, number, number, number] {
  return [branch, (branch + 6) % 12, (branch + 4) % 12, (branch + 8) % 12];
}

function buildOverlay(stemIndex: number): Record<string, string> {
  const stars = SI_HUA_TABLE[stemIndex];
  if (!stars) return {};
  return { [stars[0]]: '禄', [stars[1]]: '权', [stars[2]]: '科', [stars[3]]: '忌' };
}

export type { TimeView };

const PATTERN_BADGE_STYLES: Record<Pattern['level'], React.CSSProperties> = {
  excellent: { color: 'var(--lu)',   background: 'rgba(42,110,73,0.08)',  border: '1px solid rgba(42,110,73,0.26)' },
  good:      { color: 'var(--ac-dim)', background: 'var(--ac-bg)',        border: '1px solid var(--ac-bdr)' },
  neutral:   { color: 'var(--tx-2)', background: 'var(--bg-1)',           border: '1px solid var(--bdr-med)' },
  caution:   { color: 'var(--seal)', background: 'rgba(166,52,41,0.08)',  border: '1px solid rgba(166,52,41,0.26)' },
};

interface ChartBoardProps {
  chart: ZiweiChart;
  view: TimeView;
  liunianYear: number;
  liuyueMonth?: number;
  liuriDate?: string;
  liushiHour?: number;
  onStarClick?: (star: Star, palace: Palace) => void;
  onPalaceClick?: (palace: Palace) => void;
  onSiHuaBadgeClick?: (starName: string, siHua: string) => void;
  onPatternClick?: (pattern: Pattern) => void;
}

export default function ChartBoard({
  chart,
  view,
  liunianYear,
  liuyueMonth,
  liuriDate,
  liushiHour,
  onStarClick,
  onPalaceClick,
  onSiHuaBadgeClick,
  onPatternClick,
}: ChartBoardProps) {
  const [selectedBranch, setSelectedBranch] = useState<number | null>(null);

  const palaceMap: Record<number, Palace> = {};
  chart.palaces.forEach(p => {
    palaceMap[p.branch] = p;
  });

  const currentDx = chart.daXians[chart.currentDaXianIndex];
  const patterns = useMemo(() => detectPatterns(chart), [chart]);
  const transit = useMemo(
    () =>
      computeTransitInfo(chart, {
        view,
        year: liunianYear,
        lunarMonth: liuyueMonth,
        solarDate: liuriDate,
        hourBranch: liushiHour,
      }),
    [chart, view, liunianYear, liuyueMonth, liuriDate, liushiHour],
  );

  // 叠加四化数据
  const overlayData: Record<string, string> = (() => {
    if (view === 'daxian' && currentDx) {
      const dxPalace = chart.palaces.find(p => p.branch === currentDx.palaceBranch);
      if (dxPalace) return buildOverlay(dxPalace.stem);
    }
    if (view === 'liunian' || view === 'liuyue') {
      return buildOverlay(transit.yearStem);
    }
    if (view === 'liuri') {
      return buildOverlay(transit.dayStem);
    }
    if (view === 'liushi') {
      return buildOverlay(transit.hourStem);
    }
    return {};
  })();
  const overlayLabel =
    view === 'daxian'
      ? '限'
      : view === 'liunian' || view === 'liuyue'
        ? '年'
        : view === 'liuri'
          ? '日'
          : view === 'liushi'
            ? '时'
            : undefined;
  const hasOverlay = Object.keys(overlayData).length > 0;

  // 各宫流运标记（岁 / 斗 / 月 / 日 / 时）
  const transitBadgesByBranch = useMemo(() => {
    const map: Record<number, TransitBadge[]> = {};
    const push = (branch: number, badge: TransitBadge) => {
      if (!map[branch]) map[branch] = [];
      map[branch].push(badge);
    };
    if (view === 'liunian') {
      push(transit.liuNianBranch, { label: '岁', tone: 'year' });
      push(transit.annualDouJunBranch, { label: '斗', tone: 'doujun' });
    } else if (view === 'liuyue') {
      push(transit.liuNianBranch, { label: '岁', tone: 'year' });
      push(transit.annualDouJunBranch, { label: '斗', tone: 'doujun' });
      push(transit.liuYueBranch, { label: '月', tone: 'month' });
    } else if (view === 'liuri') {
      push(transit.liuYueBranch, { label: '月', tone: 'month' });
      push(transit.liuRiBranch, { label: '日', tone: 'day' });
    } else if (view === 'liushi') {
      push(transit.liuRiBranch, { label: '日', tone: 'day' });
      push(transit.liuShiBranch, { label: '时', tone: 'hour' });
    }
    return map;
  }, [view, transit]);

  const transitFocusBranch =
    view === 'liunian'
      ? transit.liuNianBranch
      : view === 'liuyue'
        ? transit.liuYueBranch
        : view === 'liuri'
          ? transit.liuRiBranch
          : view === 'liushi'
            ? transit.liuShiBranch
            : null;

  const sanFangBranches = selectedBranch !== null ? getSanFang(selectedBranch) : null;
  const sanFangSet = sanFangBranches ? new Set(sanFangBranches) : null;

  const handlePalaceClick = (branch: number) => {
    const isDeselect = selectedBranch === branch;
    setSelectedBranch(isDeselect ? null : branch);
    if (!isDeselect) {
      const palace = palaceMap[branch];
      if (palace) onPalaceClick?.(palace);
    }
  };

  const yinYang = chart.lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = chart.birthInfo.gender === 'male' ? '男' : '女';

  return (
    <div style={{ userSelect: 'none' }}>
      {/* 古典双线框 4×4 命盘网格 */}
      <div
        className="palace-board-wrap"
        style={{
          border: '1.5px solid var(--bdr-heavy)',
          borderRadius: 'var(--r-md)',
          padding: '3px',
          background: 'var(--surface)',
          boxShadow: 'var(--sh-sm)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gridTemplateRows: 'repeat(4, auto)',
            borderTop: '1px solid var(--bdr-med)',
            borderLeft: '1px solid var(--bdr-med)',
            borderRadius: '5px',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          {RENDER_ORDER.map(branch => {
            const [row, col] = BRANCH_GRID_POS[branch];
            const palace = palaceMap[branch];
            if (!palace) return null;
            return (
              <div key={branch} style={{ gridRow: row, gridColumn: col }}>
                <PalaceCell
                  palace={palace}
                  isSelected={selectedBranch === branch}
                  isSanFang={!!(sanFangSet?.has(branch) && selectedBranch !== branch)}
                  isTransitFocus={transitFocusBranch === branch}
                  transitBadges={transitBadgesByBranch[branch]}
                  overlayStarSiHua={hasOverlay ? overlayData : undefined}
                  overlayLabel={overlayLabel}
                  onClick={() => handlePalaceClick(branch)}
                  onStarClick={star => onStarClick?.(star, palace)}
                  onSiHuaBadgeClick={onSiHuaBadgeClick}
                />
              </div>
            );
          })}

          {/* 太极中宫 */}
          <div
            className="palace-center"
            style={{
              gridRow: '2 / 4',
              gridColumn: '2 / 4',
              background: 'var(--surface)',
              borderBottom: '1px solid var(--bdr-med)',
              borderRight: '1px solid var(--bdr-med)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '9px',
              padding: '14px',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            {/* 淡雅太极水印 */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                color: 'var(--tx-0)',
                opacity: 0.055,
              }}
            >
              <TaijiIcon size={124} ring />
            </div>

            <div style={{ position: 'relative', zIndex: 1, textAlign: 'center' }}>
              <div
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: '13px',
                  fontWeight: 700,
                  color: 'var(--tx-0)',
                  letterSpacing: '0.14em',
                  marginBottom: '4px',
                }}
              >
                {chart.birthInfo.name ? `${chart.birthInfo.name} · 命盘` : '紫微斗数命盘'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--tx-2)' }}>
                {yinYang}
                {genderLabel} · {STEMS[chart.lunarInfo.yearStem]}
                {BRANCHES[chart.lunarInfo.yearBranch]}年 · {chart.wuxingJuName}
              </div>
            </div>

            <div
              style={{
                position: 'relative',
                zIndex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                fontSize: '11px',
                color: 'var(--tx-2)',
              }}
            >
              <span>
                命宫 <strong style={{ color: 'var(--seal)', fontWeight: 700 }}>{BRANCHES[chart.mingGongBranch]}</strong>
              </span>
              <span style={{ color: 'var(--bdr-heavy)' }}>|</span>
              <span>
                身宫 <strong style={{ color: 'var(--quan)', fontWeight: 700 }}>{BRANCHES[chart.shenGongBranch]}</strong>
              </span>
            </div>

            {currentDx ? (
              <div
                style={{
                  position: 'relative',
                  zIndex: 1,
                  border: '1px solid var(--ac-bdr)',
                  borderRadius: 'var(--r-sm)',
                  padding: '5px 12px',
                  textAlign: 'center',
                  background: 'var(--ac-bg)',
                }}
              >
                <div style={{ fontSize: '9px', color: 'var(--ac-dim)', letterSpacing: '0.06em' }}>
                  当前大限 · 虚岁 {chart.currentAge}
                </div>
                <div
                  style={{
                    fontSize: '13px',
                    color: 'var(--tx-0)',
                    fontWeight: 700,
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {currentDx.startAge}–{currentDx.endAge}岁 · {currentDx.palaceName}
                </div>
              </div>
            ) : (
              <div style={{ position: 'relative', zIndex: 1, fontSize: '10px', color: 'var(--tx-3)', textAlign: 'center' }}>
                童限未起运 · 首限自虚岁 {chart.daXians[0]?.startAge} 岁起
              </div>
            )}

            {(view === 'liunian' || view === 'liuyue' || view === 'liuri' || view === 'liushi') && (
              <div
                style={{
                  position: 'relative',
                  zIndex: 1,
                  fontSize: '10px',
                  color: 'var(--quan)',
                  background: 'rgba(34,80,140,0.07)',
                  border: '1px solid rgba(34,80,140,0.22)',
                  borderRadius: 'var(--r-sm)',
                  padding: '3px 9px',
                  fontFamily: 'var(--font-mono)',
                  textAlign: 'center',
                  lineHeight: 1.45,
                }}
              >
                {view === 'liunian' && (
                  <span key="liunian">
                    流年 {transit.lunarYear} · {STEMS[transit.yearStem]}
                    {BRANCHES[transit.yearBranch]} · 斗君 {BRANCHES[transit.annualDouJunBranch]}
                  </span>
                )}
                {view === 'liuyue' && (
                  <span key="liuyue">
                    {transit.lunarYear}·{formatLunarMonth(transit.lunarMonth, transit.isLeapMonth)} · 斗君{' '}
                    {BRANCHES[transit.annualDouJunBranch]} → 月 {BRANCHES[transit.liuYueBranch]}
                  </span>
                )}
                {view === 'liuri' && (
                  <span key="liuri">
                    {transit.lunarDateLabel} · {STEMS[transit.dayStem]}
                    {BRANCHES[transit.dayBranch]}日 · 流日 {BRANCHES[transit.liuRiBranch]}
                  </span>
                )}
                {view === 'liushi' && (
                  <span key="liushi">
                    {transit.lunarDateLabel} {BRANCHES[transit.hourBranch]}时 · {STEMS[transit.hourStem]}
                    {BRANCHES[transit.hourBranch]} → 时 {BRANCHES[transit.liuShiBranch]}
                  </span>
                )}
              </div>
            )}

            <div
              style={{
                position: 'relative',
                zIndex: 1,
                fontSize: '10px',
                color: 'var(--tx-3)',
                textAlign: 'center',
                fontFamily: 'var(--font-mono)',
                lineHeight: 1.5,
              }}
            >
              农历 {chart.lunarInfo.lunarYear}年{chart.lunarInfo.isLeapMonth ? '闰' : ''}
              {chart.lunarInfo.lunarMonth}月{chart.lunarInfo.lunarDay}日 · {BRANCHES[chart.birthInfo.hour]}时
              {chart.birthInfo.isLateZi ? '(晚子)' : ''}
            </div>
          </div>

          {/* 三方四正 SVG 连线层 */}
          {sanFangBranches && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                zIndex: 10,
              }}
            >
              <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
                {(() => {
                  const [b0, b1, b2, b3] = sanFangBranches;
                  const p0 = BRANCH_SVG_POS[b0];
                  const p1 = BRANCH_SVG_POS[b1];
                  const p2 = BRANCH_SVG_POS[b2];
                  const p3 = BRANCH_SVG_POS[b3];
                  const stroke = 'rgba(34,80,140,0.48)';
                  const dash = '4,4';
                  const sw = '1.5';
                  return (
                    <>
                      <line x1={`${p0[0]}%`} y1={`${p0[1]}%`} x2={`${p1[0]}%`} y2={`${p1[1]}%`} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} strokeLinecap="round" />
                      <line x1={`${p0[0]}%`} y1={`${p0[1]}%`} x2={`${p2[0]}%`} y2={`${p2[1]}%`} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} strokeLinecap="round" />
                      <line x1={`${p2[0]}%`} y1={`${p2[1]}%`} x2={`${p3[0]}%`} y2={`${p3[1]}%`} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} strokeLinecap="round" />
                      <line x1={`${p3[0]}%`} y1={`${p3[1]}%`} x2={`${p0[0]}%`} y2={`${p0[1]}%`} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} strokeLinecap="round" />
                      {[p0, p1, p2, p3].map((p, i) => (
                        <circle key={i} cx={`${p[0]}%`} cy={`${p[1]}%`} r="3" fill={i === 0 ? 'rgba(34,80,140,0.85)' : 'rgba(34,80,140,0.4)'} />
                      ))}
                    </>
                  );
                })()}
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* 四化图例 */}
      <div style={{ marginTop: '9px', display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center', alignItems: 'center' }}>
        {[
          { label: '化禄', c: 'var(--lu)' },
          { label: '化权', c: 'var(--quan)' },
          { label: '化科', c: 'var(--ke)' },
          { label: '化忌', c: 'var(--ji)' },
        ].map(({ label, c }) => (
          <span key={label} style={{ fontSize: '10px', color: c, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: c, display: 'inline-block' }} />
            {label}
          </span>
        ))}
        <span style={{ fontSize: '10px', color: 'var(--tx-3)' }}>· 点击宫位连线三方四正，点星曜/四化聚焦解盘</span>
      </div>
      {(view === 'liuyue' || view === 'liuri' || view === 'liushi') && (
        <div style={{ marginTop: '4px', textAlign: 'center', fontSize: '10px', color: 'var(--tx-3)' }}>
          落宫依《全书》《全集》安斗君法顺行 · {view === 'liuyue' ? '流年干四化作参' : '日/时干四化作扩展参考，论断以落宫星曜为主'}
        </div>
      )}

      {/* 程序预检格局栏 */}
      {patterns.length > 0 && (
        <div
          style={{
            marginTop: '10px',
            padding: '9px 11px',
            background: 'var(--surface)',
            border: '1px solid var(--bdr-med)',
            borderRadius: 'var(--r-sm)',
          }}
        >
          <div style={{ fontSize: '10px', color: 'var(--tx-3)', marginBottom: '6px', letterSpacing: '0.06em' }}>
            预检格局（已同步至 AI 分析 · 点击可专项解析）
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {patterns.map(pat => (
              <button
                key={pat.name}
                type="button"
                title={`${pat.palaces.join('、')}：${pat.description}`}
                onClick={() => onPatternClick?.(pat)}
                style={{
                  ...PATTERN_BADGE_STYLES[pat.level],
                  fontSize: '11px',
                  fontWeight: 500,
                  padding: '3px 9px',
                  borderRadius: 'var(--r-xs)',
                  cursor: onPatternClick ? 'pointer' : 'default',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'opacity 0.15s',
                }}
                onMouseEnter={e => {
                  if (onPatternClick) (e.currentTarget as HTMLElement).style.opacity = '0.8';
                }}
                onMouseLeave={e => {
                  if (onPatternClick) (e.currentTarget as HTMLElement).style.opacity = '1';
                }}
              >
                <span>{pat.name}</span>
                <span style={{ fontSize: '9px', opacity: 0.7 }}>{pat.palaces[0]}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
