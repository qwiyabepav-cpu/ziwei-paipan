import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';

interface BirthInfo {
  year: number;
  month: number;
  day: number;
  hour: number;
  isLateZi?: boolean;
  gender: 'male' | 'female';
  name?: string;
}

interface Star {
  name: string;
  type: 'major' | 'minor' | 'lucky' | 'sha';
  siHua?: '禄' | '权' | '科' | '忌';
  brightness?: 'bright' | 'normal' | 'dim';
  brightnessRaw?: '庙' | '旺' | '平' | '闲' | '陷' | '地';
}

interface Palace {
  branch: number;
  stem: number;
  name: string;
  stars: Star[];
  daXianAge?: [number, number];
  changSheng?: string;
  isCurrentDaXian?: boolean;
  isMingGong?: boolean;
  isShenGong?: boolean;
}

interface DaXian {
  startAge: number;
  endAge: number;
  palaceBranch: number;
  palaceName: string;
}

interface ZiweiChart {
  birthInfo: BirthInfo;
  lunarInfo: {
    lunarYear: number;
    lunarMonth: number;
    lunarDay: number;
    yearStem: number;
    yearBranch: number;
    isLeapMonth: boolean;
  };
  mingGongBranch: number;
  shenGongBranch: number;
  wuxingJuName: string;
  palaces: Palace[];
  daXians: DaXian[];
  currentAge: number;
  currentDaXianIndex: number;
}

interface TransitInfo {
  view: TimeView;
  solarDate: string;
  lunarYear: number;
  lunarMonth: number;
  isLeapMonth: boolean;
  lunarDateLabel: string;
  yearStem: number;
  yearBranch: number;
  dayStem: number;
  dayBranch: number;
  hourBranch: number;
  hourStem: number;
  annualDouJunBranch: number;
  liuNianBranch: number;
  liuYueBranch: number;
  liuRiBranch: number;
  liuShiBranch: number;
}

type TimeView = 'mingpan' | 'daxian' | 'liunian' | 'liuyue' | 'liuri' | 'liushi';

interface Pattern {
  name: string;
  level: 'excellent' | 'good' | 'neutral' | 'caution';
  description: string;
  palaces: string[];
  source?: string;
}

interface SavedProfile {
  id: string;
  name: string;
  birthInfo: BirthInfo;
  updatedAt: string;
}

interface ChartPayload {
  chart: ZiweiChart;
  transit: TransitInfo;
  patterns: Pattern[];
  diagnosisSummary: {
    text: string;
    clampings: Array<{ palaceName: string; palaceBranch: number; palaceLabel: string; flankName: string; polarity: 'lucky' | 'sha'; detail: string }>;
    sihuaOverlays: Array<{ palaceName: string; palaceBranch: number; kind: string; title: string; detail: string }>;
    daXianTimeline: Array<{ startAge: number; endAge: number; palaceName: string; palaceBranch: number; ganzhi: string; score: number; verdict: string; reasons: string[]; isCurrent: boolean }>;
    personaContrast: { outerMask: string; innerCore: string; tearPoint: string };
    calibrationClues: string[];
    hardJudgments: Array<{ tag: string; severity: string; verdict: string }>;
  };
  starSystems: Array<{ name: string; polarity: string; palaceName: string; palaceBranch: number; ganzhi: string; borrowed: boolean; verdict: string; actionHint: string; source: string }>;
  atomicRules: Array<{ id: string; title: string; verdict: string; quote: string; source: string; tier: string }>;
  viewState: {
    view: TimeView;
    liunianYear: number;
    liuyueMonth: number;
    liuriDate: string;
    liushiHour: number;
  };
  savedProfiles: SavedProfile[];
  activeProfileId?: string | null;
  isDefaultSample: boolean;
}

interface FocusItem {
  kind: 'palace' | 'star' | 'sihua' | 'pattern';
  title: string;
  subtitle: string;
  contextText: string;
  askPrompt: string;
  branch?: number;
}

const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const LUNAR_MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];

const SI_HUA_TABLE: Record<number, [string, string, string, string]> = {
  0: ['廉贞', '破军', '武曲', '太阳'],
  1: ['天机', '天梁', '紫微', '太阴'],
  2: ['天同', '天机', '文昌', '廉贞'],
  3: ['太阴', '天同', '天机', '巨门'],
  4: ['贪狼', '太阴', '右弼', '天机'],
  5: ['武曲', '贪狼', '天梁', '文曲'],
  6: ['太阳', '武曲', '太阴', '天同'],
  7: ['巨门', '太阳', '文曲', '文昌'],
  8: ['天梁', '紫微', '左辅', '武曲'],
  9: ['破军', '巨门', '太阴', '贪狼'],
};

const BRANCH_GRID_POS: Record<number, [number, number]> = {
  5: [1, 1], 6: [1, 2], 7: [1, 3], 8: [1, 4],
  4: [2, 1],                       9: [2, 4],
  3: [3, 1],                      10: [3, 4],
  2: [4, 1], 1: [4, 2], 0: [4, 3], 11: [4, 4],
};

const BRANCH_SVG_POS: Record<number, [number, number]> = {
  5: [12.5, 12.5], 6: [37.5, 12.5], 7: [62.5, 12.5], 8: [87.5, 12.5],
  4: [12.5, 37.5],                                   9: [87.5, 37.5],
  3: [12.5, 62.5],                                  10: [87.5, 62.5],
  2: [12.5, 87.5], 1: [37.5, 87.5], 0: [62.5, 87.5], 11: [87.5, 87.5],
};

const RENDER_ORDER = [5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4];

const SIHUA_CLASS: Record<string, string> = {
  禄: 'sihua-lu',
  权: 'sihua-quan',
  科: 'sihua-ke',
  忌: 'sihua-ji',
};

const state: {
  payload: ChartPayload | null;
  selectedBranch: number | null;
  activeDiagTab: 'overview' | 'daxian' | 'rules';
  focus: FocusItem | null;
  palaceInspectionHtml: string;
} = {
  payload: null,
  selectedBranch: null,
  activeDiagTab: 'overview',
  focus: null,
  palaceInspectionHtml: '',
};

const app = new App({ name: '紫微宗师排盘', version: '1.0.0' }, {});

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

function showToast(msg: string) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  window.setTimeout(() => {
    el.classList.add('hidden');
  }, 3200);
}

function formatLunarMonth(month: number, isLeap: boolean): string {
  const label = LUNAR_MONTHS[(month - 1 + 12) % 12] ?? String(month);
  return `${isLeap ? '闰' : ''}${label}月`;
}

function getSanFang(branch: number): [number, number, number, number] {
  return [branch, (branch + 6) % 12, (branch + 4) % 12, (branch + 8) % 12];
}

function buildOverlayMap(payload: ChartPayload): { map: Record<string, string>; label?: string } {
  const { chart, transit, viewState } = payload;
  const view = viewState.view;
  let stem: number | undefined;
  let label: string | undefined;

  if (view === 'daxian') {
    const dx = chart.daXians[chart.currentDaXianIndex];
    const p = dx ? chart.palaces.find(x => x.branch === dx.palaceBranch) : undefined;
    stem = p?.stem;
    label = '限';
  } else if (view === 'liunian' || view === 'liuyue') {
    stem = transit.yearStem;
    label = '年';
  } else if (view === 'liuri') {
    stem = transit.dayStem;
    label = '日';
  } else if (view === 'liushi') {
    stem = transit.hourStem;
    label = '时';
  }

  if (stem === undefined || !SI_HUA_TABLE[stem]) return { map: {} };
  const s = SI_HUA_TABLE[stem];
  return {
    map: { [s[0]]: '禄', [s[1]]: '权', [s[2]]: '科', [s[3]]: '忌' },
    label,
  };
}

function getTransitBadges(payload: ChartPayload): Record<number, Array<{ label: string; cls: string }>> {
  const { transit, viewState } = payload;
  const view = viewState.view;
  const out: Record<number, Array<{ label: string; cls: string }>> = {};
  const push = (branch: number, label: string, cls: string) => {
    if (!out[branch]) out[branch] = [];
    out[branch].push({ label, cls });
  };

  if (view === 'liunian') {
    push(transit.liuNianBranch, '岁', 't-year');
    push(transit.annualDouJunBranch, '斗', 't-doujun');
  } else if (view === 'liuyue') {
    push(transit.liuNianBranch, '岁', 't-year');
    push(transit.annualDouJunBranch, '斗', 't-doujun');
    push(transit.liuYueBranch, '月', 't-month');
  } else if (view === 'liuri') {
    push(transit.liuYueBranch, '月', 't-month');
    push(transit.liuRiBranch, '日', 't-day');
  } else if (view === 'liushi') {
    push(transit.liuRiBranch, '日', 't-day');
    push(transit.liuShiBranch, '时', 't-hour');
  }
  return out;
}

function getTransitFocusBranch(payload: ChartPayload): number | null {
  const { transit, viewState } = payload;
  switch (viewState.view) {
    case 'liunian': return transit.liuNianBranch;
    case 'liuyue': return transit.liuYueBranch;
    case 'liuri': return transit.liuRiBranch;
    case 'liushi': return transit.liuShiBranch;
    default: return null;
  }
}

function renderAll() {
  const payload = state.payload;
  if (!payload) return;

  const { chart, transit, patterns, viewState, savedProfiles, isDefaultSample } = payload;
  const yinYang = chart.lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = chart.birthInfo.gender === 'male' ? '男' : '女';
  const b = chart.birthInfo;

  $('chart-subtitle').textContent = `${b.name || '命主'} · ${yinYang}${genderLabel} · ${b.year}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')} ${BRANCHES[b.hour]}时 · ${chart.wuxingJuName}`;
  $('profile-count-badge').textContent = String(savedProfiles.length);
  const formOpen = !$('drawer-form').classList.contains('hidden');
  $('sample-banner').classList.toggle('hidden', !isDefaultSample || formOpen);

  syncFormInputs(b, viewState);
  renderProfiles(savedProfiles, payload.activeProfileId ?? undefined);
  renderViewControls(viewState);
  renderBoard(payload);
  renderPatterns(patterns);
  renderDiagnosis(payload);
}

function syncFormInputs(b: BirthInfo, viewState: ChartPayload['viewState']) {
  (document.getElementById('inp-name') as HTMLInputElement).value = b.name ?? '';
  (document.getElementById('inp-gender') as HTMLSelectElement).value = b.gender;
  (document.getElementById('inp-year') as HTMLInputElement).value = String(b.year);
  (document.getElementById('inp-month') as HTMLInputElement).value = String(b.month);
  (document.getElementById('inp-day') as HTMLInputElement).value = String(b.day);
  (document.getElementById('inp-hour') as HTMLSelectElement).value = String(b.hour);
  (document.getElementById('inp-latezi') as HTMLInputElement).checked = Boolean(b.isLateZi);

  (document.getElementById('inp-liunian-year') as HTMLInputElement).value = String(viewState.liunianYear);
  (document.getElementById('inp-liuyue-month') as HTMLSelectElement).value = String(viewState.liuyueMonth);
  (document.getElementById('inp-liuri-date') as HTMLInputElement).value = viewState.liuriDate;
  (document.getElementById('inp-liushi-hour') as HTMLSelectElement).value = String(viewState.liushiHour);
}

function renderViewControls(viewState: ChartPayload['viewState']) {
  document.querySelectorAll<HTMLButtonElement>('#view-tabs .view-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === viewState.view);
  });

  const needsTransit = viewState.view === 'liunian' || viewState.view === 'liuyue' || viewState.view === 'liuri' || viewState.view === 'liushi';
  $('transit-controls').classList.toggle('hidden', !needsTransit);
  $('wrap-liunian-year').classList.toggle('hidden', !(viewState.view === 'liunian' || viewState.view === 'liuyue'));
  $('wrap-liuyue-month').classList.toggle('hidden', viewState.view !== 'liuyue');
  $('wrap-liuri-date').classList.toggle('hidden', !(viewState.view === 'liuri' || viewState.view === 'liushi'));
  $('wrap-liushi-hour').classList.toggle('hidden', viewState.view !== 'liushi');
}

function renderProfiles(profiles: SavedProfile[], activeId?: string) {
  const container = $('profiles-list');
  if (profiles.length === 0) {
    container.innerHTML = '<div class="profile-meta">暂无本地存档。填写生辰后点击「保存至档案」即可持久化记录。</div>';
    return;
  }
  container.innerHTML = profiles
    .map(p => {
      const b = p.birthInfo;
      const isAct = p.id === activeId;
      return `
        <div class="profile-item ${isAct ? 'active' : ''}">
          <div>
            <div><strong>${esc(p.name)}</strong> ${isAct ? '<span class="badge-mini">当前</span>' : ''}</div>
            <div class="profile-meta">${b.year}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')} ${BRANCHES[b.hour]}时${b.isLateZi ? '(晚子)' : ''} · ${b.gender === 'male' ? '男' : '女'}</div>
          </div>
          <div class="profile-btns">
            <button type="button" class="btn-mini" data-load-profile="${esc(p.id)}">载入</button>
            <button type="button" class="btn-secondary" data-del-profile="${esc(p.id)}">删</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderBoard(payload: ChartPayload) {
  const { chart, transit, viewState } = payload;
  const grid = $('palace-grid');
  const palaceMap = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));
  const { map: overlayMap, label: overlayLabel } = buildOverlayMap(payload);
  const transitBadges = getTransitBadges(payload);
  const transitFocusBranch = getTransitFocusBranch(payload);
  const sanFang = state.selectedBranch !== null ? getSanFang(state.selectedBranch) : null;
  const sanFangSet = sanFang ? new Set(sanFang) : null;

  const cellsHtml = RENDER_ORDER.map(branch => {
    const p = palaceMap.get(branch);
    if (!p) return '';
    const [row, col] = BRANCH_GRID_POS[branch];
    const isSel = state.selectedBranch === branch;
    const isSf = Boolean(sanFangSet?.has(branch) && !isSel);
    const isTf = transitFocusBranch === branch;
    const classes = [
      'palace-cell',
      p.isMingGong ? 'is-ming' : '',
      p.isCurrentDaXian ? 'is-daxian' : '',
      isTf ? 'is-transit-focus' : '',
      isSf ? 'is-sanfang' : '',
      isSel ? 'is-selected' : '',
    ].filter(Boolean).join(' ');

    const majors = p.stars.filter(s => s.type === 'major');
    const luckies = p.stars.filter(s => s.type === 'lucky');
    const shas = p.stars.filter(s => s.type === 'sha');
    const minors = p.stars.filter(s => s.type === 'minor');

    const majorsHtml = majors.length === 0
      ? '<span class="empty-tag">空宫</span>'
      : majors.map(s => {
          const ov = overlayMap[s.name];
          const bTier = s.brightness === 'bright' ? 'tier-bright' : s.brightness === 'dim' ? 'tier-dim' : 'tier-norm';
          return `
            <div class="star-row">
              <button type="button" class="major-btn ${s.brightness ?? 'normal'}" data-star="${esc(s.name)}" data-branch="${branch}">${esc(s.name)}</button>
              ${s.brightnessRaw ? `<span class="bright-tag ${bTier}">${esc(s.brightnessRaw)}</span>` : ''}
              ${s.siHua ? `<button type="button" class="sihua-badge ${SIHUA_CLASS[s.siHua] ?? ''}" data-sihua="${esc(s.siHua)}" data-star="${esc(s.name)}" data-branch="${branch}">${esc(s.siHua)}</button>` : ''}
              ${ov ? `<button type="button" class="sihua-badge overlay ${SIHUA_CLASS[ov] ?? ''}" data-sihua="${esc(ov)}" data-star="${esc(s.name)}" data-branch="${branch}" data-overlay="${esc(overlayLabel ?? '')}">${esc(overlayLabel ?? '')}${esc(ov)}</button>` : ''}
            </div>
          `;
        }).join('');

    const luckiesHtml = luckies.length > 0
      ? `<div class="stars-aux">${luckies.map(s => {
          const ov = overlayMap[s.name];
          return `<span class="aux-lucky">${esc(s.name)}${s.brightnessRaw ? `<small>${esc(s.brightnessRaw)}</small>` : ''}${s.siHua ? `<button type="button" class="sihua-badge ${SIHUA_CLASS[s.siHua] ?? ''}" data-sihua="${esc(s.siHua)}" data-star="${esc(s.name)}" data-branch="${branch}">${esc(s.siHua)}</button>` : ''}${ov ? `<button type="button" class="sihua-badge overlay ${SIHUA_CLASS[ov] ?? ''}" data-sihua="${esc(ov)}" data-star="${esc(s.name)}" data-branch="${branch}">${esc(overlayLabel ?? '')}${esc(ov)}</button>` : ''}</span>`;
        }).join('')}</div>`
      : '';

    const shasHtml = shas.length > 0
      ? `<div class="stars-aux">${shas.map(s => `<span class="aux-sha">${esc(s.name)}${s.brightnessRaw ? `<small>${esc(s.brightnessRaw)}</small>` : ''}</span>`).join('')}</div>`
      : '';

    const minorsHtml = minors.length > 0
      ? `<div class="stars-minor">${minors.map(s => `<span class="aux-minor">${esc(s.name)}</span>`).join('')}</div>`
      : '';

    const tBadges = transitBadges[branch] ?? [];
    const tBadgesHtml = tBadges.length > 0
      ? `<span class="transit-badges">${tBadges.map(tb => `<span class="t-badge ${tb.cls}">${esc(tb.label)}</span>`).join('')}</span>`
      : '';

    return `
      <div class="${classes}" data-palace-branch="${branch}" style="grid-row:${row};grid-column:${col};">
        ${p.daXianAge ? `<div class="palace-daxian">${p.daXianAge[0]}–${p.daXianAge[1]}</div>` : ''}
        <div class="palace-head">
          <span class="palace-name ${p.isMingGong ? 'ming' : p.isShenGong ? 'shen' : ''}">${esc(p.name)}</span>
          ${p.isMingGong ? '<span class="tag-seal">命</span>' : ''}
          ${p.isShenGong ? '<span class="tag-shen">身</span>' : ''}
        </div>
        <div class="palace-sub">
          <span>${STEMS[p.stem]}${BRANCHES[p.branch]}${p.changSheng ? `·${esc(p.changSheng)}` : ''}</span>
          ${tBadgesHtml}
        </div>
        <div class="stars-major">${majorsHtml}</div>
        ${luckiesHtml}
        ${shasHtml}
        ${minorsHtml}
      </div>
    `;
  }).join('');

  const currentDx = chart.daXians[chart.currentDaXianIndex];
  const yinYang = chart.lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = chart.birthInfo.gender === 'male' ? '男' : '女';

  let transitCenterHtml = '';
  if (viewState.view === 'liunian') {
    transitCenterHtml = `<div class="center-transit">流年 ${transit.lunarYear}·${STEMS[transit.yearStem]}${BRANCHES[transit.yearBranch]} · 斗君${BRANCHES[transit.annualDouJunBranch]}</div>`;
  } else if (viewState.view === 'liuyue') {
    transitCenterHtml = `<div class="center-transit">${transit.lunarYear}·${formatLunarMonth(transit.lunarMonth, transit.isLeapMonth)} · 月@${BRANCHES[transit.liuYueBranch]}</div>`;
  } else if (viewState.view === 'liuri') {
    transitCenterHtml = `<div class="center-transit">${transit.lunarDateLabel} · ${STEMS[transit.dayStem]}${BRANCHES[transit.dayBranch]}日 · 日@${BRANCHES[transit.liuRiBranch]}</div>`;
  } else if (viewState.view === 'liushi') {
    transitCenterHtml = `<div class="center-transit">${transit.lunarDateLabel} ${BRANCHES[transit.hourBranch]}时 · 时@${BRANCHES[transit.liuShiBranch]}</div>`;
  }

  const centerHtml = `
    <div class="palace-center">
      <div class="center-watermark" aria-hidden="true">
        <svg width="110" height="110" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="10.5" stroke="currentColor" stroke-width="0.9" />
          <path d="M12 1.5A10.5 10.5 0 0 1 12 22.5a5.25 5.25 0 0 1 0-10.5 5.25 5.25 0 0 0 0-10.5Z" fill="currentColor" />
        </svg>
      </div>
      <div class="center-title">${chart.birthInfo.name ? `${esc(chart.birthInfo.name)} · 命盘` : '紫微斗数命盘'}</div>
      <div class="center-meta">${yinYang}${genderLabel} · ${STEMS[chart.lunarInfo.yearStem]}${BRANCHES[chart.lunarInfo.yearBranch]}年 · ${esc(chart.wuxingJuName)}</div>
      <div class="center-axes">
        <span>命宫 <strong style="color:var(--seal)">${BRANCHES[chart.mingGongBranch]}</strong></span>
        <span>|</span>
        <span>身宫 <strong style="color:var(--quan)">${BRANCHES[chart.shenGongBranch]}</strong></span>
      </div>
      ${
        currentDx
          ? `<div class="center-box"><div>虚岁 ${chart.currentAge} · 当前大限</div><strong>${currentDx.startAge}–${currentDx.endAge}岁 · ${esc(currentDx.palaceName)}</strong></div>`
          : `<div class="center-meta">童限未起运 · 首限 ${chart.daXians[0]?.startAge ?? '?'} 岁起</div>`
      }
      ${transitCenterHtml}
      <div class="center-meta center-lunar">
        农历 ${chart.lunarInfo.lunarYear}年${chart.lunarInfo.isLeapMonth ? '闰' : ''}${chart.lunarInfo.lunarMonth}月${chart.lunarInfo.lunarDay}日 · ${BRANCHES[chart.birthInfo.hour]}时${chart.birthInfo.isLateZi ? '(晚子)' : ''}
      </div>
    </div>
  `;

  let svgHtml = '';
  if (sanFang) {
    const [b0, b1, b2, b3] = sanFang;
    const p0 = BRANCH_SVG_POS[b0];
    const p1 = BRANCH_SVG_POS[b1];
    const p2 = BRANCH_SVG_POS[b2];
    const p3 = BRANCH_SVG_POS[b3];
    const stroke = 'rgba(34, 80, 140, 0.52)';
    svgHtml = `
      <div class="sanfang-svg-layer">
        <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
          <line x1="${p0[0]}%" y1="${p0[1]}%" x2="${p1[0]}%" y2="${p1[1]}%" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="4,4" />
          <line x1="${p0[0]}%" y1="${p0[1]}%" x2="${p2[0]}%" y2="${p2[1]}%" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="4,4" />
          <line x1="${p2[0]}%" y1="${p2[1]}%" x2="${p3[0]}%" y2="${p3[1]}%" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="4,4" />
          <line x1="${p3[0]}%" y1="${p3[1]}%" x2="${p0[0]}%" y2="${p0[1]}%" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="4,4" />
          ${[p0, p1, p2, p3]
            .map((pt, idx) => `<circle cx="${pt[0]}%" cy="${pt[1]}%" r="3" fill="${idx === 0 ? 'rgba(34,80,140,0.9)' : 'rgba(34,80,140,0.45)'}" />`)
            .join('')}
        </svg>
      </div>
    `;
  }

  grid.innerHTML = cellsHtml + centerHtml + svgHtml;
}

function renderPatterns(patterns: Pattern[]) {
  const strip = $('patterns-strip');
  const list = $('patterns-list');
  if (patterns.length === 0) {
    strip.classList.add('hidden');
    return;
  }
  strip.classList.remove('hidden');
  list.innerHTML = patterns
    .map((p, idx) => {
      const cls = p.level === 'excellent' ? 'pat-excellent' : p.level === 'good' ? 'pat-good' : p.level === 'caution' ? 'pat-caution' : '';
      return `<button type="button" class="pat-btn ${cls}" data-pattern-idx="${idx}"><span>${esc(p.name)}</span><small>${esc(p.palaces[0] ?? '')}</small></button>`;
    })
    .join('');
}

function renderDiagnosis(payload: ChartPayload) {
  const card = $('diagnosis-card');
  card.classList.remove('hidden');
  document.querySelectorAll<HTMLButtonElement>('.diag-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === state.activeDiagTab);
  });

  const body = $('diagnosis-body');
  const diag = payload.diagnosisSummary;

  if (state.activeDiagTab === 'overview') {
    const overlaysHtml = diag.sihuaOverlays.length > 0
      ? diag.sihuaOverlays.map(o => `<li><strong>[${esc(o.kind)}·${esc(o.title)}]</strong> ${esc(o.detail)}</li>`).join('')
      : '<li>本命 / 当前大限 / 当前流年三层四化分散未叠冲</li>';
    const clampHtml = diag.clampings.length > 0
      ? diag.clampings.map(c => `<li><strong>[${c.polarity === 'sha' ? '凶夹' : '吉夹'}·${esc(c.flankName)}]</strong> ${esc(c.palaceLabel)}：${esc(c.detail)}</li>`).join('')
      : '<li>重点宫位未见显著双星夹拱</li>';

    body.innerHTML = `
      <div class="insp-block">
        <div class="insp-block-title">三层四化叠宫（本命 + 大限 + 流年）</div>
        <ul class="insp-list">${overlaysHtml}</ul>
      </div>
      <div class="insp-block">
        <div class="insp-block-title">邻宫夹拱</div>
        <ul class="insp-list">${clampHtml}</ul>
      </div>
      <div class="insp-block">
        <div class="insp-block-title">命迁面具 vs 福疾骨子反差</div>
        <div>外在面具：${esc(diag.personaContrast.outerMask)}</div>
        <div>内里执念：${esc(diag.personaContrast.innerCore)}</div>
        <div>撕裂点：${esc(diag.personaContrast.tearPoint)}</div>
      </div>
    `;
  } else if (state.activeDiagTab === 'daxian') {
    body.innerHTML = diag.daXianTimeline
      .map(d => {
        const vCls = d.verdict === '起势大攻' ? 'verdict-good' : d.verdict === '高危严防' ? 'verdict-warn' : 'verdict-mid';
        return `
          <div class="dx-row ${d.isCurrent ? 'is-cur' : ''}">
            <span><strong>${d.startAge}–${d.endAge}岁</strong> · ${esc(d.ganzhi)}${esc(d.palaceName)}${d.isCurrent ? ' (当前)' : ''}</span>
            <span class="${vCls}">${esc(d.verdict)} · ${d.score}分</span>
          </div>
        `;
      })
      .join('');
  } else {
    const sysHtml = payload.starSystems.length > 0
      ? payload.starSystems.slice(0, 8).map(s => `<li><strong>[${esc(s.name)}]</strong> ${esc(s.palaceName)}[${esc(s.ganzhi)}]：${esc(s.verdict)}（${esc(s.source)}）</li>`).join('')
      : '<li>三方未触及特例专条</li>';
    const atomHtml = payload.atomicRules.length > 0
      ? payload.atomicRules.slice(0, 6).map(r => `<li><strong>[${esc(r.source)}]</strong> ${esc(r.title)}：${esc(r.verdict)}</li>`).join('')
      : '<li>无额外原子规则条目</li>';
    body.innerHTML = `
      <div class="insp-block">
        <div class="insp-block-title">《天机道》星系专断</div>
        <ul class="insp-list">${sysHtml}</ul>
      </div>
      <div class="insp-block">
        <div class="insp-block-title">原典原子规则命中</div>
        <ul class="insp-list">${atomHtml}</ul>
      </div>
    `;
  }
}

async function syncHostFocus(focus: FocusItem) {
  state.focus = focus;
  const caps = app.getHostCapabilities();
  if (caps?.updateModelContext) {
    try {
      await app.updateModelContext({
        content: [{ type: 'text', text: focus.contextText }],
      });
    } catch {
      // Ignore host rejection on surfaces without context support
    }
  }
}

function showInspector(focus: FocusItem, initialBodyHtml: string) {
  $('inspector-card').classList.remove('hidden');
  $('inspector-title').textContent = focus.title;
  $('inspector-sub').textContent = focus.subtitle;
  $('inspector-body').innerHTML = initialBodyHtml;
}

async function handlePalaceClick(branch: number) {
  if (!state.payload) return;
  const isDeselect = state.selectedBranch === branch;
  state.selectedBranch = isDeselect ? null : branch;
  renderBoard(state.payload);

  if (isDeselect) {
    $('inspector-card').classList.add('hidden');
    return;
  }

  const palace = state.payload.chart.palaces.find(p => p.branch === branch);
  if (!palace) return;
  const ganzhi = `${STEMS[palace.stem]}${BRANCHES[palace.branch]}`;
  const majors = palace.stars.filter(s => s.type === 'major');
  const oppBranch = (branch + 6) % 12;
  const opp = state.payload.chart.palaces.find(p => p.branch === oppBranch);
  const borrowed = majors.length === 0 && opp ? opp.stars.filter(s => s.type === 'major') : [];

  const starSummary =
    majors.length > 0
      ? majors.map(s => `${s.name}(${s.brightnessRaw ?? ''})${s.siHua ? `[化${s.siHua}]` : ''}`).join('、')
      : `空宫（借对宫 ${opp?.name ?? ''}：${borrowed.map(s => s.name).join('、') || '无主星'}）`;

  const focus: FocusItem = {
    kind: 'palace',
    branch,
    title: `${palace.name} [${ganzhi}]`,
    subtitle: `主星：${starSummary}${palace.daXianAge ? ` · 大限 ${palace.daXianAge[0]}–${palace.daXianAge[1]}岁` : ''}`,
    contextText: `用户正在查看【${palace.name}[${ganzhi}]】，主星：${starSummary}，三方四正地支：${getSanFang(branch).map(b => BRANCHES[b]).join('、')}。`,
    askPrompt: `请结合当前命盘的三方四正、邻宫夹拱与三层四化叠宫，依《天纪·天机道》铁口直断【${palace.name}[${ganzhi}]】（${starSummary}），给出核心定性、避坑雷区与可执行破局行动。`,
  };

  showInspector(
    focus,
    `<div class="insp-block">正在加载「${esc(palace.name)}」三方四正、星系专条与原子规则…</div>`,
  );
  await syncHostFocus(focus);

  try {
    const res = await app.callServerTool({
      name: 'ziwei_chart_action',
      arguments: {
        action: 'inspectPalace',
        birth: state.payload.chart.birthInfo,
        viewState: state.payload.viewState,
        branch,
      },
    });
    const sc = (res.structuredContent ?? {}) as {
      inspection?: {
        zangFu: string;
        sanFangPalaces: Array<{ role: string; branchName: string; stemName: string; palaceName: string; stars: Star[]; borrowedMajors: Star[]; borrowedFrom: string | null }>;
        clampings: Array<{ flankName: string; polarity: string; detail: string }>;
        sihuaOverlays: Array<{ kind: string; title: string; detail: string }>;
        starSystems: Array<{ name: string; verdict: string; actionHint: string; source: string }>;
        atomicRules: Array<{ title: string; verdict: string; source: string }>;
        daXianRating: { startAge: number; endAge: number; verdict: string; score: number; reasons: string[] } | null;
      };
    };

    if (state.selectedBranch !== branch || !sc.inspection) return;
    const insp = sc.inspection;

    const sfHtml = insp.sanFangPalaces
      .map(sp => {
        const m = sp.stars.filter(s => s.type === 'major');
        const txt = m.length > 0
          ? m.map(s => `${s.name}${s.brightnessRaw ? `(${s.brightnessRaw})` : ''}${s.siHua ? `[化${s.siHua}]` : ''}`).join(' ')
          : `空宫${sp.borrowedMajors.length ? `(借${sp.borrowedFrom}: ${sp.borrowedMajors.map(s => s.name).join(' ')})` : ''}`;
        return `<li><strong>${esc(sp.role)} · ${esc(sp.palaceName)}[${esc(sp.stemName)}${esc(sp.branchName)}]</strong>：${esc(txt)}</li>`;
      })
      .join('');

    const clampHtml = insp.clampings.length > 0
      ? insp.clampings.map(c => `<li>${c.polarity === 'sha' ? '⚠' : '◎'} ${esc(c.flankName)}：${esc(c.detail)}</li>`).join('')
      : '<li>无明显双星夹拱</li>';

    const rulesHtml = [
      ...insp.starSystems.map(s => `<li><strong>[${esc(s.name)}]</strong> ${esc(s.verdict)} → ${esc(s.actionHint)}（${esc(s.source)}）</li>`),
      ...insp.atomicRules.map(r => `<li><strong>[${esc(r.source)}]</strong> ${esc(r.title)}：${esc(r.verdict)}</li>`),
    ].join('') || '<li>此宫未触发专项星系规则，按三方四正主星庙陷与四化论断。</li>';

    const dxHtml = insp.daXianRating
      ? `<div class="insp-block"><div class="insp-block-title">对应大限（${insp.daXianRating.startAge}–${insp.daXianRating.endAge}岁）</div><div>【${esc(insp.daXianRating.verdict)}】${insp.daXianRating.score}分 · ${esc(insp.daXianRating.reasons.join('、') || '平稳')}</div></div>`
      : '';

    $('inspector-body').innerHTML = `
      <div class="insp-block">
        <div class="insp-block-title">三方四正联动</div>
        <ul class="insp-list">${sfHtml}</ul>
      </div>
      <div class="insp-block">
        <div class="insp-block-title">夹宫与四化叠冲</div>
        <ul class="insp-list">${clampHtml}${insp.sihuaOverlays.map(o => `<li><strong>[${esc(o.kind)}]</strong> ${esc(o.detail)}</li>`).join('')}</ul>
      </div>
      ${dxHtml}
      <div class="insp-block">
        <div class="insp-block-title">星系与原典规则命中</div>
        <ul class="insp-list">${rulesHtml}</ul>
      </div>
      <div class="insp-block">
        <div class="insp-block-title">地支脏腑对应</div>
        <div>${esc(insp.zangFu)}</div>
      </div>
    `;
  } catch (err) {
    $('inspector-body').innerHTML = `<div class="insp-block">加载宫位详情失败：${esc(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

async function handleStarOrSiHuaClick(starName: string, branch: number, siHua?: string, overlayLabel?: string) {
  if (!state.payload) return;
  const palace = state.payload.chart.palaces.find(p => p.branch === branch);
  if (!palace) return;
  const star = palace.stars.find(s => s.name === starName);
  const ganzhi = `${STEMS[palace.stem]}${BRANCHES[palace.branch]}`;
  const label = siHua ? `${starName} · ${overlayLabel ? `${overlayLabel}化${siHua}` : `生年化${siHua}`}` : `${starName}${star?.brightnessRaw ? `(${star.brightnessRaw})` : ''}`;

  const matchingSystems = state.payload.starSystems.filter(
    s => s.palaceBranch === branch || s.name.includes(starName),
  );
  const focus: FocusItem = {
    kind: siHua ? 'sihua' : 'star',
    branch,
    title: `${label} @ ${palace.name}[${ganzhi}]`,
    subtitle: `点击「问 AI 精批此项」深度拆解此星曜与四化落宫影响`,
    contextText: `用户聚焦星曜/四化：${label}，落于 ${palace.name}[${ganzhi}]。`,
    askPrompt: `请针对命盘中落在【${palace.name}[${ganzhi}]】的「${label}」做专项精批：讲清吉凶比重、三方四正联动影响、具体避坑场景与可执行建议。`,
  };

  const sysHtml = matchingSystems.length > 0
    ? matchingSystems.map(s => `<li><strong>[${esc(s.name)}]</strong> ${esc(s.verdict)}（${esc(s.source)}）</li>`).join('')
    : `<li>当前聚焦：${esc(label)} 坐守 ${esc(palace.name)}[${esc(ganzhi)}]</li>`;

  showInspector(focus, `<div class="insp-block"><div class="insp-block-title">星曜聚焦</div><ul class="insp-list">${sysHtml}</ul></div>`);
  await syncHostFocus(focus);
}

async function handlePatternClick(idx: number) {
  if (!state.payload) return;
  const pat = state.payload.patterns[idx];
  if (!pat) return;
  const focus: FocusItem = {
    kind: 'pattern',
    title: `格局：${pat.name}`,
    subtitle: `涉及宫位：${pat.palaces.join('、')}`,
    contextText: `用户聚焦预检格局「${pat.name}」（涉及：${pat.palaces.join('、')}）：${pat.description}`,
    askPrompt: `请结合全盘吉煞庙陷与四化破格条件，专门拆解本命盘中的【${pat.name}】（${pat.palaces.join('、')}）是真成格、带瑕可用还是破格？具体会在哪一步大限兑现？`,
  };
  showInspector(
    focus,
    `<div class="insp-block"><div class="insp-block-title">格局判据与出处</div><div>${esc(pat.description)}</div>${pat.source ? `<div style="margin-top:4px;color:var(--tx-3)">出处：${esc(pat.source)}</div>` : ''}</div>`,
  );
  await syncHostFocus(focus);
}

async function callServerAction(args: Record<string, unknown>) {
  const res = await app.callServerTool({
    name: 'ziwei_chart_action',
    arguments: args,
  });
  if (res.isError) {
    const txt = res.content?.find(c => c.type === 'text');
    throw new Error(txt && 'text' in txt ? txt.text : '操作失败');
  }
  const sc = res.structuredContent as ChartPayload | undefined;
  if (sc && sc.chart) {
    state.payload = sc;
    renderAll();
  }
  return res;
}

function readBirthForm(): BirthInfo {
  const year = Number((document.getElementById('inp-year') as HTMLInputElement).value);
  const month = Number((document.getElementById('inp-month') as HTMLInputElement).value);
  const day = Number((document.getElementById('inp-day') as HTMLInputElement).value);
  const hour = Number((document.getElementById('inp-hour') as HTMLSelectElement).value);
  const gender = (document.getElementById('inp-gender') as HTMLSelectElement).value as 'male' | 'female';
  const isLateZi = (document.getElementById('inp-latezi') as HTMLInputElement).checked;
  const name = (document.getElementById('inp-name') as HTMLInputElement).value.trim();
  return { year, month, day, hour, gender, isLateZi, ...(name ? { name } : {}) };
}

function readViewState(overrideView?: TimeView) {
  const cur = state.payload?.viewState;
  return {
    view: overrideView ?? cur?.view ?? 'mingpan',
    liunianYear: Number((document.getElementById('inp-liunian-year') as HTMLInputElement).value) || cur?.liunianYear || new Date().getFullYear(),
    liuyueMonth: Number((document.getElementById('inp-liuyue-month') as HTMLSelectElement).value) || cur?.liuyueMonth || 1,
    liuriDate: (document.getElementById('inp-liuri-date') as HTMLInputElement).value || cur?.liuriDate,
    liushiHour: Number((document.getElementById('inp-liushi-hour') as HTMLSelectElement).value) || 0,
  };
}

function initStaticSelectOptions() {
  const monthSel = document.getElementById('inp-liuyue-month') as HTMLSelectElement;
  monthSel.innerHTML = LUNAR_MONTHS.map((m, i) => `<option value="${i + 1}">${m}月</option>`).join('');
  const hourSel = document.getElementById('inp-liushi-hour') as HTMLSelectElement;
  hourSel.innerHTML = BRANCHES.map((b, i) => `<option value="${i}">${b}时</option>`).join('');
}

function wireDomEvents() {
  const syncBannerForDrawer = () => {
    const isDefault = Boolean(state.payload?.isDefaultSample);
    const formOpen = !$('drawer-form').classList.contains('hidden');
    $('sample-banner').classList.toggle('hidden', !isDefault || formOpen);
  };

  const toggleDrawer = (id: string) => {
    ['drawer-form', 'drawer-infer', 'drawer-profiles'].forEach(d => {
      if (d !== id) $(d).classList.add('hidden');
    });
    $(id).classList.toggle('hidden');
    syncBannerForDrawer();
  };

  $('btn-toggle-scale').addEventListener('click', () => {
    const root = document.documentElement;
    const isLarge = root.dataset.scale === 'large';
    if (isLarge) {
      delete root.dataset.scale;
      $('btn-toggle-scale').textContent = '字号 · 标准';
      $('btn-toggle-scale').classList.remove('active');
    } else {
      root.dataset.scale = 'large';
      $('btn-toggle-scale').textContent = '字号 · 大字';
      $('btn-toggle-scale').classList.add('active');
    }
  });

  $('btn-toggle-form').addEventListener('click', () => toggleDrawer('drawer-form'));
  $('btn-open-form-inline').addEventListener('click', () => toggleDrawer('drawer-form'));
  $('btn-toggle-infer').addEventListener('click', () => toggleDrawer('drawer-infer'));
  $('btn-toggle-profiles').addEventListener('click', () => toggleDrawer('drawer-profiles'));

  document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.close;
      if (target) $(target).classList.add('hidden');
      syncBannerForDrawer();
    });
  });

  $('birth-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const birth = readBirthForm();
      await callServerAction({ action: 'compute', birth, viewState: readViewState() });
      $('drawer-form').classList.add('hidden');
      showToast('已重排命盘');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  });

  $('btn-save-profile').addEventListener('click', async () => {
    try {
      const birth = readBirthForm();
      await callServerAction({
        action: 'saveProfile',
        birth,
        profileName: birth.name,
        viewState: readViewState(),
      });
      showToast('已保存至本地命盘档案');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  });

  $('profiles-list').addEventListener('click', async e => {
    const target = e.target as HTMLElement;
    const loadId = target.closest<HTMLElement>('[data-load-profile]')?.dataset.loadProfile;
    const delId = target.closest<HTMLElement>('[data-del-profile]')?.dataset.delProfile;
    try {
      if (loadId) {
        await callServerAction({ action: 'loadProfile', profileId: loadId, viewState: readViewState() });
        $('drawer-profiles').classList.add('hidden');
        showToast('已载入存档命盘');
      } else if (delId) {
        await callServerAction({ action: 'deleteProfile', profileId: delId, viewState: readViewState() });
        showToast('已删除档案');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  });

  $('btn-run-infer').addEventListener('click', async () => {
    const year = Number((document.getElementById('inf-year') as HTMLInputElement).value);
    const month = Number((document.getElementById('inf-month') as HTMLInputElement).value);
    const day = Number((document.getElementById('inf-day') as HTMLInputElement).value);
    const gender = (document.getElementById('inf-gender') as HTMLSelectElement).value as 'male' | 'female';
    const hairWhorl = (document.getElementById('inf-hair') as HTMLSelectElement).value || undefined;
    const facts = (document.getElementById('inf-facts') as HTMLInputElement).value.trim() || undefined;

    const out = $('infer-results');
    out.innerHTML = '<div class="profile-meta">正在推算 12 时辰盘…</div>';
    try {
      const res = await app.callServerTool({
        name: 'ziwei_chart_action',
        arguments: {
          action: 'inferHour',
          inferInput: { year, month, day, gender, facts, ...(hairWhorl ? { hairWhorl } : {}) },
        },
      });
      const sc = res.structuredContent as {
        candidates12?: Array<{ hour: number; branchName: string; timeRange: string; score: number; mingPalaceLabel: string; matchedEvidence: string[] }>;
      } | undefined;
      const list = sc?.candidates12 ?? [];
      out.innerHTML = list
        .map(c => `
          <div class="infer-row">
            <div>
              <strong>${esc(c.branchName)}时 (${esc(c.timeRange)})</strong> · 得分 ${c.score}
              <div class="profile-meta">${esc(c.mingPalaceLabel)}${c.matchedEvidence.length ? ` ｜ ${esc(c.matchedEvidence.join('；'))}` : ''}</div>
            </div>
            <button type="button" class="btn-mini" data-apply-hour="${c.hour}" data-year="${year}" data-month="${month}" data-day="${day}" data-gender="${gender}">用此时排盘</button>
          </div>
        `)
        .join('');
    } catch (err) {
      out.innerHTML = `<div class="profile-meta">定生时失败：${esc(err instanceof Error ? err.message : String(err))}</div>`;
    }
  });

  $('infer-results').addEventListener('click', async e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-apply-hour]');
    if (!btn) return;
    const birth: BirthInfo = {
      year: Number(btn.dataset.year),
      month: Number(btn.dataset.month),
      day: Number(btn.dataset.day),
      hour: Number(btn.dataset.applyHour),
      gender: btn.dataset.gender as 'male' | 'female',
    };
    await callServerAction({ action: 'compute', birth, viewState: readViewState() });
    $('drawer-infer').classList.add('hidden');
    showToast(`已切换至 ${BRANCHES[birth.hour]}时命盘`);
  });

  $('view-tabs').addEventListener('click', async e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-view]');
    if (!btn || !state.payload) return;
    const view = btn.dataset.view as TimeView;
    await callServerAction({
      action: 'compute',
      birth: state.payload.chart.birthInfo,
      viewState: readViewState(view),
    });
  });

  $('btn-apply-transit').addEventListener('click', async () => {
    if (!state.payload) return;
    await callServerAction({
      action: 'compute',
      birth: state.payload.chart.birthInfo,
      viewState: readViewState(),
    });
  });

  $('palace-grid').addEventListener('click', async e => {
    const target = e.target as HTMLElement;
    const sihuaBtn = target.closest<HTMLElement>('[data-sihua]');
    if (sihuaBtn) {
      e.stopPropagation();
      await handleStarOrSiHuaClick(
        sihuaBtn.dataset.star ?? '',
        Number(sihuaBtn.dataset.branch),
        sihuaBtn.dataset.sihua,
        sihuaBtn.dataset.overlay,
      );
      return;
    }
    const starBtn = target.closest<HTMLElement>('[data-star]');
    if (starBtn) {
      e.stopPropagation();
      await handleStarOrSiHuaClick(starBtn.dataset.star ?? '', Number(starBtn.dataset.branch));
      return;
    }
    const cell = target.closest<HTMLElement>('[data-palace-branch]');
    if (cell) {
      await handlePalaceClick(Number(cell.dataset.palaceBranch));
    }
  });

  $('patterns-list').addEventListener('click', async e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-pattern-idx]');
    if (!btn) return;
    await handlePatternClick(Number(btn.dataset.patternIdx));
  });

  document.querySelectorAll<HTMLButtonElement>('.diag-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeDiagTab = btn.dataset.tab as 'overview' | 'daxian' | 'rules';
      if (state.payload) renderDiagnosis(state.payload);
    });
  });

  $('btn-close-inspector').addEventListener('click', () => {
    $('inspector-card').classList.add('hidden');
  });

  $('btn-ask-ai').addEventListener('click', async () => {
    if (!state.focus) return;
    const caps = app.getHostCapabilities();
    if (caps?.updateModelContext) {
      try {
        await app.updateModelContext({
          content: [{ type: 'text', text: state.focus.contextText }],
        });
      } catch {
        // Ignore if unsupported
      }
    }
    if (caps?.message) {
      try {
        const res = await app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: state.focus.askPrompt }],
        });
        if (!res.isError) {
          showToast('已发送至当前对话');
          return;
        }
      } catch {
        // Fall through to clipboard fallback
      }
    }

    try {
      await navigator.clipboard.writeText(state.focus.askPrompt);
      showToast('当前视图无对话线程，已复制精批提示词到剪贴板');
    } catch {
      const box = document.createElement('textarea');
      box.value = state.focus.askPrompt;
      box.readOnly = true;
      box.style.cssText = 'width:100%;min-height:64px;margin-top:6px;padding:6px;font-size:11px;';
      $('inspector-body').prepend(box);
      box.select();
      showToast('请复制上方精批提示词到对话窗口');
    }
  });
}

function applyHostThemeAndStyles(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

async function bootstrap() {
  initStaticSelectOptions();
  wireDomEvents();

  // Register handlers BEFORE app.connect() so no notification is missed.
  app.ontoolinput = ({ arguments: args }) => {
    if (args && typeof args === 'object' && Object.keys(args).length > 0) {
      $('chart-subtitle').textContent = '正在排算命盘…';
    }
  };

  app.ontoolresult = result => {
    if (result.isError) {
      const txt = result.content?.find(c => c.type === 'text');
      showToast(txt && 'text' in txt ? txt.text : '排盘出错');
      return;
    }
    const sc = result.structuredContent as unknown as ChartPayload | undefined;
    if (sc && sc.chart) {
      state.payload = sc;
      renderAll();
    }
  };

  app.onhostcontextchanged = ctx => {
    applyHostThemeAndStyles(ctx);
  };

  await app.connect();
  applyHostThemeAndStyles(app.getHostContext());
}

bootstrap().catch(err => {
  const el = document.getElementById('chart-subtitle');
  if (el) el.textContent = `初始化失败: ${err instanceof Error ? err.message : String(err)}`;
});
