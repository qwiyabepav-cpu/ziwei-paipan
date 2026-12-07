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
  source?: 'local' | 'web';
}

interface SancaiDataLocal {
  human?: Record<string, string>;
  geo?: Record<string, string>;
  notes?: string;
}

interface SynastryPreview {
  requestedRelation: string;
  diagnosisText: string;
  summary: string;
  relation: string;
  riskYears: Array<{ year: number; ganzhi: string; ageA: number; ageB: number; level: string; summary: string }>;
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
  fullChartContext: string;
  sidebarContext?: string;
  sancaiData?: SancaiDataLocal | null;
  sancaiSummary?: string;
  viewState: {
    view: TimeView;
    liunianYear: number;
    liuyueMonth: number;
    liuriDate: string;
    liushiHour: number;
  };
  savedProfiles: SavedProfile[];
  webProfiles?: SavedProfile[];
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
  themeOverride: 'light' | 'dark' | null;
  lastSynastry: SynastryPreview | null;
  activeDivTab: 'xiaoliuren' | 'iching';
  lastDivine: { method: string; text: string; summary: string } | null;
  aiMode: 'normal' | 'extreme';
  selectedTopic: string;
  selectedTopicShort: string;
  connected: boolean;
} = {
  payload: null,
  selectedBranch: null,
  activeDiagTab: 'overview',
  focus: null,
  palaceInspectionHtml: '',
  themeOverride: null,
  lastSynastry: null,
  activeDivTab: 'xiaoliuren',
  lastDivine: null,
  aiMode: 'normal',
  selectedTopic: '全盘',
  selectedTopicShort: '全盘',
  connected: false,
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

function syncAiModeUi() {
  const isExtreme = state.aiMode === 'extreme';
  document.querySelectorAll<HTMLButtonElement>('#ai-mode-switch [data-ai-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.aiMode === state.aiMode);
  });
  document.querySelectorAll<HTMLButtonElement>('#ai-topic-chips [data-topic]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.topic === state.selectedTopic);
  });
  const sendBtn = $('btn-send-ai');
  sendBtn.textContent = isExtreme
    ? `🔥 极限 · ${state.selectedTopicShort}`
    : `发给 AI · ${state.selectedTopicShort}`;
  sendBtn.classList.toggle('is-extreme', isExtreme);

  const askBtn = $('btn-ask-ai');
  askBtn.textContent = isExtreme ? '🔥 极限精批此项' : '发给 AI 精批';
  askBtn.classList.toggle('is-extreme', isExtreme);

  $('btn-ask-sancai').textContent = isExtreme ? '🔥 极限三才精批' : '发给 AI 三才精批';
  $('btn-ask-synastry').textContent = isExtreme ? '🔥 极限精批双盘' : '发给 AI 精批双盘';
  $('btn-ask-divine').textContent = isExtreme ? '🔥 极限精断此卦' : '发给 AI 精断';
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

  const { chart, patterns, viewState, savedProfiles, webProfiles = [], isDefaultSample } = payload;
  const yinYang = chart.lunarInfo.yearStem % 2 === 0 ? '阳' : '阴';
  const genderLabel = chart.birthInfo.gender === 'male' ? '男' : '女';
  const b = chart.birthInfo;

  $('chart-subtitle').textContent = `${b.name || '命主'} · ${yinYang}${genderLabel} · ${b.year}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')} ${BRANCHES[b.hour]}时 · ${chart.wuxingJuName}`;
  $('profile-count-badge').textContent = String(savedProfiles.length + webProfiles.length);
  const formOpen = !$('drawer-form').classList.contains('hidden');
  $('sample-banner').classList.toggle('hidden', !isDefaultSample || formOpen);

  syncFormInputs(b, viewState);
  syncSancaiInputs(payload.sancaiData);
  renderSynastryPresets(savedProfiles, webProfiles);
  renderProfiles(savedProfiles, webProfiles, payload.activeProfileId ?? undefined);
  renderViewControls(viewState);
  renderBoard(payload);
  renderPatterns(patterns);
  renderDiagnosis(payload);
  void syncFullModelContext(state.focus ?? undefined);
}

function syncSancaiInputs(sc?: SancaiDataLocal | null) {
  const h = sc?.human ?? {};
  const g = sc?.geo ?? {};
  (document.getElementById('sc-hair') as HTMLSelectElement).value = h.hairWhorl ?? '';
  (document.getElementById('sc-marital') as HTMLSelectElement).value = h.maritalStatus ?? '';
  (document.getElementById('sc-occupation') as HTMLInputElement).value = h.occupation ?? '';
  (document.getElementById('sc-city') as HTMLInputElement).value = g.currentCity ?? '';
  (document.getElementById('sc-door') as HTMLSelectElement).value = g.doorDir ?? '';
  (document.getElementById('sc-kitchen') as HTMLSelectElement).value = g.kitchenDir ?? '';
  (document.getElementById('sc-toilet') as HTMLSelectElement).value = g.toiletDir ?? '';
  (document.getElementById('sc-notes') as HTMLInputElement).value = sc?.notes ?? '';
  const prev = $('sancai-preview');
  prev.innerHTML = state.payload?.sancaiSummary
    ? `<div class="insp-block"><div class="insp-block-title">当前已生效的三才诊断摘要</div><pre style="white-space:pre-wrap;margin:0;font:inherit;">${esc(state.payload.sancaiSummary)}</pre></div>`
    : '';
}

function renderSynastryPresets(localProfiles: SavedProfile[], webProfiles: SavedProfile[]) {
  const sel = document.getElementById('syn-preset') as HTMLSelectElement;
  const items = [
    ...localProfiles.map(p => ({ ...p, tag: '本地' })),
    ...webProfiles.map(p => ({ ...p, tag: 'Web库' })),
  ];
  const prevVal = sel.value;
  sel.innerHTML = `<option value="">-- 从本地或 Web 存档快速填入，或下方手动输入 --</option>${items
    .map(p => {
      const b = p.birthInfo;
      return `<option value="${esc(p.id)}">[${p.tag}] ${esc(p.name)} (${b.year}-${b.month}-${b.day} ${BRANCHES[b.hour]}时 ${b.gender === 'male' ? '男' : '女'})</option>`;
    })
    .join('')}`;
  if (prevVal && items.some(i => i.id === prevVal)) sel.value = prevVal;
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

function renderProfiles(profiles: SavedProfile[], webProfiles: SavedProfile[], activeId?: string) {
  const container = $('profiles-list');
  if (profiles.length === 0 && webProfiles.length === 0) {
    container.innerHTML = '<div class="profile-meta">暂无存档。填写生辰后点击「保存至档案」即可持久化记录。</div>';
    return;
  }

  const localHtml = profiles.length > 0
    ? `<div class="profile-section-title">本地侧边栏存档 (${profiles.length})</div>${profiles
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
                <button type="button" class="btn-del" data-del-profile="${esc(p.id)}">删除</button>
              </div>
            </div>
          `;
        })
        .join('')}`
    : '';

  const webHtml = webProfiles.length > 0
    ? `<div class="profile-section-title">Web / 多端同步库 (${webProfiles.length})</div>${webProfiles
        .map(p => {
          const b = p.birthInfo;
          const isAct = p.id === activeId;
          return `
            <div class="profile-item ${isAct ? 'active' : ''}">
              <div>
                <div><strong>${esc(p.name)}</strong> <span class="badge-web">Web库</span> ${isAct ? '<span class="badge-mini">当前</span>' : ''}</div>
                <div class="profile-meta">${b.year}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')} ${BRANCHES[b.hour]}时${b.isLateZi ? '(晚子)' : ''} · ${b.gender === 'male' ? '男' : '女'}</div>
              </div>
              <div class="profile-btns">
                <button type="button" class="btn-mini" data-load-web-profile="${esc(p.id)}">载入</button>
                <button type="button" class="btn-del" data-del-web-profile="${esc(p.id)}">删除</button>
              </div>
            </div>
          `;
        })
        .join('')}`
    : '';

  container.innerHTML = `${localHtml}${webHtml}`;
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

    let majorsHtml: string;
    if (majors.length === 0) {
      const oppPalace = palaceMap.get((branch + 6) % 12);
      const oppMajors = oppPalace ? oppPalace.stars.filter(s => s.type === 'major') : [];
      majorsHtml = `<span class="empty-tag">空宫</span>${
        oppMajors.length > 0
          ? `<span class="borrowed-hint">借·${oppMajors.map(s => esc(s.name)).join(' ')}</span>`
          : ''
      }`;
    } else {
      majorsHtml = majors.map(s => {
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
    }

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

  const rawName = chart.birthInfo.name?.trim();
  const centerTitle = rawName && rawName !== '命盘' ? `${esc(rawName)} · 命盘` : '紫微斗数命盘';

  const centerHtml = `
    <div class="palace-center">
      <div class="center-watermark" aria-hidden="true">
        <svg width="110" height="110" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="10.5" stroke="currentColor" stroke-width="0.9" />
          <path d="M12 1.5A10.5 10.5 0 0 1 12 22.5a5.25 5.25 0 0 1 0-10.5 5.25 5.25 0 0 0 0-10.5Z" fill="currentColor" />
        </svg>
      </div>
      <div class="center-title">${centerTitle}</div>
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
          <div class="dx-row clickable ${d.isCurrent ? 'is-cur' : ''}" data-dx-branch="${d.palaceBranch}" title="点击连线此大限三方四正并查看详情">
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

const PALACE_PROMPT_HOOKS: Record<string, string> = {
  命宫: '拆穿外在人设与福疾骨子反差、最值钱天赋武器及致命性格死穴',
  兄弟宫: '看手足助力、熟人借贷合伙分账红线及近亲现金往来避坑',
  夫妻宫: '拍板宜早婚或晚婚、动婚窗口、配偶画像、高频摩擦场景与保婚铁律',
  子女宫: '看子嗣缘与下属团队掌控力、晚辈或合作带队时的责任与破财风险',
  财帛宫: '定性主财引擎（正财/专业溢价/商战/资产）、最具体漏财漏洞与绝不能碰的财路',
  疾厄宫: '锁死 1–2 个具体脏腑系统、性格作息诱因、煞忌重逢限年与体检排查方向',
  迁移宫: '定性外地或本地发展优先级、外出变动契机、社交人设真伪及出行避险',
  交友宫: '分清真贵人 vs 耗神损友，严防面子请客、担保连累或非分合伙',
  官禄宫: '强制排序「大平台打工 / 一技深耕 / 创业掌权」首选>次选>排除，含近两步大限进退',
  田宅宫: '拍板置业窗口、避开期房产权烂尾与家人房产债务坑，给具体阳宅厨厕与方位避忌',
  福德宫: '剖开夜深独处时的真实执念、精神内耗源头、情绪自救招与中晚年福分去向',
  父母宫: '看双亲缘分与助力、早年家境验盘，以及签约、证件、考学与上司沟通的文书坑',
};

function buildPalaceAskPrompt(palaceName: string, ganzhi: string, starSummary: string): string {
  const hook = PALACE_PROMPT_HOOKS[palaceName] ?? '给核心定性、具体避坑场景与可执行破局行动';
  return `请依《天纪·天机道》铁口直断【${palaceName}[${ganzhi}]】（${starSummary}），结合三方四正、夹宫与三层四化，重点直断：${hook}。`;
}

function buildTopicPrompt(topic: string, payload: ChartPayload | null): string {
  if (topic === '全盘') {
    return '请依《天纪·天机道》并严格按 AGENTS.md 结构做全盘直断：先用前事体质校准，再明确事业财运「首选 > 次选 > 排除」及紧接下一大限风险（禁用空洞套话）。';
  }
  if (topic === '感情婚姻') {
    return '请依《天纪·天机道》直断【感情婚姻】：拍板早婚或晚婚、动婚/变动大限、配偶画像与最易爆雷的摩擦场景，给保婚姻硬规矩。';
  }
  if (topic === '事业官禄') {
    return '请依《天纪·天机道》直断【事业官禄】：在「大平台打工 / 专业技术深耕 / 创业掌权」中排定首选 > 次选 > 排除，定适配岗位与近两步大限进退节奏。';
  }
  if (topic === '财运置产') {
    return '请依《天纪·天机道》直断【财运与置产】：定性主财引擎、最具体漏财破财漏洞与绝不能碰的财路；田宅看置业窗口、产权坑与起势财限。';
  }
  if (topic === '健康疾厄') {
    return '请依《天纪·天机道》直断【健康疾厄】：锁死 1–2 个具体脏腑系统及性格作息诱因，点明煞忌重逢限年、体检排查方向与可执行调理防线。';
  }
  if (topic === '流年运势') {
    const view = payload?.viewState.view ?? 'mingpan';
    const tr = payload?.transit;
    let windowTag = `${tr?.lunarYear ?? new Date().getFullYear()}流年`;
    if (tr && view === 'liuyue') windowTag = `${tr.lunarYear}年${formatLunarMonth(tr.lunarMonth, tr.isLeapMonth)}流月`;
    else if (tr && view === 'liuri') windowTag = `${tr.solarDate}(${tr.lunarDateLabel})流日`;
    else if (tr && view === 'liushi') windowTag = `${tr.solarDate} ${BRANCHES[tr.hourBranch]}时流时`;
    else if (view === 'daxian' && payload) {
      const dx = payload.chart.daXians[payload.chart.currentDaXianIndex];
      if (dx) windowTag = `当前大限(${dx.startAge}~${dx.endAge}岁·${dx.palaceName})`;
    }
    return `请依《天纪·天机道》直断【${windowTag}】：结合斗君/叠化直接拍板该攻还是该守，点清机会窗口、最易翻车月份或事件及止损防线。`;
  }
  return `请依《天纪·天机道》直断【${topic}】：直接拍板路线排序、起落年份与大限、具体踩坑场景及可执行防线。`;
}

function formatActiveBirthSummary(): string {
  const payload = state.payload;
  if (!payload) return '';
  const b = payload.chart.birthInfo;
  const genderLabel = b.gender === 'male' ? '男' : '女';
  const label = b.name?.trim() && b.name.trim() !== '命盘' ? b.name.trim() : '命主';
  return `${label} · 公历 ${b.year}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')} ${BRANCHES[b.hour]}时${b.isLateZi ? '(晚子时)' : ''} ${genderLabel}（${payload.chart.wuxingJuName}）`;
}

async function syncFullModelContext(focus?: FocusItem, extraContext?: string) {
  if (focus) state.focus = focus;
  const payload = state.payload;
  if (!payload || !state.connected) return;
  const caps = app.getHostCapabilities();
  if (!caps?.updateModelContext) return;

  const chartContextText = payload.sidebarContext || payload.fullChartContext;
  const blocks = [
    `【当前侧边栏活跃命盘 · 确定性档案】\n${chartContextText}`,
    payload.sancaiSummary ? `【当前命盘三才「人·地」档案】\n${payload.sancaiSummary}` : '',
    focus ? `【当前界面焦点】${focus.contextText}` : '',
    extraContext ? `【附加合参上下文】\n${extraContext}` : '',
  ].filter(Boolean);

  try {
    await app.updateModelContext({
      content: [{ type: 'text', text: blocks.join('\n\n') }],
    });
  } catch {
    // Ignore host rejection on surfaces without context support
  }
}

async function dispatchAiPrompt(
  promptBody: string,
  opts?: { extreme?: boolean; extraContext?: string; focusOverride?: FocusItem },
) {
  if (!state.payload) return;
  await syncFullModelContext(opts?.focusOverride ?? state.focus ?? undefined, opts?.extraContext);

  const isExtreme = opts?.extreme ?? (state.aiMode === 'extreme');
  const birthTag = `【当前侧边栏活跃命盘】${formatActiveBirthSummary()}\n`;
  const extremeHeader = isExtreme
    ? '【🔥 极限模式】严格按 `.agents/skills/ziwei-master/SKILL.md` 第 4 节执行（`ziwei_build_dossier` + 3 路 `research` 并行深挖 + `ziwei_audit_draft` 与独立红队复核）。\n'
    : '';
  const finalPrompt = `${birthTag}${extremeHeader}${promptBody}`;

  const caps = app.getHostCapabilities();
  if (caps?.message) {
    try {
      const res = await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: finalPrompt }],
      });
      if (!res.isError) {
        showToast(isExtreme ? '已用 🔥 极限模式发给 AI' : '已发给右侧 AI');
        return;
      }
    } catch {
      // Fall through to clipboard fallback
    }
  }

  try {
    await navigator.clipboard.writeText(finalPrompt);
    showToast('当前视图无对话线程，已复制完整提示词到剪贴板');
  } catch {
    const box = document.createElement('textarea');
    box.value = finalPrompt;
    box.readOnly = true;
    box.style.cssText = 'width:100%;min-height:80px;margin-top:8px;padding:8px;font-size:12.5px;';
    $('inspector-card').classList.remove('hidden');
    $('inspector-body').prepend(box);
    box.select();
    showToast('请复制上方提示词粘贴至对话窗口');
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
    contextText: `【${palace.name}[${ganzhi}]】${starSummary} | 三方:${getSanFang(branch).map(b => BRANCHES[b]).join('·')}`,
    askPrompt: buildPalaceAskPrompt(palace.name, ganzhi, starSummary),
  };

  showInspector(
    focus,
    `<div class="insp-block">正在加载「${esc(palace.name)}」三方四正、星系专条与原子规则…</div>`,
  );
  await syncFullModelContext(focus);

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

    const dxNote = insp.daXianRating
      ? ` | ${insp.daXianRating.startAge}-${insp.daXianRating.endAge}限:${insp.daXianRating.verdict}(${insp.daXianRating.score}分)`
      : '';
    const clampNote = insp.clampings.length > 0
      ? ` | 夹:${insp.clampings.map(c => c.flankName).join('/')}`
      : '';
    const compactFocus = `【${palace.name}[${ganzhi}]】${starSummary}${dxNote}${clampNote}`;
    focus.contextText = compactFocus.length > 90 ? `${compactFocus.slice(0, 89)}…` : compactFocus;
    void syncFullModelContext(focus);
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
    subtitle: `点击右上角「发给 AI 精批」可深度拆解此星曜与四化`,
    contextText: `用户聚焦星曜/四化：${label}，落于 ${palace.name}[${ganzhi}]。`,
    askPrompt: `请针对命盘中落在【${palace.name}[${ganzhi}]】的「${label}」做专项精批：讲清吉凶比重、三方四正联动影响、具体避坑场景与可执行建议。`,
  };

  const sysHtml = matchingSystems.length > 0
    ? matchingSystems.map(s => `<li><strong>[${esc(s.name)}]</strong> ${esc(s.verdict)}（${esc(s.source)}）</li>`).join('')
    : `<li>当前聚焦：${esc(label)} 坐守 ${esc(palace.name)}[${esc(ganzhi)}]</li>`;

  showInspector(focus, `<div class="insp-block"><div class="insp-block-title">星曜聚焦</div><ul class="insp-list">${sysHtml}</ul></div>`);
  await syncFullModelContext(focus);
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
  await syncFullModelContext(focus);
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

function readBirthForm(): BirthInfo & { calendarType: 'solar' | 'lunar'; isLeapMonth: boolean } {
  const year = Number((document.getElementById('inp-year') as HTMLInputElement).value);
  const month = Number((document.getElementById('inp-month') as HTMLInputElement).value);
  const day = Number((document.getElementById('inp-day') as HTMLInputElement).value);
  const hour = Number((document.getElementById('inp-hour') as HTMLSelectElement).value);
  const gender = (document.getElementById('inp-gender') as HTMLSelectElement).value as 'male' | 'female';
  const isLateZi = (document.getElementById('inp-latezi') as HTMLInputElement).checked;
  const name = (document.getElementById('inp-name') as HTMLInputElement).value.trim();
  const calendarType = (document.getElementById('inp-calendar') as HTMLSelectElement).value as 'solar' | 'lunar';
  const isLeapMonth = (document.getElementById('inp-leap') as HTMLInputElement).checked;
  return { year, month, day, hour, gender, isLateZi, calendarType, isLeapMonth, ...(name ? { name } : {}) };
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

  const ALL_DRAWERS = ['drawer-form', 'drawer-infer', 'drawer-sancai', 'drawer-synastry', 'drawer-divine', 'drawer-profiles', 'drawer-help'];
  const closeMoreMenu = () => {
    $('more-menu').classList.add('hidden');
    $('btn-toggle-more').setAttribute('aria-expanded', 'false');
  };
  const toggleDrawer = (id: string) => {
    closeMoreMenu();
    ALL_DRAWERS.forEach(d => {
      if (d !== id) $(d).classList.add('hidden');
    });
    $(id).classList.toggle('hidden');
    syncBannerForDrawer();
  };

  $('btn-toggle-more').addEventListener('click', e => {
    e.stopPropagation();
    const isHidden = $('more-menu').classList.toggle('hidden');
    $('btn-toggle-more').setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  });

  document.addEventListener('click', e => {
    const target = e.target as HTMLElement;
    if (!target.closest('.more-menu-wrap')) {
      closeMoreMenu();
    }
  });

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
    closeMoreMenu();
  });

  $('btn-toggle-theme').addEventListener('click', () => {
    const isDark = document.documentElement.dataset.theme === 'dark';
    const nextTheme: 'light' | 'dark' = isDark ? 'light' : 'dark';
    state.themeOverride = nextTheme;
    applyDocumentTheme(nextTheme);
    $('btn-toggle-theme').textContent = nextTheme === 'dark' ? '主题 · 暗金' : '主题 · 宣纸';
    closeMoreMenu();
  });

  $('btn-copy-chart').addEventListener('click', async () => {
    closeMoreMenu();
    if (!state.payload) return;
    const txt = [
      state.payload.fullChartContext,
      state.payload.sancaiSummary ? `\n---\n${state.payload.sancaiSummary}` : '',
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(txt);
      showToast('已复制完整十二宫与宗师底稿');
    } catch {
      const box = document.createElement('textarea');
      box.value = txt;
      box.readOnly = true;
      box.style.cssText = 'width:100%;min-height:110px;margin-top:8px;padding:8px;font-size:12px;';
      $('inspector-card').classList.remove('hidden');
      $('inspector-title').textContent = '完整命盘底稿复制';
      $('inspector-sub').textContent = '请全选复制下方全部文本';
      $('inspector-body').replaceChildren(box);
      box.select();
    }
  });

  $('inp-calendar').addEventListener('change', () => {
    const isLunar = ($('inp-calendar') as HTMLSelectElement).value === 'lunar';
    $('lbl-year').textContent = isLunar ? '农历年' : '公历年';
    $('lbl-month').textContent = isLunar ? '农历月' : '公历月';
    $('lbl-day').textContent = isLunar ? '农历日' : '公历日';
    $('wrap-leap-month').classList.toggle('hidden', !isLunar);
  });

  $('btn-toggle-form').addEventListener('click', () => toggleDrawer('drawer-form'));
  $('btn-open-form-inline').addEventListener('click', () => toggleDrawer('drawer-form'));
  $('btn-toggle-infer').addEventListener('click', () => toggleDrawer('drawer-infer'));
  $('btn-toggle-sancai').addEventListener('click', () => toggleDrawer('drawer-sancai'));
  $('btn-toggle-synastry').addEventListener('click', () => toggleDrawer('drawer-synastry'));
  $('btn-toggle-divine').addEventListener('click', () => toggleDrawer('drawer-divine'));
  $('btn-toggle-profiles').addEventListener('click', () => toggleDrawer('drawer-profiles'));
  $('btn-toggle-help').addEventListener('click', () => toggleDrawer('drawer-help'));

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeMoreMenu();
      ALL_DRAWERS.forEach(d => $(d).classList.add('hidden'));
      $('inspector-card').classList.add('hidden');
      syncBannerForDrawer();
    }
  });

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
    const loadWebId = target.closest<HTMLElement>('[data-load-web-profile]')?.dataset.loadWebProfile;
    const delId = target.closest<HTMLElement>('[data-del-profile]')?.dataset.delProfile;
    const delWebId = target.closest<HTMLElement>('[data-del-web-profile]')?.dataset.delWebProfile;
    try {
      if (loadId) {
        await callServerAction({ action: 'loadProfile', profileId: loadId, viewState: readViewState() });
        $('drawer-profiles').classList.add('hidden');
        showToast('已载入存档命盘');
      } else if (loadWebId) {
        await callServerAction({ action: 'loadWebProfile', profileId: loadWebId, viewState: readViewState() });
        $('drawer-profiles').classList.add('hidden');
        showToast('已从 Web 档案库载入命盘');
      } else if (delId) {
        await callServerAction({ action: 'deleteProfile', profileId: delId, viewState: readViewState() });
        showToast('已删除本地档案');
      } else if (delWebId) {
        await callServerAction({ action: 'deleteWebProfile', profileId: delWebId, viewState: readViewState() });
        showToast('已删除 Web 同步档案');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  });

  const readSancaiForm = () => ({
    human: {
      hairWhorl: ($('sc-hair') as HTMLSelectElement).value || undefined,
      maritalStatus: ($('sc-marital') as HTMLSelectElement).value || undefined,
      occupation: ($('sc-occupation') as HTMLInputElement).value.trim() || undefined,
    },
    geo: {
      currentCity: ($('sc-city') as HTMLInputElement).value.trim() || undefined,
      doorDir: ($('sc-door') as HTMLSelectElement).value || undefined,
      kitchenDir: ($('sc-kitchen') as HTMLSelectElement).value || undefined,
      toiletDir: ($('sc-toilet') as HTMLSelectElement).value || undefined,
    },
    notes: ($('sc-notes') as HTMLInputElement).value.trim() || undefined,
  });

  $('btn-save-sancai').addEventListener('click', async () => {
    if (!state.payload) return;
    try {
      await callServerAction({
        action: 'saveSancai',
        birth: state.payload.chart.birthInfo,
        viewState: readViewState(),
        sancai: readSancaiForm(),
      });
      showToast('已保存三才人·地档案并同步 AI 上下文');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  });

  $('btn-ask-sancai').addEventListener('click', async () => {
    if (!state.payload) return;
    await callServerAction({
      action: 'saveSancai',
      birth: state.payload.chart.birthInfo,
      viewState: readViewState(),
      sancai: readSancaiForm(),
    });
    await dispatchAiPrompt(
      '请结合我的【天人地三才档案】（命盘 + 现居城市/阳宅坐向厨厕 + 发旋婚恋与现实经历），先核定出生时辰与前事是否完全吻合，再依《天机道》《地脉道》给出人事调整与阳宅方位避坑破局指南。',
    );
  });

  $('syn-preset').addEventListener('change', () => {
    const id = ($('syn-preset') as HTMLSelectElement).value;
    if (!id || !state.payload) return;
    const all = [...state.payload.savedProfiles, ...(state.payload.webProfiles ?? [])];
    const picked = all.find(p => p.id === id);
    if (!picked) return;
    const b = picked.birthInfo;
    ($('syn-name') as HTMLInputElement).value = picked.name;
    ($('syn-gender') as HTMLSelectElement).value = b.gender;
    ($('syn-year') as HTMLInputElement).value = String(b.year);
    ($('syn-month') as HTMLInputElement).value = String(b.month);
    ($('syn-day') as HTMLInputElement).value = String(b.day);
    ($('syn-hour') as HTMLSelectElement).value = String(b.hour);
  });

  $('btn-run-synastry').addEventListener('click', async () => {
    if (!state.payload) return;
    const out = $('synastry-results');
    out.innerHTML = '<div class="profile-meta">正在计算双盘轴线互扣、双煞共振与同步流年…</div>';
    try {
      const partnerBirth = {
        name: ($('syn-name') as HTMLInputElement).value.trim() || '合盘对象',
        gender: ($('syn-gender') as HTMLSelectElement).value as 'male' | 'female',
        year: Number(($('syn-year') as HTMLInputElement).value),
        month: Number(($('syn-month') as HTMLInputElement).value),
        day: Number(($('syn-day') as HTMLInputElement).value),
        hour: Number(($('syn-hour') as HTMLSelectElement).value),
      };
      const relation = ($('syn-relation') as HTMLSelectElement).value;
      const res = await app.callServerTool({
        name: 'ziwei_chart_action',
        arguments: {
          action: 'synastry',
          birth: state.payload.chart.birthInfo,
          partnerBirth,
          relation,
          targetYear: state.payload.viewState.liunianYear,
        },
      });
      const sc = res.structuredContent as { synastry?: SynastryPreview } | undefined;
      if (!sc?.synastry) throw new Error('未返回合参结果');
      state.lastSynastry = sc.synastry;
      out.innerHTML = `<div class="insp-block"><div class="insp-block-title">确定性双盘合参摘要</div><pre style="white-space:pre-wrap;margin:0;font:inherit;">${esc(sc.synastry.diagnosisText)}</pre></div>`;
      $('btn-ask-synastry').classList.remove('hidden');
      await syncFullModelContext(undefined, `【双盘合参底稿】\n${sc.synastry.diagnosisText}`);
    } catch (err) {
      out.innerHTML = `<div class="profile-meta">合参失败：${esc(err instanceof Error ? err.message : String(err))}</div>`;
    }
  });

  $('btn-ask-synastry').addEventListener('click', async () => {
    if (!state.lastSynastry) return;
    await dispatchAiPrompt(
      '请根据已同步的【双盘合参确定性底稿】，直接拍板两人属于宿缘同频、互补磨合还是双刚硬碰局，拆解谁消耗谁、哪一年最易起冲突，以及可执行的相处防线。',
      { extraContext: `【双盘合参底稿】\n${state.lastSynastry.diagnosisText}` },
    );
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

  $('div-tabs').addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-div-tab]');
    if (!btn) return;
    const tab = btn.dataset.divTab === 'iching' ? 'iching' : 'xiaoliuren';
    state.activeDivTab = tab;
    document.querySelectorAll<HTMLButtonElement>('#div-tabs .div-tab').forEach(b => {
      const isAct = b.dataset.divTab === tab;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    $('div-panel-xlr').classList.toggle('hidden', tab !== 'xiaoliuren');
    $('div-panel-yc').classList.toggle('hidden', tab !== 'iching');
  });

  $('div-xlr-mode').addEventListener('change', () => {
    const mode = ($('div-xlr-mode') as HTMLSelectElement).value;
    $('div-xlr-nums-wrap').classList.toggle('hidden', mode !== 'numbers');
  });

  $('div-yc-mode').addEventListener('change', () => {
    const mode = ($('div-yc-mode') as HTMLSelectElement).value;
    const inputWrap = $('div-yc-input-wrap');
    const movingWrap = $('div-yc-moving-wrap');
    const lbl = $('div-yc-input-label');
    const inp = $('div-yc-input') as HTMLInputElement;
    if (mode === 'auto') {
      inputWrap.classList.add('hidden');
      movingWrap.classList.add('hidden');
    } else if (mode === 'six_coins') {
      inputWrap.classList.remove('hidden');
      movingWrap.classList.remove('hidden');
      lbl.textContent = '六枚铜板序列（初至上爻 6 个 0或1）';
      inp.placeholder = '例：1,0,1,1,0,1（1人头阳 / 0背面阴）';
    } else if (mode === 'coins') {
      inputWrap.classList.remove('hidden');
      movingWrap.classList.add('hidden');
      lbl.textContent = '六爻数值（初至上爻 6 个 6/7/8/9）';
      inp.placeholder = '例：7,8,9,6,7,8';
    } else {
      inputWrap.classList.remove('hidden');
      movingWrap.classList.add('hidden');
      lbl.textContent = '报数（2或3个正整数：上卦数, 下卦数, 可选动爻）';
      inp.placeholder = '例：6, 4, 1';
    }
  });

  $('btn-run-divine').addEventListener('click', async () => {
    const out = $('divine-results');
    const question = ($('div-question') as HTMLInputElement).value.trim() || undefined;
    const parseInts = (raw: string) =>
      raw
        .split(/[,，\s]+/)
        .map(s => s.trim())
        .filter(Boolean)
        .map(Number);

    try {
      let divineInput: Record<string, unknown>;
      if (state.activeDivTab === 'xiaoliuren') {
        const mode = ($('div-xlr-mode') as HTMLSelectElement).value;
        divineInput = {
          method: 'xiaoliuren',
          mode,
          ...(question ? { question } : {}),
          ...(mode === 'numbers' ? { numbers: parseInts(($('div-xlr-nums') as HTMLInputElement).value) } : {}),
        };
      } else {
        const mode = ($('div-yc-mode') as HTMLSelectElement).value;
        const rawVals = parseInts(($('div-yc-input') as HTMLInputElement).value);
        const movingRaw = ($('div-yc-moving') as HTMLSelectElement).value;
        divineInput = {
          method: 'iching',
          mode,
          ...(question ? { question } : {}),
          ...(mode === 'six_coins' ? { sixCoins: rawVals } : {}),
          ...(mode === 'six_coins' && movingRaw ? { movingLine: Number(movingRaw) } : {}),
          ...(mode === 'coins' ? { coins: rawVals } : {}),
          ...(mode === 'numbers' ? { numbers: rawVals } : {}),
        };
      }

      const res = await app.callServerTool({
        name: 'ziwei_chart_action',
        arguments: { action: 'divine', divineInput },
      });
      if (res.isError) {
        const txt = res.content?.find(c => c.type === 'text');
        throw new Error(txt && 'text' in txt ? txt.text : '起占失败');
      }
      const sc = res.structuredContent as {
        divination?: { method: string; summary: string; text: string };
      } | undefined;
      if (!sc?.divination) throw new Error('未返回占断结果');
      state.lastDivine = sc.divination;
      out.innerHTML = `<div class="insp-block"><div class="insp-block-title">${esc(sc.divination.summary)}</div><pre class="hex-pre">${esc(sc.divination.text)}</pre></div>`;
      $('btn-ask-divine').classList.remove('hidden');
    } catch (err) {
      out.innerHTML = `<div class="profile-meta">起占失败：${esc(err instanceof Error ? err.message : String(err))}</div>`;
    }
  });

  $('btn-ask-divine').addEventListener('click', async () => {
    if (!state.lastDivine) return;
    await dispatchAiPrompt(
      '请根据上方同步的确定性【急事快占底稿】直接拍板断吉凶（先说成或不成、主要阻碍/贵人在哪、当下立刻该做什么与绝对别碰什么，结合本命盘当下气运互参，禁用空洞套话）。',
      { extraContext: `【急事快占确定性底稿】\n${state.lastDivine.text}` },
    );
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

  $('diagnosis-body').addEventListener('click', async e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-dx-branch]');
    if (!row || state.activeDiagTab !== 'daxian') return;
    const branch = Number(row.dataset.dxBranch);
    if (Number.isFinite(branch)) {
      await handlePalaceClick(branch);
      $('palace-grid').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  $('ai-mode-switch').addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-ai-mode]');
    if (!btn) return;
    const nextMode = btn.dataset.aiMode === 'extreme' ? 'extreme' : 'normal';
    state.aiMode = nextMode;
    syncAiModeUi();
    showToast(nextMode === 'extreme' ? '已切到 🔥 极限模式（三路深挖 + 红队复核）' : '已切到普通模式');
  });

  $('ai-topic-chips').addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-topic]');
    if (!btn) return;
    state.selectedTopic = btn.dataset.topic ?? '全盘';
    state.selectedTopicShort = btn.dataset.short ?? state.selectedTopic;
    syncAiModeUi();
  });

  $('btn-send-ai').addEventListener('click', async () => {
    await dispatchAiPrompt(buildTopicPrompt(state.selectedTopic, state.payload));
  });

  $('btn-close-inspector').addEventListener('click', () => {
    $('inspector-card').classList.add('hidden');
  });

  $('btn-ask-ai').addEventListener('click', async () => {
    if (!state.focus) return;
    await dispatchAiPrompt(state.focus.askPrompt);
  });

  syncAiModeUi();
}

function applyHostThemeAndStyles(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (!state.themeOverride && ctx.theme) {
    applyDocumentTheme(ctx.theme);
    const btn = document.getElementById('btn-toggle-theme');
    if (btn) btn.textContent = ctx.theme === 'dark' ? '主题 · 暗金' : '主题 · 宣纸';
  }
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
  state.connected = true;
  applyHostThemeAndStyles(app.getHostContext());
  if (state.payload) {
    void syncFullModelContext(state.focus ?? undefined);
  }
}

bootstrap().catch(err => {
  const el = document.getElementById('chart-subtitle');
  if (el) el.textContent = `初始化失败: ${err instanceof Error ? err.message : String(err)}`;
});
