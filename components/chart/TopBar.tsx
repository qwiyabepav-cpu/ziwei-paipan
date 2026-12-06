'use client';
import type { ZiweiChart } from '@/lib/ziwei/types';
import { BRANCHES } from '@/lib/ziwei/constants';
import { formatLunarMonth, type TimeView } from '@/lib/ziwei/transit';
import type { SyncStatus } from '@/lib/client/sync';

export type { TimeView };

const SYNC_STATUS_BADGE_MAP: Record<SyncStatus, { label: string; dotClass: string }> = {
  online: { label: '已同步', dotClass: 'dot-online' },
  syncing: { label: '同步中', dotClass: 'dot-syncing' },
  offline: { label: '离线', dotClass: 'dot-offline' },
  unpaired: { label: '未配对', dotClass: 'dot-unpaired' },
  error: { label: '异常', dotClass: 'dot-error' },
};

interface TopBarProps {
  chart: ZiweiChart;
  view: TimeView;
  liunianYear: number;
  liuyueMonth: number;
  liuriDate: string;
  liushiHour: number;
  onViewChange: (v: TimeView) => void;
  onYearChange: (y: number) => void;
  onMonthChange: (m: number) => void;
  onDateChange: (d: string) => void;
  onHourChange: (h: number) => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  onCopyContext?: () => void;
  contextCopied?: boolean;
  onExport?: () => void;
  onNewChart?: () => void;
  activeMode?: 'chart' | 'library';
  onToggleLibrary?: () => void;
  syncStatus?: SyncStatus;
  onOpenSync?: () => void;
}

export default function TopBar({
  chart,
  view,
  liunianYear,
  liuyueMonth,
  liuriDate,
  liushiHour,
  onViewChange,
  onYearChange,
  onMonthChange,
  onDateChange,
  onHourChange,
  sidebarOpen = true,
  onToggleSidebar,
  onCopyContext,
  contextCopied,
  onExport,
  onNewChart,
  activeMode = 'chart',
  onToggleLibrary,
  syncStatus,
  onOpenSync,
}: TopBarProps) {
  const dx = chart.daXians[chart.currentDaXianIndex];
  const yinYang = chart.lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = chart.birthInfo.gender === 'male' ? '男' : '女';

  const tabs: { key: TimeView; label: string }[] = [
    { key: 'mingpan', label: '本命' },
    { key: 'daxian', label: dx ? `大限 ${dx.startAge}–${dx.endAge}` : '大限' },
    { key: 'liunian', label: '流年' },
    { key: 'liuyue', label: '流月' },
    { key: 'liuri', label: '流日' },
    { key: 'liushi', label: '流时' },
  ];

  const stepperBtnStyle: React.CSSProperties = {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--tx-3)',
    fontSize: '14px',
    padding: '0 4px',
    lineHeight: 1,
  };

  const syncMeta = syncStatus ? SYNC_STATUS_BADGE_MAP[syncStatus] : null;

  return (
    <header
      className="studio-topbar no-print"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        background: 'var(--surface)',
        borderBottom: '1px solid var(--bdr-med)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 14px',
        height: '46px',
        gap: '12px',
        flexShrink: 0,
      }}
    >
      {/* 左侧：卷宗栏开关与当前命造标签 */}
      <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            title={sidebarOpen ? '收起命盘卷宗' : '展开命盘卷宗'}
            className="btn-ghost topbar-desktop-only"
            style={{
              padding: '4px 9px',
              fontSize: '12px',
              background: sidebarOpen ? 'var(--bg-1)' : 'var(--surface)',
              color: sidebarOpen ? 'var(--tx-0)' : 'var(--tx-2)',
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: '11px' }}>{sidebarOpen ? '◧' : '☰'}</span>
            <span>卷宗</span>
          </button>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '3px 10px',
            borderRadius: 'var(--r-sm)',
            background: 'var(--bg-0)',
            border: '1px solid var(--bdr)',
            fontSize: '12px',
            color: 'var(--tx-1)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          <span style={{ fontFamily: 'var(--font-serif)', fontWeight: 700, color: 'var(--tx-0)' }}>
            {chart.birthInfo.name || '未命名命造'}
          </span>
          <span style={{ color: 'var(--bdr-heavy)' }}>·</span>
          <span style={{ color: 'var(--tx-2)', fontSize: '11px' }}>
            {yinYang}
            {genderLabel} · {chart.wuxingJuName}
          </span>
        </div>
      </div>

      {/* 中间：时间维度分段控件 */}
      {activeMode === 'chart' && (
        <div className="topbar-center" style={{ display: 'flex', alignItems: 'center', gap: '6px', overflowX: 'auto' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
              background: 'var(--bg-1)',
              border: '1px solid var(--bdr)',
              borderRadius: 'var(--r-sm)',
              padding: '2px',
            }}
          >
            {tabs.map(tab => {
              const active = view === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => onViewChange(tab.key)}
                  style={{
                    padding: '4px 11px',
                    borderRadius: '4px',
                    fontSize: '12px',
                    fontWeight: active ? 600 : 400,
                    color: active ? 'var(--tx-0)' : 'var(--tx-3)',
                    background: active ? 'var(--surface)' : 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    boxShadow: active ? 'var(--sh-xs)' : 'none',
                    transition: 'all 0.14s ease',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {(view === 'liunian' || view === 'liuyue') && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '2px',
                background: 'var(--surface)',
                border: '1px solid var(--bdr-med)',
                borderRadius: 'var(--r-sm)',
                padding: '3px 6px',
              }}
            >
              <button type="button" onClick={() => onYearChange(liunianYear - 1)} style={stepperBtnStyle}>
                ‹
              </button>
              <span
                style={{
                  fontSize: '12px',
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--tx-0)',
                  minWidth: '38px',
                  textAlign: 'center',
                  fontWeight: 600,
                }}
              >
                {liunianYear}
              </span>
              <button type="button" onClick={() => onYearChange(liunianYear + 1)} style={stepperBtnStyle}>
                ›
              </button>
            </div>
          )}

          {view === 'liuyue' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '2px',
                background: 'var(--surface)',
                border: '1px solid var(--bdr-med)',
                borderRadius: 'var(--r-sm)',
                padding: '3px 6px',
              }}
            >
              <button
                type="button"
                onClick={() => onMonthChange(liuyueMonth <= 1 ? 12 : liuyueMonth - 1)}
                style={stepperBtnStyle}
              >
                ‹
              </button>
              <span
                style={{
                  fontSize: '12px',
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--tx-0)',
                  minWidth: '34px',
                  textAlign: 'center',
                  fontWeight: 600,
                }}
              >
                {formatLunarMonth(liuyueMonth)}
              </span>
              <button
                type="button"
                onClick={() => onMonthChange(liuyueMonth >= 12 ? 1 : liuyueMonth + 1)}
                style={stepperBtnStyle}
              >
                ›
              </button>
            </div>
          )}

          {(view === 'liuri' || view === 'liushi') && (
            <input
              type="date"
              value={liuriDate}
              onChange={e => {
                if (e.target.value) onDateChange(e.target.value);
              }}
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--bdr-med)',
                borderRadius: 'var(--r-sm)',
                padding: '3px 7px',
                fontSize: '12px',
                fontFamily: 'var(--font-mono)',
                color: 'var(--tx-0)',
                outline: 'none',
              }}
            />
          )}

          {view === 'liushi' && (
            <select
              value={liushiHour}
              onChange={e => onHourChange(Number(e.target.value))}
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--bdr-med)',
                borderRadius: 'var(--r-sm)',
                padding: '3px 6px',
                fontSize: '12px',
                color: 'var(--tx-0)',
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              {BRANCHES.map((b, idx) => (
                <option key={b} value={idx}>
                  {b}时
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* 右侧：实用工具 + 典籍 + 同步状态 */}
      <div className="topbar-right" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
        {onToggleLibrary && (
          <button
            type="button"
            onClick={onToggleLibrary}
            className="btn-ghost topbar-desktop-only"
            style={{
              padding: '4px 10px',
              color: activeMode === 'library' ? 'var(--ac-dim)' : 'var(--tx-2)',
              borderColor: activeMode === 'library' ? 'var(--ac-bdr)' : 'var(--bdr-med)',
              background: activeMode === 'library' ? 'var(--ac-bg)' : 'var(--surface)',
              fontWeight: activeMode === 'library' ? 600 : 400,
            }}
          >
            典籍
          </button>
        )}

        {onOpenSync && syncMeta && (
          <button
            type="button"
            onClick={onOpenSync}
            title="打开同步与配对中心"
            className="btn-ghost sync-status-badge"
            style={{ padding: '4px 9px' }}
          >
            <span className={`sync-status-dot ${syncMeta.dotClass}`} />
            <span className="topbar-sync-label">{syncMeta.label}</span>
          </button>
        )}

        {onCopyContext && activeMode === 'chart' && (
          <button
            type="button"
            onClick={onCopyContext}
            className="btn-ghost"
            style={{
              padding: '4px 10px',
              color: contextCopied ? 'var(--lu)' : 'var(--tx-2)',
              borderColor: contextCopied ? 'rgba(42,110,73,0.32)' : 'var(--bdr-med)',
              background: contextCopied ? 'rgba(42,110,73,0.07)' : 'var(--surface)',
            }}
          >
            <span>{contextCopied ? '已复制 ✓' : '复制命盘'}</span>
          </button>
        )}
        {onExport && activeMode === 'chart' && (
          <button type="button" onClick={onExport} className="btn-ghost topbar-print-btn" style={{ padding: '4px 10px' }}>
            打印
          </button>
        )}
        {onNewChart && (
          <button
            type="button"
            onClick={onNewChart}
            className="btn-primary"
            style={{ padding: '5px 11px', fontSize: '12px' }}
          >
            + 新盘
          </button>
        )}
      </div>
    </header>
  );
}
