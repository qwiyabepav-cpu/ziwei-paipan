'use client';
import { useState, useEffect, useRef } from 'react';
import BirthForm, { type BirthFormState } from '@/components/BirthForm';
import TopBar, { type TimeView } from '@/components/chart/TopBar';
import ChartBoard from '@/components/chart/ChartBoard';
import InsightPanel, { type FocusState } from '@/components/insight/InsightPanel';
import LibraryPanel from '@/components/library/LibraryPanel';
import SyncSettingsModal from '@/components/sync/SyncSettingsModal';
import TaijiIcon from '@/components/ui/TaijiIcon';
import type { BirthInfo, ZiweiChart, Star, Palace } from '@/lib/ziwei/types';
import type { Pattern } from '@/lib/ziwei/patterns';
import { assertValidSolarDate, generateChart } from '@/lib/ziwei/algorithm';
import { buildChartContext } from '@/lib/ziwei/context';
import { buildSancaiContext, type SancaiInput } from '@/lib/ziwei/sancai';
import { buildProfileChartKey } from '@/lib/sync/types';
import { clockHourToBranch, getTodaySolarDateString } from '@/lib/ziwei/transit';
import { formToSearchParams, searchParamsToForm, formToBirthInfo } from '@/lib/ziwei/share';
import { historyDedupKey, useHistory } from '@/lib/ziwei/history';
import { SyncProvider, useSyncEngine, type SyncStatus } from '@/lib/client/sync';

function copyTextFallback(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  const el = document.createElement('textarea');
  el.value = text;
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  document.execCommand('copy');
  document.body.removeChild(el);
  return Promise.resolve();
}

const SIDEBAR_SYNC_COPY: Record<SyncStatus, { text: string; dotClass: string }> = {
  online: { text: '三端加密同步中', dotClass: 'dot-online' },
  syncing: { text: '正在增量同步…', dotClass: 'dot-syncing' },
  offline: { text: '离线模式 · 本地已保存', dotClass: 'dot-offline' },
  unpaired: { text: '未配对 · 点击连接主机', dotClass: 'dot-unpaired' },
  error: { text: '同步异常 · 点击排查', dotClass: 'dot-error' },
};

function computeOfflineChart(info: BirthInfo): ZiweiChart {
  const { year, month, day, hour, gender, isLateZi } = info;
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    gender === undefined
  ) {
    throw new Error('请提供完整的出生信息');
  }
  try {
    assertValidSolarDate(year, month, day);
  } catch {
    throw new Error('公历日期无效，请检查日期及当月实际天数');
  }
  if (year < 1900 || year > 2050) {
    throw new Error('出生年份需在1900-2050之间');
  }
  if (!Number.isInteger(hour) || hour < 0 || hour > 11) {
    throw new Error('时辰无效');
  }
  if (isLateZi !== undefined && typeof isLateZi !== 'boolean') {
    throw new Error('晚子时标记无效');
  }
  if (gender !== 'male' && gender !== 'female') {
    throw new Error('性别无效');
  }
  return generateChart(info);
}

function ZiweiWorkspaceInner() {
  const sync = useSyncEngine();
  const [chart, setChart] = useState<ZiweiChart | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [savedForm, setSavedForm] = useState<BirthFormState | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [showNewForm, setShowNewForm] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [contextCopied, setContextCopied] = useState(false);

  const [workspaceMode, setWorkspaceMode] = useState<'chart' | 'library'>('chart');
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  const [view, setView] = useState<TimeView>('mingpan');
  const [liunianYear, setLiunianYear] = useState(() => new Date().getFullYear());
  const [liuyueMonth, setLiuyueMonth] = useState(() => new Date().getMonth() + 1);
  const [liuriDate, setLiuriDate] = useState(() => getTodaySolarDateString());
  const [liushiHour, setLiushiHour] = useState(() => clockHourToBranch(new Date().getHours()));
  const [focus, setFocus] = useState<FocusState | null>(null);
  const [sancai, setSancai] = useState<SancaiInput>({});
  const [mobileTab, setMobileTab] = useState<'board' | 'insight'>('board');

  const isMobileViewport = () => typeof window !== 'undefined' && window.innerWidth <= 820;

  const { history, save: saveHistory, remove: removeHistory } = useHistory();
  const hasUrlChartRef = useRef(false);
  const autoLoadedHistoryRef = useRef(false);

  // 窄屏初始收起侧栏，避免遮挡主工作区
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1120) {
      setSidebarOpen(false);
    }
  }, []);

  // 本地确定性排盘：100% 离线零延迟，与原 /api/generate 校验与口径完全一致
  const handleSubmit = (info: BirthInfo) => {
    setLoading(true);
    setError('');
    try {
      const data = computeOfflineChart(info);
      setChart(data);
      setFocus(null);
      setView('mingpan');
      setShowNewForm(false);
      setWorkspaceMode('chart');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '生成失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  // URL 参数自动起盘
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const formData = searchParamsToForm(params);
    if (!formData?.year) return;
    hasUrlChartRef.current = true;
    const fullForm: BirthFormState = {
      name: '',
      year: '',
      month: '',
      day: '',
      clockHour: '8',
      clockMinute: '0',
      unknownTime: false,
      province: '',
      city: '',
      longitude: 120,
      trueSolar: false,
      gender: 'male',
      ...formData,
    };
    setSavedForm(fullForm);
    setFormKey(k => k + 1);
    handleSubmit(formToBirthInfo(fullForm));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 无 URL 参数时，等待 IndexedDB 加载完成后自动加载最近一次保存的命盘
  useEffect(() => {
    if (!sync.ready) return;
    if (hasUrlChartRef.current || autoLoadedHistoryRef.current) return;
    if (history.length === 0 || chart || showNewForm) return;
    autoLoadedHistoryRef.current = true;
    const latest = history[0].form;
    setSavedForm(latest);
    setFormKey(k => k + 1);
    handleSubmit(formToBirthInfo(latest));
  }, [sync.ready, history, chart, showNewForm]); // eslint-disable-line react-hooks/exhaustive-deps

  const syncUrlParams = (form: BirthFormState) => {
    if (typeof window === 'undefined') return;
    const params = formToSearchParams(form);
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
  };

  const handleLoadHistory = (form: BirthFormState) => {
    setSavedForm(form);
    setFormKey(k => k + 1);
    syncUrlParams(form);
    handleSubmit(formToBirthInfo(form));
    setMobileTab('board');
    if (typeof window !== 'undefined' && window.innerWidth < 1120) {
      setSidebarOpen(false);
    }
  };

  const handleStartNew = () => {
    setError('');
    setSavedForm(null);
    setFormKey(k => k + 1);
    setShowNewForm(true);
    setWorkspaceMode('chart');
    setMobileTab('board');
    if (typeof window !== 'undefined' && window.innerWidth < 1120) {
      setSidebarOpen(false);
    }
  };

  const handleCopyContext = () => {
    if (!chart) return;
    const baseText = buildChartContext(chart, { view, liunianYear, liuyueMonth, liuriDate, liushiHour });
    const sancaiText = buildSancaiContext(chart, sancai);
    const text = sancaiText ? `${baseText}\n\n${sancaiText}` : baseText;
    copyTextFallback(text)
      .then(() => {
        setContextCopied(true);
        setTimeout(() => setContextCopied(false), 2000);
      })
      .catch(() => {});
  };

  // 命盘交互回调
  const handleStarClick = (star: Star, palace: Palace) => {
    setFocus({ type: 'star', label: `${star.name} · ${palace.name}`, star, palace });
    if (isMobileViewport()) setMobileTab('insight');
  };

  const handlePalaceClick = (palace: Palace) => {
    setFocus({ type: 'palace', label: palace.name, palace });
  };

  const handleSiHuaBadgeClick = (starName: string, siHua: string) => {
    const palace = chart?.palaces.find(p => p.stars.some(s => s.name === starName));
    const star = palace?.stars.find(s => s.name === starName);
    setFocus({ type: 'sihua', label: `${starName} 化${siHua}`, starName, star, palace, siHua });
    if (isMobileViewport()) setMobileTab('insight');
  };

  const handlePatternClick = (pattern: Pattern) => {
    setFocus({ type: 'pattern', label: pattern.name, pattern });
    if (isMobileViewport()) setMobileTab('insight');
  };

  const activeHistoryKey = savedForm ? historyDedupKey(savedForm) : '';
  const chartKey = chart ? buildProfileChartKey(chart) : 'empty';

  useEffect(() => {
    if (chartKey === 'empty') {
      setSancai({});
      return;
    }
    let cancelled = false;
    void sync.getSancai(chartKey).then(loaded => {
      if (!cancelled) {
        setSancai(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [chartKey, sync, sync.dataRevision]);

  const handleSancaiChange = (next: SancaiInput) => {
    setSancai(next);
    if (chartKey === 'empty') return;
    void sync.saveSancai(chartKey, next);
  };

  const showingForm = !chart || showNewForm;
  const sidebarSync = SIDEBAR_SYNC_COPY[sync.status];

  return (
    <div className="studio-shell">
      {sidebarOpen && (
        <div
          className="mobile-sidebar-backdrop no-print"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      {/* 左侧个人命盘卷宗栏 */}
      <aside className={`studio-sidebar no-print ${sidebarOpen ? '' : 'collapsed'}`}>
        {/* 品牌头 */}
        <div
          style={{
            padding: '12px 14px',
            borderBottom: '1px solid var(--bdr)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <TaijiIcon size={20} ring style={{ color: 'var(--tx-0)' }} />
            <span
              style={{
                fontFamily: 'var(--font-serif)',
                fontSize: '15px',
                fontWeight: 700,
                color: 'var(--tx-0)',
                letterSpacing: '0.08em',
              }}
            >
              紫微斗数
            </span>
          </div>
          <span
            style={{
              fontSize: '9px',
              fontWeight: 700,
              color: 'var(--seal)',
              border: '1px solid rgba(166,52,41,0.34)',
              background: 'rgba(166,52,41,0.06)',
              padding: '1px 5px',
              borderRadius: '2px',
              letterSpacing: '0.04em',
            }}
          >
            天机道
          </span>
        </div>

        {/* 新建排盘 + 典籍模式入口 */}
        <div style={{ padding: '12px 12px 8px', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <button
            type="button"
            onClick={handleStartNew}
            className="btn-primary"
            style={{ width: '100%', padding: '8px 12px', fontSize: '12px' }}
          >
            + 新建排盘
          </button>
          <button
            type="button"
            onClick={() => {
              setWorkspaceMode(m => (m === 'library' ? 'chart' : 'library'));
              if (typeof window !== 'undefined' && window.innerWidth < 1120) {
                setSidebarOpen(false);
              }
            }}
            className="btn-ghost"
            style={{
              width: '100%',
              padding: '6px 10px',
              fontSize: '12px',
              justifyContent: 'space-between',
              color: workspaceMode === 'library' ? 'var(--ac-dim)' : 'var(--tx-1)',
              borderColor: workspaceMode === 'library' ? 'var(--ac-bdr)' : 'var(--bdr-med)',
              background: workspaceMode === 'library' ? 'var(--ac-bg)' : 'var(--surface)',
            }}
          >
            <span>典籍资料库</span>
            <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--tx-3)' }}>
              {sync.libraryDocs.length}
            </span>
          </button>
        </div>

        {/* 卷宗标题 */}
        <div
          style={{
            padding: '6px 14px',
            fontSize: '10px',
            color: 'var(--tx-3)',
            letterSpacing: '0.12em',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <span>命盘卷宗</span>
          <span style={{ fontFamily: 'var(--font-mono)' }}>{history.length}</span>
        </div>

        {/* 历史列表 */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 12px' }}>
          {history.length === 0 ? (
            <div style={{ padding: '18px 10px', fontSize: '11px', color: 'var(--tx-3)', textAlign: 'center', lineHeight: 1.6 }}>
              暂无本地命盘记录
              <br />
              排盘后会自动归档于此
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {history.map(entry => {
                const isActive =
                  workspaceMode === 'chart' &&
                  !showingForm &&
                  activeHistoryKey === historyDedupKey(entry.form);
                return (
                  <div
                    key={entry.id}
                    onClick={() => handleLoadHistory(entry.form)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: 'var(--r-sm)',
                      background: isActive ? 'var(--surface)' : 'transparent',
                      border: `1px solid ${isActive ? 'var(--ac-bdr)' : 'transparent'}`,
                      boxShadow: isActive ? 'var(--sh-xs)' : 'none',
                      cursor: 'pointer',
                      transition: 'all 0.14s',
                    }}
                    onMouseEnter={e => {
                      if (!isActive) (e.currentTarget as HTMLElement).style.background = 'var(--surface)';
                    }}
                    onMouseLeave={e => {
                      if (!isActive) (e.currentTarget as HTMLElement).style.background = 'transparent';
                    }}
                  >
                    <span
                      style={{
                        width: '3px',
                        height: '22px',
                        borderRadius: '2px',
                        background: isActive ? 'var(--ac)' : 'transparent',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '12px',
                          fontWeight: isActive ? 600 : 500,
                          color: isActive ? 'var(--tx-0)' : 'var(--tx-1)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {entry.form.name || `${entry.form.year}年${entry.form.month}月${entry.form.day}日`}
                      </div>
                      <div style={{ fontSize: '10px', color: 'var(--tx-3)', fontFamily: 'var(--font-mono)' }}>
                        {entry.form.year}.{entry.form.month.padStart(2, '0')}.{entry.form.day.padStart(2, '0')} ·{' '}
                        {entry.form.gender === 'male' ? '男' : '女'}
                      </div>
                    </div>
                    <button
                      type="button"
                      title="删除此档案"
                      onClick={e => {
                        e.stopPropagation();
                        removeHistory(entry.id);
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--tx-3)',
                        fontSize: '14px',
                        lineHeight: 1,
                        cursor: 'pointer',
                        padding: '2px 4px',
                        opacity: 0.55,
                        flexShrink: 0,
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部实时同步状态栏 */}
        <button
          type="button"
          onClick={() => setSyncModalOpen(true)}
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--bdr)',
            borderLeft: 'none',
            borderRight: 'none',
            borderBottom: 'none',
            background: 'transparent',
            textAlign: 'left',
            fontSize: '10.5px',
            color: 'var(--tx-2)',
            lineHeight: 1.5,
            flexShrink: 0,
            cursor: 'pointer',
            width: '100%',
          }}
          title="点击打开同步与配对中心"
        >
          <div style={{ color: 'var(--tx-3)', fontSize: '10px' }}>倪海夏《天纪·天机道》校准</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px', fontWeight: 500 }}>
            <span className={`sync-status-dot ${sidebarSync.dotClass}`} />
            <span>{sidebarSync.text}</span>
          </div>
        </button>
      </aside>

      {/* 主工作区 */}
      <main className="studio-main">
        {workspaceMode === 'library' ? (
          <>
            {chart && !showingForm ? (
              <TopBar
                chart={chart}
                view={view}
                liunianYear={liunianYear}
                liuyueMonth={liuyueMonth}
                liuriDate={liuriDate}
                liushiHour={liushiHour}
                onViewChange={v => {
                  setView(v);
                  setWorkspaceMode('chart');
                }}
                onYearChange={setLiunianYear}
                onMonthChange={setLiuyueMonth}
                onDateChange={setLiuriDate}
                onHourChange={setLiushiHour}
                sidebarOpen={sidebarOpen}
                onToggleSidebar={() => setSidebarOpen(o => !o)}
                onNewChart={handleStartNew}
                activeMode="library"
                onToggleLibrary={() => setWorkspaceMode('chart')}
                syncStatus={sync.status}
                onOpenSync={() => setSyncModalOpen(true)}
              />
            ) : (
              <header
                className="no-print"
                style={{
                  height: '46px',
                  padding: '0 14px',
                  background: 'var(--surface)',
                  borderBottom: '1px solid var(--bdr-med)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(o => !o)}
                    className="btn-ghost"
                    style={{ padding: '4px 9px', fontSize: '12px' }}
                  >
                    <span>{sidebarOpen ? '◧' : '☰'}</span>
                    <span>卷宗</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('chart')}
                    className="btn-ghost"
                    style={{ padding: '4px 10px', fontSize: '12px' }}
                  >
                    ← 返回起盘
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSyncModalOpen(true)}
                  className="btn-ghost sync-status-badge"
                  style={{ padding: '4px 9px' }}
                >
                  <span className={`sync-status-dot ${sidebarSync.dotClass}`} />
                  <span>同步中心</span>
                </button>
              </header>
            )}

            <div className="studio-library-container">
              <LibraryPanel
                onBackToChart={() => setWorkspaceMode('chart')}
                onOpenSync={() => setSyncModalOpen(true)}
              />
            </div>
          </>
        ) : showingForm ? (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto' }}>
            {/* 起盘页精简顶栏 */}
            <header
              className="no-print"
              style={{
                height: '46px',
                padding: '0 14px',
                background: 'var(--surface)',
                borderBottom: '1px solid var(--bdr-med)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexShrink: 0,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(o => !o)}
                  className="btn-ghost"
                  style={{ padding: '4px 9px', fontSize: '12px' }}
                >
                  <span>{sidebarOpen ? '◧' : '☰'}</span>
                  <span>卷宗</span>
                </button>
                <span style={{ fontFamily: 'var(--font-serif)', fontSize: '13px', fontWeight: 600, color: 'var(--tx-0)' }}>
                  起立命盘
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setWorkspaceMode('library')}
                  className="btn-ghost"
                  style={{ padding: '4px 10px' }}
                >
                  典籍
                </button>
                <button
                  type="button"
                  onClick={() => setSyncModalOpen(true)}
                  className="btn-ghost sync-status-badge"
                  style={{ padding: '4px 9px' }}
                >
                  <span className={`sync-status-dot ${sidebarSync.dotClass}`} />
                  <span className="topbar-sync-label">同步</span>
                </button>
                {chart && (
                  <button
                    type="button"
                    onClick={() => setShowNewForm(false)}
                    className="btn-ghost"
                    style={{ padding: '4px 10px' }}
                  >
                    返回当前命盘
                  </button>
                )}
              </div>
            </header>

            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '28px 16px 48px' }}>
              <div style={{ width: '100%', maxWidth: '460px' }}>
                <BirthForm
                  key={formKey}
                  onSubmit={handleSubmit}
                  loading={loading}
                  initialData={savedForm ?? undefined}
                  onFormSave={form => {
                    setSavedForm(form);
                    saveHistory(form);
                    syncUrlParams(form);
                  }}
                />
                {error && (
                  <div
                    style={{
                      marginTop: '12px',
                      padding: '10px 14px',
                      background: 'rgba(166,52,41,0.06)',
                      border: '1px solid rgba(166,52,41,0.24)',
                      borderRadius: 'var(--r-sm)',
                      fontSize: '12px',
                      color: 'var(--ji)',
                      textAlign: 'center',
                    }}
                  >
                    {error}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            <TopBar
              chart={chart}
              view={view}
              liunianYear={liunianYear}
              liuyueMonth={liuyueMonth}
              liuriDate={liuriDate}
              liushiHour={liushiHour}
              onViewChange={setView}
              onYearChange={setLiunianYear}
              onMonthChange={setLiuyueMonth}
              onDateChange={setLiuriDate}
              onHourChange={setLiushiHour}
              sidebarOpen={sidebarOpen}
              onToggleSidebar={() => setSidebarOpen(o => !o)}
              onCopyContext={handleCopyContext}
              contextCopied={contextCopied}
              onExport={() => window.print()}
              onNewChart={handleStartNew}
              activeMode={workspaceMode}
              onToggleLibrary={() => setWorkspaceMode(m => (m === 'library' ? 'chart' : 'library'))}
              syncStatus={sync.status}
              onOpenSync={() => setSyncModalOpen(true)}
            />

            <div className="studio-workspace-grid">
              <div className={`studio-board-pane ${mobileTab !== 'board' ? 'mobile-pane-hidden' : ''}`}>
                <ChartBoard
                  key={chartKey}
                  chart={chart}
                  view={view}
                  liunianYear={liunianYear}
                  liuyueMonth={liuyueMonth}
                  liuriDate={liuriDate}
                  liushiHour={liushiHour}
                  onStarClick={handleStarClick}
                  onPalaceClick={handlePalaceClick}
                  onSiHuaBadgeClick={handleSiHuaBadgeClick}
                  onPatternClick={handlePatternClick}
                />
              </div>

              <div className={`studio-insight-pane no-print ${mobileTab !== 'insight' ? 'mobile-pane-hidden' : ''}`}>
                <InsightPanel
                  key={chartKey}
                  chart={chart}
                  history={history}
                  view={view}
                  liunianYear={liunianYear}
                  liuyueMonth={liuyueMonth}
                  liuriDate={liuriDate}
                  liushiHour={liushiHour}
                  focus={focus}
                  onClearFocus={() => setFocus(null)}
                  sancai={sancai}
                  onSancaiChange={handleSancaiChange}
                  onOpenSync={() => setSyncModalOpen(true)}
                />
              </div>
            </div>

            {mobileTab === 'board' && focus?.type === 'palace' && (
              <button
                type="button"
                className="mobile-focus-banner no-print"
                onClick={() => setMobileTab('insight')}
              >
                <span>已选中【{focus.label}】</span>
                <span style={{ color: 'var(--ac)', fontWeight: 600 }}>点此看 AI 解盘 →</span>
              </button>
            )}
          </>
        )}

        {/* 移动端离线提醒条与四栏底部导航（排盘/典籍/解盘统一可见） */}
        {(!showingForm || workspaceMode === 'library') && (
          <>
            {(sync.status === 'offline' || sync.status === 'unpaired' || sync.status === 'error') && (
              <button
                type="button"
                className="mobile-offline-pill no-print"
                onClick={() => setSyncModalOpen(true)}
              >
                <span className={`sync-status-dot ${sidebarSync.dotClass}`} />
                <span>{sync.status === 'unpaired' ? '未连接主机 · 点此扫码配对' : '离线运行中 · 本地读写正常'}</span>
              </button>
            )}

            <nav className="mobile-bottom-nav no-print" aria-label="移动端主导航">
              <button
                type="button"
                className={`mobile-bottom-nav-btn ${workspaceMode === 'chart' && mobileTab === 'board' && !sidebarOpen ? 'active' : ''}`}
                onClick={() => {
                  setSidebarOpen(false);
                  setWorkspaceMode('chart');
                  setMobileTab('board');
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M2 6H14M2 10H14M6 2V14M10 2V14" stroke="currentColor" strokeWidth="1.1" opacity="0.65" />
                </svg>
                <span>命盘</span>
              </button>

              <button
                type="button"
                className={`mobile-bottom-nav-btn ${workspaceMode === 'chart' && mobileTab === 'insight' && !sidebarOpen ? 'active' : ''}`}
                onClick={() => {
                  setSidebarOpen(false);
                  setWorkspaceMode('chart');
                  setMobileTab('insight');
                }}
              >
                <TaijiIcon size={16} />
                <span>AI 解盘</span>
                {focus && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: '7px',
                      right: 'calc(50% - 16px)',
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: 'var(--ac)',
                    }}
                  />
                )}
              </button>

              <button
                type="button"
                className={`mobile-bottom-nav-btn ${workspaceMode === 'library' && !sidebarOpen ? 'active' : ''}`}
                onClick={() => {
                  setSidebarOpen(false);
                  setWorkspaceMode('library');
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M3 2.8C3 2.36 3.36 2 3.8 2H12.2C12.64 2 13 2.36 13 2.8V13.4C13 13.73 12.73 14 12.4 14H4.2C3.54 14 3 13.46 3 12.8V2.8Z" stroke="currentColor" strokeWidth="1.35" />
                  <path d="M5.5 5.2H10.5M5.5 8H10.5M5.5 10.8H8.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
                <span>典籍</span>
              </button>

              <button
                type="button"
                className={`mobile-bottom-nav-btn ${sidebarOpen ? 'active' : ''}`}
                onClick={() => setSidebarOpen(o => !o)}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M3 4H13M3 8H13M3 12H9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <span>卷宗</span>
              </button>
            </nav>
          </>
        )}
      </main>

      <SyncSettingsModal open={syncModalOpen} onClose={() => setSyncModalOpen(false)} />
    </div>
  );
}

export default function ZiweiWorkspace() {
  return (
    <SyncProvider>
      <ZiweiWorkspaceInner />
    </SyncProvider>
  );
}
