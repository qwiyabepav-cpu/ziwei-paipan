'use client';
import { useMemo, useState } from 'react';
import { PROVINCES } from '@/lib/ziwei/cities';
import {
  analyzeSancai,
  DIRECTION_LABELS,
  TRIGRAM_ROLE_OPTIONS,
  type BodyTypeElement,
  type ComplexionType,
  type Direction8,
  type Direction9,
  type GeoProfile,
  type HairWhorlType,
  type HumanProfile,
  type LivingArrangement,
  type MaritalStatus,
  type SancaiInput,
} from '@/lib/ziwei/sancai';
import type { ZiweiChart } from '@/lib/ziwei/types';

interface SancaiDrawerProps {
  chart: ZiweiChart;
  value: SancaiInput;
  onChange: (next: SancaiInput) => void;
  onRunSancai?: () => void;
  disabled?: boolean;
}

type ActiveTab = 'human' | 'geo';
type RoomTool = 'bedroomDir' | 'kitchenDir' | 'toiletDir' | 'doorDir';

const ROOM_TOOLS: Array<{ key: RoomTool; label: string; short: string; color: string; bg: string; bdr: string }> = [
  { key: 'bedroomDir', label: '卧室', short: '卧', color: 'var(--ac-dim)', bg: 'var(--ac-bg)', bdr: 'var(--ac-bdr)' },
  { key: 'kitchenDir', label: '厨房', short: '厨', color: 'var(--seal)', bg: 'rgba(166,52,41,0.08)', bdr: 'rgba(166,52,41,0.28)' },
  { key: 'toiletDir', label: '卫生间', short: '卫', color: 'var(--quan)', bg: 'rgba(34,80,140,0.08)', bdr: 'rgba(34,80,140,0.26)' },
  { key: 'doorDir', label: '大门', short: '门', color: 'var(--lu)', bg: 'rgba(42,110,73,0.08)', bdr: 'rgba(42,110,73,0.26)' },
];

// 传统阳宅九宫格：上南下北、左东右西
const NINE_GRID: Array<{ dir: Direction9; label: string; trigram: string }> = [
  { dir: 'SE', label: '东南', trigram: '巽' },
  { dir: 'S', label: '正南', trigram: '离' },
  { dir: 'SW', label: '西南', trigram: '坤' },
  { dir: 'E', label: '正东', trigram: '震' },
  { dir: 'CENTER', label: '中宫', trigram: '宅心' },
  { dir: 'W', label: '正西', trigram: '兑' },
  { dir: 'NE', label: '东北', trigram: '艮' },
  { dir: 'N', label: '正北', trigram: '坎' },
  { dir: 'NW', label: '西北', trigram: '乾' },
];

const DIR8_OPTIONS: Array<{ value: Direction8; label: string }> = [
  { value: 'N', label: '正北' },
  { value: 'NE', label: '东北' },
  { value: 'E', label: '正东' },
  { value: 'SE', label: '东南' },
  { value: 'S', label: '正南' },
  { value: 'SW', label: '西南' },
  { value: 'W', label: '正西' },
  { value: 'NW', label: '西北' },
];

const OCCUPATION_PRESETS = ['医护医疗', '体制公职', '技术研发', '自由/销售', '自营创业'];

const MARITAL_OPTIONS: Array<{ value: MaritalStatus; label: string }> = [
  { value: 'single', label: '单身未婚' },
  { value: 'dating', label: '恋爱中' },
  { value: 'married', label: '已婚' },
  { value: 'divorced', label: '离异' },
];

const LIVING_OPTIONS: Array<{ value: LivingArrangement; label: string }> = [
  { value: 'alone', label: '独居' },
  { value: 'with_parents', label: '与父母同住' },
  { value: 'with_partner', label: '与伴侣同住' },
  { value: 'shared', label: '合租/宿舍' },
];

const HAIR_OPTIONS: Array<{ value: HairWhorlType; label: string }> = [
  { value: 'center_left', label: '单旋居中/偏左' },
  { value: 'right', label: '单旋偏右' },
  { value: 'double', label: '双旋及以上' },
];

const BODY_OPTIONS: Array<{ value: BodyTypeElement; label: string }> = [
  { value: 'wood', label: '木·偏瘦修长' },
  { value: 'fire', label: '火·精干面赤' },
  { value: 'earth', label: '土·厚重圆实' },
  { value: 'metal', label: '金·方正白净' },
  { value: 'water', label: '水·圆润丰盈' },
];

const COMPLEXION_OPTIONS: Array<{ value: ComplexionType; label: string }> = [
  { value: 'bright', label: '黄润明朗' },
  { value: 'normal', label: '平正如常' },
  { value: 'dull', label: '晦暗疲倦' },
];

function countFilledFields(input: SancaiInput): number {
  const h = input.human;
  const g = input.geo;
  let n = 0;
  if (h?.occupation?.trim()) n += 1;
  if (h?.maritalStatus) n += 1;
  if (h?.livingArrangement) n += 1;
  if (h?.familyRole) n += 1;
  if (h?.pastMilestones?.trim()) n += 1;
  if (h?.currentConcern?.trim()) n += 1;
  if (h?.hairWhorl) n += 1;
  if (h?.bodyType) n += 1;
  if (h?.complexion) n += 1;
  if (g?.currentProvince || g?.currentCity) n += 1;
  if (g?.bedroomDir) n += 1;
  if (g?.kitchenDir) n += 1;
  if (g?.toiletDir) n += 1;
  if (g?.doorDir) n += 1;
  if (g?.deskFacing) n += 1;
  if (g?.bedHeadDir) n += 1;
  return n;
}

export default function SancaiDrawer({
  chart,
  value,
  onChange,
  onRunSancai,
  disabled,
}: SancaiDrawerProps) {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('human');
  const [showAppearance, setShowAppearance] = useState(false);
  const [activeTool, setActiveTool] = useState<RoomTool>('bedroomDir');

  const human = value.human ?? {};
  const geo = value.geo ?? {};
  const filledCount = useMemo(() => countFilledFields(value), [value]);
  const analysis = useMemo(() => analyzeSancai(chart, value), [chart, value]);

  const updateHuman = (patch: Partial<HumanProfile>) => {
    onChange({ ...value, human: { ...human, ...patch } });
  };

  const updateGeo = (patch: Partial<GeoProfile>) => {
    onChange({ ...value, geo: { ...geo, ...patch } });
  };

  const currentProvinceObj = PROVINCES.find(p => p.name === geo.currentProvince);

  const handleGridCellClick = (dir: Direction9) => {
    const prev = geo[activeTool];
    updateGeo({ [activeTool]: prev === dir ? '' : dir });
  };

  const chipStyle = (active: boolean) => ({
    padding: '3px 8px',
    borderRadius: 'var(--r-sm)',
    fontSize: '11px',
    fontWeight: active ? 600 : 400,
    color: active ? 'var(--ac-dim)' : 'var(--tx-2)',
    background: active ? 'var(--ac-bg)' : 'var(--bg-0)',
    border: `1px solid ${active ? 'var(--ac-bdr)' : 'var(--bdr)'}`,
    cursor: 'pointer',
    transition: 'all 0.12s',
  });

  const labelStyle = {
    fontSize: '11px',
    fontWeight: 600,
    color: 'var(--tx-1)',
    marginBottom: '5px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '6px',
  } as const;

  const hexSummaryLabel = analysis.yangzhaiHexagram
    ? analysis.yangzhaiHexagram.isCenter
      ? '卧室：中宫'
      : `阳宅：${analysis.yangzhaiHexagram.name} ${analysis.yangzhaiHexagram.symbol}`
    : null;

  return (
    <div
      style={{
        marginBottom: '10px',
        border: `1px solid ${expanded || filledCount > 0 ? 'var(--ac-bdr)' : 'var(--bdr-med)'}`,
        borderRadius: 'var(--r-sm)',
        background: 'var(--bg-0)',
        flexShrink: 0,
      }}
    >
      {/* 折叠头 */}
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
              color: 'var(--ac-dim)',
              background: 'var(--ac-bg)',
              border: '1px solid var(--ac-bdr)',
              borderRadius: '2px',
              padding: '0 5px',
              lineHeight: '16px',
              flexShrink: 0,
            }}
          >
            三才
          </span>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--tx-0)' }}>
            人 · 地合参档案
          </span>
          {hexSummaryLabel ? (
            <span style={{ fontSize: '11px', color: 'var(--ac-dim)', fontWeight: 500 }}>
              {hexSummaryLabel}
            </span>
          ) : filledCount > 0 ? (
            <span style={{ fontSize: '11px', color: 'var(--lu)', fontWeight: 500 }}>
              已填 {filledCount} 项（自动带入解盘）
            </span>
          ) : (
            <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>
              选填现实处境与阳宅方位，解出同盘不同命
            </span>
          )}
        </div>
        <span style={{ fontSize: '11px', color: 'var(--tx-2)', flexShrink: 0 }}>
          {expanded ? '收起 ▴' : '展开填写 ▾'}
        </span>
      </button>

      {/* 展开内容 */}
      {expanded && (
        <div
          style={{
            borderTop: '1px solid var(--bdr)',
            background: 'var(--surface)',
            padding: '10px',
            borderBottomLeftRadius: 'var(--r-sm)',
            borderBottomRightRadius: 'var(--r-sm)',
          }}
        >
          {/* 人/地双页签 */}
          <div
            style={{
              display: 'flex',
              gap: '6px',
              marginBottom: '10px',
              borderBottom: '1px solid var(--bdr)',
              paddingBottom: '8px',
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('human')}
              style={{
                flex: 1,
                padding: '5px 8px',
                borderRadius: 'var(--r-sm)',
                fontSize: '11.5px',
                fontWeight: activeTab === 'human' ? 600 : 400,
                background: activeTab === 'human' ? 'var(--ac-bg)' : 'var(--bg-0)',
                color: activeTab === 'human' ? 'var(--ac-dim)' : 'var(--tx-2)',
                border: `1px solid ${activeTab === 'human' ? 'var(--ac-bdr)' : 'var(--bdr)'}`,
                cursor: 'pointer',
              }}
            >
              人 · 人事与人相
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('geo')}
              style={{
                flex: 1,
                padding: '5px 8px',
                borderRadius: 'var(--r-sm)',
                fontSize: '11.5px',
                fontWeight: activeTab === 'geo' ? 600 : 400,
                background: activeTab === 'geo' ? 'var(--ac-bg)' : 'var(--bg-0)',
                color: activeTab === 'geo' ? 'var(--ac-dim)' : 'var(--tx-2)',
                border: `1px solid ${activeTab === 'geo' ? 'var(--ac-bdr)' : 'var(--bdr)'}`,
                cursor: 'pointer',
              }}
            >
              地 · 阳宅与方位
            </button>
          </div>

          <div style={{ maxHeight: '340px', overflowY: 'auto', paddingRight: '2px' }}>
            {activeTab === 'human' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* 家庭名位（上卦） */}
                <div>
                  <div style={labelStyle}>
                    <span>家庭名位角色</span>
                    <span style={{ fontSize: '10px', fontWeight: 400, color: 'var(--tx-3)' }}>
                      用于推演《地脉道》阳宅卦上卦
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px' }}>
                    {TRIGRAM_ROLE_OPTIONS.map(opt => {
                      const active = human.familyRole === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => updateHuman({ familyRole: active ? '' : opt.key })}
                          style={{
                            ...chipStyle(active),
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            textAlign: 'left',
                            padding: '4px 7px',
                          }}
                        >
                          <span>{opt.label}</span>
                          <span style={{ fontSize: '9.5px', color: 'var(--tx-3)' }}>{opt.hint.replace('本位：', '')}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 当前职业 */}
                <div>
                  <div style={labelStyle}>
                    <span>当前职业 / 行业</span>
                  </div>
                  <input
                    type="text"
                    value={human.occupation ?? ''}
                    onChange={e => updateHuman({ occupation: e.target.value })}
                    placeholder="如：公立医院护士、软件开发、外贸销售…"
                    className="input-base"
                    style={{ fontSize: '12px', padding: '5px 8px', marginBottom: '5px' }}
                  />
                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                    {OCCUPATION_PRESETS.map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => updateHuman({ occupation: human.occupation === p ? '' : p })}
                        style={chipStyle(human.occupation === p)}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 婚恋与居住 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <div style={labelStyle}><span>婚恋状态</span></div>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {MARITAL_OPTIONS.map(m => (
                        <button
                          key={m.value}
                          type="button"
                          onClick={() => updateHuman({ maritalStatus: human.maritalStatus === m.value ? '' : m.value })}
                          style={chipStyle(human.maritalStatus === m.value)}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div style={labelStyle}><span>居住情况</span></div>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {LIVING_OPTIONS.map(l => (
                        <button
                          key={l.value}
                          type="button"
                          onClick={() => updateHuman({ livingArrangement: human.livingArrangement === l.value ? '' : l.value })}
                          style={chipStyle(human.livingArrangement === l.value)}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 过往大事与当下困惑 */}
                <div>
                  <div style={labelStyle}>
                    <span>过往大事锚点（选填）</span>
                    <span style={{ fontSize: '10px', fontWeight: 400, color: 'var(--tx-3)' }}>流年校盘极有用</span>
                  </div>
                  <input
                    type="text"
                    value={human.pastMilestones ?? ''}
                    onChange={e => updateHuman({ pastMilestones: e.target.value })}
                    placeholder="如：2018出车祸、2024年底被辞退拿赔偿…"
                    className="input-base"
                    style={{ fontSize: '12px', padding: '5px 8px' }}
                  />
                </div>

                <div>
                  <div style={labelStyle}><span>当下最纠结的事（选填）</span></div>
                  <input
                    type="text"
                    value={human.currentConcern ?? ''}
                    onChange={e => updateHuman({ currentConcern: e.target.value })}
                    placeholder="如：备考编制、跟家里催婚吵架、考虑换城市…"
                    className="input-base"
                    style={{ fontSize: '12px', padding: '5px 8px' }}
                  />
                </div>

                {/* 轻量人相自检折叠行 */}
                <div style={{ borderTop: '1px dashed var(--bdr-med)', paddingTop: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowAppearance(v => !v)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: '11px',
                      fontWeight: 600,
                      color: 'var(--ac-dim)',
                      cursor: 'pointer',
                    }}
                  >
                    {showAppearance ? '▾ 收起人相自检（发旋 · 五形 · 气色）' : '▸ 展开人相自检（发旋定生时 · 五形 · 气色）'}
                  </button>

                  {showAppearance && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                      <div>
                        <div style={labelStyle}>
                          <span>头顶发旋（从后脑勺看）</span>
                        </div>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {HAIR_OPTIONS.map(h => (
                            <button
                              key={h.value}
                              type="button"
                              onClick={() => updateHuman({ hairWhorl: human.hairWhorl === h.value ? '' : h.value })}
                              style={chipStyle(human.hairWhorl === h.value)}
                            >
                              {h.label}
                            </button>
                          ))}
                        </div>
                        {analysis.hairWhorlCheck && (
                          <div
                            style={{
                              marginTop: '5px',
                              padding: '5px 8px',
                              borderRadius: 'var(--r-xs)',
                              fontSize: '11px',
                              background: analysis.hairWhorlCheck.matched ? 'rgba(42,110,73,0.08)' : 'rgba(166,52,41,0.08)',
                              color: analysis.hairWhorlCheck.matched ? 'var(--lu)' : 'var(--ji)',
                              border: `1px solid ${analysis.hairWhorlCheck.matched ? 'rgba(42,110,73,0.24)' : 'rgba(166,52,41,0.24)'}`,
                            }}
                          >
                            {analysis.hairWhorlCheck.message}
                          </div>
                        )}
                      </div>

                      <div>
                        <div style={labelStyle}><span>五形体格</span></div>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {BODY_OPTIONS.map(b => (
                            <button
                              key={b.value}
                              type="button"
                              onClick={() => updateHuman({ bodyType: human.bodyType === b.value ? '' : b.value })}
                              style={chipStyle(human.bodyType === b.value)}
                            >
                              {b.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div style={labelStyle}><span>近期气色</span></div>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {COMPLEXION_OPTIONS.map(c => (
                            <button
                              key={c.value}
                              type="button"
                              onClick={() => updateHuman({ complexion: human.complexion === c.value ? '' : c.value })}
                              style={chipStyle(human.complexion === c.value)}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* 现居城市 */}
                <div>
                  <div style={labelStyle}>
                    <span>现居省市（大地理发展方位）</span>
                    {!chart.birthInfo.province && !chart.birthInfo.city && (
                      <span style={{ fontSize: '10px', fontWeight: 400, color: 'var(--tx-3)' }}>
                        出生城市未填时仅作记录
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <select
                      value={geo.currentProvince ?? ''}
                      onChange={e => {
                        const prov = e.target.value;
                        const pObj = PROVINCES.find(p => p.name === prov);
                        updateGeo({
                          currentProvince: prov,
                          currentCity: pObj?.cities[0]?.name ?? '',
                        });
                      }}
                      className="input-base"
                      style={{ fontSize: '12px', padding: '5px 6px' }}
                    >
                      <option value="">选择现居省/直辖市</option>
                      {PROVINCES.map(p => (
                        <option key={p.name} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                    <select
                      value={geo.currentCity ?? ''}
                      onChange={e => updateGeo({ currentCity: e.target.value })}
                      disabled={!currentProvinceObj}
                      className="input-base"
                      style={{ fontSize: '12px', padding: '5px 6px' }}
                    >
                      <option value="">选择城市</option>
                      {(currentProvinceObj?.cities ?? []).map(c => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  {analysis.cityMigration && (
                    <div
                      style={{
                        marginTop: '6px',
                        padding: '6px 8px',
                        borderRadius: 'var(--r-xs)',
                        fontSize: '11px',
                        lineHeight: 1.55,
                        background: 'var(--bg-0)',
                        border: '1px solid var(--bdr-med)',
                        color: 'var(--tx-1)',
                      }}
                    >
                      {analysis.cityMigration.effectSummary}
                    </div>
                  )}
                </div>

                {/* 3x3 阳宅九宫点选器 */}
                <div>
                  <div style={labelStyle}>
                    <span>阳宅九宫方位点选（上南下北）</span>
                    <span style={{ fontSize: '10px', fontWeight: 400, color: 'var(--tx-3)' }}>
                      先选部位再点格子
                    </span>
                  </div>

                  {/* 工具切换 */}
                  <div style={{ display: 'flex', gap: '4px', marginBottom: '6px', flexWrap: 'wrap' }}>
                    {ROOM_TOOLS.map(tool => {
                      const active = activeTool === tool.key;
                      const currentVal = geo[tool.key];
                      return (
                        <button
                          key={tool.key}
                          type="button"
                          onClick={() => setActiveTool(tool.key)}
                          style={{
                            padding: '3px 8px',
                            borderRadius: 'var(--r-sm)',
                            fontSize: '11px',
                            fontWeight: active ? 700 : 500,
                            color: active ? tool.color : 'var(--tx-2)',
                            background: active ? tool.bg : 'var(--bg-0)',
                            border: `1px solid ${active ? tool.bdr : 'var(--bdr)'}`,
                            cursor: 'pointer',
                          }}
                        >
                          {tool.label}
                          {currentVal ? `·${DIRECTION_LABELS[currentVal]}` : ''}
                        </button>
                      );
                    })}
                  </div>

                  {/* 九宫格 */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '4px' }}>
                    {NINE_GRID.map(cell => {
                      const isTarget = geo[activeTool] === cell.dir;
                      const badges = ROOM_TOOLS.filter(t => geo[t.key] === cell.dir);
                      return (
                        <button
                          key={cell.dir}
                          type="button"
                          onClick={() => handleGridCellClick(cell.dir)}
                          style={{
                            minHeight: '46px',
                            padding: '4px 5px',
                            borderRadius: 'var(--r-xs)',
                            background: isTarget ? 'var(--ac-bg)' : 'var(--bg-0)',
                            border: `1px solid ${isTarget ? 'var(--ac-bdr)' : 'var(--bdr-med)'}`,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '10.5px', color: 'var(--tx-1)' }}>
                            <span style={{ fontWeight: 600 }}>{cell.label}</span>
                            <span style={{ fontSize: '9.5px', color: 'var(--tx-3)' }}>{cell.trigram}</span>
                          </div>
                          <div style={{ display: 'flex', gap: '2px', flexWrap: 'wrap', justifyContent: 'center', minHeight: '16px' }}>
                            {badges.map(b => (
                              <span
                                key={b.key}
                                style={{
                                  fontSize: '9.5px',
                                  fontWeight: 700,
                                  color: b.color,
                                  background: b.bg,
                                  border: `1px solid ${b.bdr}`,
                                  borderRadius: '2px',
                                  padding: '0 3px',
                                  lineHeight: '14px',
                                }}
                              >
                                {b.short}
                              </span>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 书桌 & 床头朝向 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  <div>
                    <div style={labelStyle}><span>书桌朝向</span></div>
                    <select
                      value={geo.deskFacing ?? ''}
                      onChange={e => updateGeo({ deskFacing: e.target.value as Direction8 | '' })}
                      className="input-base"
                      style={{ fontSize: '12px', padding: '4px 6px' }}
                    >
                      <option value="">未填写</option>
                      {DIR8_OPTIONS.map(d => (
                        <option key={d.value} value={d.value}>{d.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div style={labelStyle}><span>床头朝向</span></div>
                    <select
                      value={geo.bedHeadDir ?? ''}
                      onChange={e => updateGeo({ bedHeadDir: e.target.value as Direction8 | '' })}
                      className="input-base"
                      style={{ fontSize: '12px', padding: '4px 6px' }}
                    >
                      <option value="">未填写</option>
                      {DIR8_OPTIONS.map(d => (
                        <option key={d.value} value={d.value}>{d.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 实时确定性诊断预览卡 */}
                <div
                  style={{
                    padding: '8px 9px',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--bg-0)',
                    border: '1px solid var(--bdr-med)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--ac-dim)' }}>
                    地脉即时推演
                  </div>

                  {analysis.yangzhaiHexagram ? (
                    analysis.yangzhaiHexagram.isCenter ? (
                      <div style={{ fontSize: '11px', color: 'var(--ji)', lineHeight: 1.5 }}>
                        {analysis.yangzhaiHexagram.advice}
                      </div>
                    ) : (
                      <div style={{ fontSize: '11px', lineHeight: 1.55, color: 'var(--tx-1)' }}>
                        <div>
                          <strong>
                            {analysis.yangzhaiHexagram.name} {analysis.yangzhaiHexagram.symbol}
                          </strong>
                          <span style={{ color: 'var(--tx-3)', marginLeft: '6px' }}>
                            （{analysis.yangzhaiHexagram.roleLabel} 居 {analysis.yangzhaiHexagram.directionLabel} ·{' '}
                            {analysis.yangzhaiHexagram.isAligned ? '正位' : '未居本位'}）
                          </span>
                        </div>
                        <div style={{ color: 'var(--tx-2)', marginTop: '2px' }}>
                          {analysis.yangzhaiHexagram.advice}
                        </div>
                      </div>
                    )
                  ) : geo.bedroomDir && geo.bedroomDir !== 'CENTER' && !human.familyRole ? (
                    <div style={{ fontSize: '11px', color: 'var(--tx-2)' }}>
                      已选卧室「{DIRECTION_LABELS[geo.bedroomDir]}」，切到【人 · 人事与人相】点选「家庭名位角色」即可立刻排出 64 卦阳宅局。
                    </div>
                  ) : null}

                  {analysis.kitchenToiletAlerts.map((al, idx) => (
                    <div
                      key={idx}
                      style={{
                        fontSize: '11px',
                        lineHeight: 1.5,
                        color: al.level === 'high' ? 'var(--ji)' : 'var(--ac-dim)',
                      }}
                    >
                      ⚠ <strong>{al.title}</strong>：{al.detail}
                    </div>
                  ))}

                  <div style={{ fontSize: '11px', lineHeight: 1.55, color: 'var(--tx-2)' }}>
                    {analysis.chartDirections.keDirection && (
                      <div>
                        · 科甲书桌方：<strong>{analysis.chartDirections.keDirection.directionLabel}</strong>
                        {analysis.chartDirections.keDirection.hasJiInSamePalace ? '（同宫见忌慎用）' : `（${analysis.chartDirections.keDirection.palaceName}）`}
                      </div>
                    )}
                    {analysis.chartDirections.luDirections.length > 0 && (
                      <div>
                        · 求财禄方：<strong>{analysis.chartDirections.luDirections.map(d => d.directionLabel).join(' / ')}</strong>
                      </div>
                    )}
                    {analysis.chartDirections.jiDirections.length > 0 && (
                      <div>
                        · 本盘避忌方：<strong>{analysis.chartDirections.jiDirections.map(d => d.directionLabel).join(' / ')}</strong>
                      </div>
                    )}
                    {analysis.chartDirections.geoCrossChecks.map((chk, idx) => (
                      <div key={idx} style={{ color: 'var(--tx-1)' }}>· {chk}</div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 底部操作栏 */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              marginTop: '10px',
              paddingTop: '8px',
              borderTop: '1px solid var(--bdr)',
            }}
          >
            <button
              type="button"
              onClick={() => onChange({})}
              disabled={disabled || filledCount === 0}
              style={{
                background: 'none',
                border: 'none',
                padding: '4px 6px',
                fontSize: '11px',
                color: filledCount === 0 ? 'var(--tx-3)' : 'var(--tx-2)',
                cursor: disabled || filledCount === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              清空人地档案
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setExpanded(false);
                onRunSancai?.();
              }}
              className="btn-primary"
              style={{ padding: '6px 12px', fontSize: '11.5px', opacity: disabled ? 0.6 : 1 }}
            >
              带入人地档案 · 三才合参解盘
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
