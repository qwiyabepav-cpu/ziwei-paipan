'use client';
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import type { ZiweiChart, Palace, Star } from '@/lib/ziwei/types';
import type { Pattern } from '@/lib/ziwei/patterns';
import type { KnowledgeCitation, KnowledgeTier } from '@/lib/ziwei/knowledge';
import type { SancaiInput } from '@/lib/ziwei/sancai';
import { generateChart } from '@/lib/ziwei/algorithm';
import { formToBirthInfo } from '@/lib/ziwei/share';
import type { HistoryEntry } from '@/lib/ziwei/history';
import type { SynastryRelation } from '@/lib/ziwei/synastry';
import type { RedTeamAuditResult } from '@/lib/ziwei/redteam-audit';
import type { CouncilMode, CouncilStageEvent } from '@/lib/server/council';
import type { ChatMessageStored } from '@/lib/sync/types';
import { buildProfileChartKey } from '@/lib/sync/types';
import { BRANCHES } from '@/lib/ziwei/constants';
import { formatLunarMonth, type TimeView } from '@/lib/ziwei/transit';
import { clientApiFetch } from '@/lib/client/api';
import { useSyncEngineOptional } from '@/lib/client/sync';
import TaijiIcon from '@/components/ui/TaijiIcon';
import SancaiDrawer from '@/components/insight/SancaiDrawer';
import SynastryDrawer from '@/components/insight/SynastryDrawer';

// ─── 类型 ────────────────────────────────────────────────
type Message = ChatMessageStored & {
  audit?: RedTeamAuditResult;
};

const INTERPRET_MODE_STORAGE_KEY = 'ziwei_interpret_mode';

export interface FocusState {
  type: 'palace' | 'star' | 'sihua' | 'pattern';
  label: string;
  palace?: Palace;
  star?: Star;
  starName?: string;
  siHua?: string;
  pattern?: Pattern;
}

// ─── 宫位职责说明 ─────────────────────────────────────────
const PALACE_ROLES: Record<string, string> = {
  '命宫': '自我、性格、先天格局',
  '兄弟宫': '兄弟关系、合伙人',
  '夫妻宫': '感情关系、婚姻状态',
  '子女宫': '子女缘分、下属关系',
  '财帛宫': '财运来源、收入方式',
  '疾厄宫': '身体健康、意外',
  '迁移宫': '外出机遇、人际格局',
  '交友宫': '朋友圈、贵人与小人',
  '官禄宫': '事业成就、社会地位',
  '田宅宫': '不动产、家庭环境',
  '福德宫': '精神享受、内心福分',
  '父母宫': '父母关系、文书契约',
};

// ─── Prompt 构造 ──────────────────────────────────────────
const SECTION_FORMAT_RULE = `请严格按以下 6 段独占一行的标题输出（每段标题必须完全保留 **【标题】** 格式，不要漏掉或改写括号）：
**【一句话结论】**
**【核心判断】**
**【命盘依据】**
**【避坑雷区】**
**【破局行动】**
**【继续追问】**`;

const TOPIC_PROMPTS: Record<string, string> = {
  overview: `请以倪师铁口直断风格做全盘总纲定性（严禁和稀泥、严禁「好坏参半/只要努力」套话），按以下结构输出：

**【一句话结论】**
一句话直接给此盘盖棺定论（格局高低、最适合走哪条主线、一生最大成败关键）。

**【核心判断】**
列出 3-5 条本盘最抓要害的铁断，每条以"◎"开头：必须直指本盘最强的 1-2 张王牌、最致命的 1-2 个病灶、以及点名「一生最起势大限 vs 最易翻车大限（写出具体岁数与干支）」与「当前大限该攻还是该守」。

**【命盘依据】**
围绕命宫、三方四正、空宫借星（若有）、生年四化与煞星庙陷逐一落地取象，并自然引用检索到的倪海夏原话（如 [P11]）。

**【避坑雷区】**
列出 2-3 条此盘最容易真实踩进去的人间坑（具体到合伙/借贷/感情/脾气/健康诱因，不准写泛泛提醒），以"⚠"开头。

**【破局行动】**
给出 2-3 条直接选边站、今天就能落地的取舍与破局法则（含明确「别碰什么」），以"→"开头。

**【继续追问】**
给出 2-3 个直指当前大限痛点的追问问题。`,

  love: `请以倪师铁口直断风格批断感情与婚姻，必须明确给出以下硬结论（严禁「顺中有变、互相理解即可」）：
1. 宜早婚还是宜晚婚，给出原因与年龄/大限窗口；
2. 配偶性格画像（强势/依赖/务实/孤僻等）以及两人最容易爆雷的具体摩擦场景（如财务控制、冷战沟通、聚少离多、长辈/第三者介入等）；
3. 直接点出感情最易生变或动婚的具体大限/流年特征，以及选对人/保婚姻的实操铁律。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`,

  career: `请以倪师铁口直断风格批断事业与仕途，必须强制定性并选边排序（严禁「打工创业都可以」）：
1. 强制在「体制/大平台打工」「靠一技之长/专业顾问」「独立创业/合伙掌权」三者中排出【首选 > 次选 > 绝对排除】顺序，写清为什么；
2. 点明最适配的具体岗位角色与行业属性（结合官禄/命/迁/财星曜四化取象，如武职工程、文教企划、财务法律、一线开拓、幕后操盘等）；
3. 钉死当前大限与下一大限的进退节奏（何时宜蛰伏攒资历、何时可跳槽/立门户）、贵人与小人在盘中的落宫特征。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`,

  wealth: `请以倪师铁口直断风格批断一生财运，必须直接拍板（严禁「正偏财都不错注意理财」）：
1. 定性主财引擎到底靠「正财薪水」「专业高溢价」「经商博弈套利」还是「不动产/长线资产沉淀」，并明确点出「绝对不能碰的来财方式（如短线投机/重资产加杠杆/熟人合伙）」；
2. 直指命盘里最具体的破财、漏财漏洞（担保借贷、合伙分账、冲动花销、家人房产拖累或忌冲财福田等）；
3. 给出此生最能聚财的起势大限，以及三条守财/生财硬规矩。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`,

  health: `请结合疾厄宫、命宫、福德宫（及父疾线/兄友线）与倪师中医五行取象，铁口直断健康隐患（严禁「注意饮食作息多运动」这种废话）：
1. 直接点名最需要盯紧的 1-2 个具体脏腑与系统（如肝胆气滞、脾胃运化、心血血压、肺呼吸、肾泌尿生殖、神经睡眠或筋骨外伤等）；
2. 指出本盘特有的性格或作息诱因（例如哪颗星化忌/逢煞导致长期憋气、熬夜耗血、过劳或情绪内耗）；
3. 点出煞忌重逢易发波折的大限/流年信号，并给出具体的医学排查方向与日常调理对策。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`,

  personality: `请以倪师犀利风格拆穿性格底色（严禁堆砌「外柔内刚、聪明善良」等好话）：
1. 直接拆穿「外在人设（命宫/迁移宫给外人看的模样）」与「骨子里真实执念（福德/疾厄/身宫独处时的底色）」之间的反差；
2. 指出最值钱、能拿去安身立命的 1-2 个性格武器；
3. 毫不客气点破最容易让命主吃暗亏、误大事的 1-2 个性格死穴（如好面子硬扛、多疑试探、急躁先呛人、耳根软易被情绪绑架等），并给出具体的自控刹车招。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`,

  sancai: `请结合本命盘「天（1/3）」+ 已提供的「人（人事与人相 · 1/3）」+「地（阳宅九宫卦、厨厕、城市与命盘方位 · 1/3）」做倪海厦三才合参深度精批（严禁忽略用户已填写的职业/婚恋/过往大事与阳宅现状；若某项未填则先基于天盘与十二地支方位给出可落地的「人事+阳宅」调配方案，并点出最值得补充的 1–2 项信息）：
1. 天盘定性：先拍板命局与当前大限的核心病灶、王牌与起势时间窗口；
2. 人事应象与校核：对照命主的职业、婚恋、居住状态、过往大事与发旋/气色自检，拆解「命格之象」如何在现实生活里落地应验；
3. 地脉阳宅与方位调理：严格依后端算出的《地脉道》阳宅卦、厨厕告警、城市迁徙方位与命盘科/禄/延年/避忌方位，说清现住格局在放大什么问题、卧室/书桌/床头/城市方向该怎么调；
4. 人地双轨破局：给出具体能直接执行的「人事行动（人间道）」与「居住/方位调整（地脉道）」。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`,

  synastry: `请严格采信后端已算出的【双盘合参确定性诊断底稿】，做宗师级双盘合参铁口直断（严禁模棱两可、严禁无视另一方大限压力）：
1. 先用一句话拍板两人属于哪种宿缘关系，以及这段关系最核心的吸引力与互相折磨死结在哪里；
2. 逐条拆解命身轴线互扣（如命迁互换、双身入夫妻对冲）、双煞/情绪机制碰撞（谁在讲理控制、谁在内耗憋怨）、双方大限节奏同步与近四年共同高危爆破年份；
3. 给出双方各自必须收掉的性格棱角、是否适合进一步捆绑（领证/合居/合伙）的时间红线与具体破局规矩。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`,
};

function buildViewDirective(
  view: TimeView,
  liunianYear: number,
  liuyueMonth: number,
  liuriDate: string,
  liushiHour: number,
): string {
  if (view === 'daxian') {
    return `\n\n【当前视图强约束】命主当前正在看「当前大限」视图，请务必重点结合当前大限宫位与大限干四化叠加本命断吉凶，明确拍板此限该进攻还是防守。`;
  }
  if (view === 'liunian') {
    return `\n\n【当前视图强约束】命主当前正在看「${liunianYear}年流年」视图，请把${liunianYear}年流年太岁宫、斗君落宫与流年四化落宫的吉凶直断出来，别只复述本命。`;
  }
  if (view === 'liuyue') {
    return `\n\n【当前视图强约束】命主当前正在看「${liunianYear}年${formatLunarMonth(liuyueMonth)}流月」视图，请直接依流年斗君顺行落入的流月宫位及三方四正、流年四化，拍板本月顺逆与行事宜忌。`;
  }
  if (view === 'liuri') {
    return `\n\n【当前视图强约束】命主当前正在看「${liuriDate} 流日」视图，请以流月顺行至当日落宫的星曜格局与冲合为主断今日吉凶（日干四化作辅助参考），直接给出今日宜忌。`;
  }
  if (view === 'liushi') {
    return `\n\n【当前视图强约束】命主当前正在看「${liuriDate} ${BRANCHES[liushiHour]}时 流时」视图，请以流日顺行至${BRANCHES[liushiHour]}时落宫星曜为主断此时段利弊（时干四化作辅助参考），说明当下适合推进还是避让。`;
  }
  return '';
}

const TOPICS = [
  { key: 'overview', label: '命格总览' },
  { key: 'love', label: '感情' },
  { key: 'career', label: '事业' },
  { key: 'wealth', label: '财运' },
  { key: 'health', label: '健康' },
  { key: 'personality', label: '性格' },
  { key: 'sancai', label: '三才合参' },
] as const;

// ─── AI 内容渲染 ──────────────────────────────────────────
function AiContent({ text, streaming }: { text: string; streaming?: boolean }) {
  const lines = text.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
      {lines.map((line, i) => {
        const sectionMatch = line.match(/^\*\*【(.+?)】\*\*$/);
        if (sectionMatch) {
          return (
            <div
              key={i}
              style={{
                marginTop: i === 0 ? 0 : '14px',
                marginBottom: '4px',
                borderLeft: '2.5px solid var(--ac)',
                paddingLeft: '8px',
              }}
            >
              <span
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--ac-dim)',
                  letterSpacing: '0.06em',
                }}
              >
                【{sectionMatch[1]}】
              </span>
            </div>
          );
        }
        if (line.trim() === '') return <div key={i} style={{ height: '4px' }} />;
        const parts = line.split(/\*\*(.+?)\*\*/);
        return (
          <div key={i} style={{ fontSize: '13px', lineHeight: 1.72, color: 'var(--tx-1)' }}>
            {parts.map((part, j) =>
              j % 2 === 0 ? (
                <span key={j}>{part}</span>
              ) : (
                <strong key={j} style={{ fontWeight: 600, color: 'var(--tx-0)' }}>
                  {part}
                </strong>
              ),
            )}
          </div>
        );
      })}
      {streaming && (
        <span
          style={{
            display: 'inline-block',
            width: '7px',
            height: '13px',
            background: 'var(--ac)',
            opacity: 0.55,
            borderRadius: '2px',
            animation: 'pulse 1s ease-in-out infinite',
            verticalAlign: 'middle',
            marginLeft: '2px',
          }}
        />
      )}
    </div>
  );
}

/** 太极思考/加载状态指示器 */
function LoadingSpinner({ label }: { label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--tx-3)', fontSize: '12px', padding: '4px 0' }}>
      <TaijiIcon size={16} spin style={{ color: 'var(--ac)' }} />
      <span>{label}</span>
    </div>
  );
}

const CITATION_TIER_META: Record<KnowledgeTier, { label: string; color: string; bg: string; bdr: string }> = {
  rule:    { label: '通用规则', color: 'var(--ac-dim)', bg: 'var(--ac-bg)',            bdr: 'var(--ac-bdr)' },
  oral:    { label: '口述原话', color: 'var(--quan)',   bg: 'rgba(34,80,140,0.08)',    bdr: 'rgba(34,80,140,0.24)' },
  wisdom:  { label: '处世心法', color: 'var(--lu)',     bg: 'rgba(42,110,73,0.08)',    bdr: 'rgba(42,110,73,0.24)' },
  case:    { label: '参考命例', color: 'var(--tx-3)',   bg: 'var(--bg-1)',             bdr: 'var(--bdr-med)' },
  dimai:   { label: '地脉道',   color: 'var(--ac-dim)', bg: 'var(--ac-bg)',            bdr: 'var(--ac-bdr)' },
  renjian: { label: '人间道',   color: 'var(--lu)',     bg: 'rgba(42,110,73,0.08)',    bdr: 'rgba(42,110,73,0.24)' },
  organ:   { label: '脏腑常识', color: 'var(--seal)',   bg: 'rgba(166,52,41,0.08)',    bdr: 'rgba(166,52,41,0.24)' },
};

/** 默认折叠的原话溯源条，点击展开查看本次检索出的倪师原话与 B 站时间码链接 */
function SourcesBar({ sources }: { sources: KnowledgeCitation[] }) {
  const [expanded, setExpanded] = useState(false);

  const uniqueEpisodes: string[] = [];
  for (const s of sources) {
    if (!uniqueEpisodes.includes(s.episode)) uniqueEpisodes.push(s.episode);
  }
  const epSummary =
    uniqueEpisodes.slice(0, 4).join(' / ') + (uniqueEpisodes.length > 4 ? '…' : '');

  return (
    <div style={{ marginTop: '12px' }}>
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: 'var(--r-sm)',
          border: '1px solid var(--bdr-med)',
          background: 'var(--bg-0)',
          color: 'var(--tx-2)',
          fontSize: '11px',
          cursor: 'pointer',
          transition: 'border-color 0.14s, color 0.14s',
        }}
      >
        <span style={{ color: 'var(--ac-dim)', fontWeight: 600 }}>引</span>
        <span>
          参考 {sources.length} 条原典出处（{epSummary}）
        </span>
        <span style={{ fontSize: '10px', opacity: 0.7 }}>{expanded ? '▴' : '▾'}</span>
      </button>

      {expanded && (
        <div
          style={{
            marginTop: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '8px',
            borderRadius: 'var(--r-sm)',
            background: 'var(--bg-0)',
            border: '1px solid var(--bdr)',
          }}
        >
          {sources.map(src => {
            const meta = CITATION_TIER_META[src.tier] ?? CITATION_TIER_META.oral;
            return (
              <div
                key={src.id}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--bdr-med)',
                  borderRadius: 'var(--r-sm)',
                  padding: '8px 10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    marginBottom: '4px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 600,
                        color: meta.color,
                        background: meta.bg,
                        border: `1px solid ${meta.bdr}`,
                        borderRadius: '2px',
                        padding: '0 5px',
                        lineHeight: '16px',
                        flexShrink: 0,
                      }}
                    >
                      {meta.label}
                    </span>
                    <span
                      style={{
                        fontSize: '11px',
                        color: 'var(--tx-2)',
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {src.episode} · {src.section}
                    </span>
                  </div>

                  {src.bilibiliUrl && (
                    <a
                      href={src.bilibiliUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        fontSize: '10px',
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--quan)',
                        textDecoration: 'none',
                        flexShrink: 0,
                      }}
                    >
                      B站 {src.timestamp ?? '直达'} ↗
                    </a>
                  )}
                </div>

                {(src.tier === 'oral' || src.tier === 'dimai' || src.tier === 'renjian' || src.tier === 'organ') && src.title && (
                  <div
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 600,
                      color: 'var(--tx-0)',
                      marginBottom: '2px',
                    }}
                  >
                    {src.title}
                  </div>
                )}

                <div style={{ fontSize: '11.5px', lineHeight: 1.6, color: 'var(--tx-2)' }}>
                  {src.excerpt}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** 默认折叠的 0-token 红队审计结果徽章，点击展开硬伤与提示明细 */
function AuditBadge({ audit }: { audit: RedTeamAuditResult }) {
  const [expanded, setExpanded] = useState(false);
  const hasErrors = audit.errors.length > 0;
  const hasWarnings = audit.warnings.length > 0;
  const accentColor = hasErrors
    ? 'var(--seal)'
    : hasWarnings
      ? 'var(--ac-dim)'
      : 'var(--lu)';
  const accentBg = hasErrors
    ? 'rgba(166,52,41,0.08)'
    : hasWarnings
      ? 'var(--ac-bg)'
      : 'rgba(42,110,73,0.08)';
  const accentBdr = hasErrors
    ? 'rgba(166,52,41,0.28)'
    : hasWarnings
      ? 'var(--ac-bdr)'
      : 'rgba(42,110,73,0.28)';

  const items = [
    ...audit.errors.map(e => ({ ...e, kind: 'error' as const })),
    ...audit.warnings.map(w => ({ ...w, kind: 'warning' as const })),
  ];

  return (
    <div style={{ marginTop: '8px' }}>
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: 'var(--r-sm)',
          border: `1px solid ${accentBdr}`,
          background: accentBg,
          color: accentColor,
          fontSize: '11px',
          cursor: 'pointer',
          transition: 'opacity 0.14s',
        }}
      >
        <span style={{ fontWeight: 700 }}>{audit.passed ? '审' : '警'}</span>
        <span>
          红队审计 {audit.score}分 · {audit.passed ? '通过' : '拦截'} / {audit.errors.length}项硬伤 / {audit.warnings.length}条提示
        </span>
        <span style={{ fontSize: '10px', opacity: 0.75 }}>{expanded ? '▴' : '▾'}</span>
      </button>

      {expanded && (
        <div
          style={{
            marginTop: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '8px 10px',
            borderRadius: 'var(--r-sm)',
            background: 'var(--bg-0)',
            border: '1px solid var(--bdr)',
          }}
        >
          <div style={{ fontSize: '11px', color: 'var(--tx-2)', fontWeight: 500 }}>
            {audit.summary}
          </div>
          {items.length === 0 ? (
            <div style={{ fontSize: '11px', color: 'var(--lu)' }}>
              星曜庙陷、四化飞星、下一大限风险护栏、巴纳姆黑名单、流派边界与医疗红线均未检出异常。
            </div>
          ) : (
            items.map((item, idx) => {
              const isErr = item.kind === 'error';
              return (
                <div
                  key={`${item.code}-${idx}`}
                  style={{
                    background: 'var(--surface)',
                    border: `1px solid ${isErr ? 'rgba(166,52,41,0.28)' : 'var(--bdr-med)'}`,
                    borderRadius: 'var(--r-sm)',
                    padding: '6px 9px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 600,
                        color: isErr ? 'var(--seal)' : 'var(--ac-dim)',
                        background: isErr ? 'rgba(166,52,41,0.08)' : 'var(--ac-bg)',
                        border: `1px solid ${isErr ? 'rgba(166,52,41,0.24)' : 'var(--ac-bdr)'}`,
                        borderRadius: '2px',
                        padding: '0 5px',
                        lineHeight: '16px',
                      }}
                    >
                      {isErr ? '硬伤' : '提示'}
                    </span>
                    <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--tx-3)' }}>
                      {item.code}
                    </span>
                  </div>
                  <div style={{ fontSize: '11.5px', lineHeight: 1.55, color: 'var(--tx-1)' }}>
                    {item.message}
                  </div>
                  {item.excerpt && (
                    <div style={{ fontSize: '11px', color: 'var(--tx-3)', marginTop: '2px' }}>
                      片段：{item.excerpt}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

/** 宗师会诊 6 阶段实时进度条 */
function CouncilStageStrip({ stage }: { stage: CouncilStageEvent }) {
  const isFallback = stage.status === 'fallback';
  const isRepaired = stage.status === 'repaired';
  const isDone = stage.status === 'done';
  const color = isFallback
    ? 'var(--ac-dim)'
    : isRepaired
      ? 'var(--lu)'
      : isDone
        ? 'var(--lu)'
        : 'var(--ac-dim)';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '5px',
        padding: '7px 10px',
        marginBottom: '8px',
        borderRadius: 'var(--r-sm)',
        background: 'var(--bg-0)',
        border: '1px solid var(--ac-bdr)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '11.5px', color }}>
        {stage.status === 'running' ? (
          <TaijiIcon size={13} spin style={{ color: 'var(--ac)', flexShrink: 0 }} />
        ) : (
          <span style={{ fontWeight: 700, flexShrink: 0 }}>
            {isFallback ? '!' : isRepaired ? '修' : '✓'}
          </span>
        )}
        <span style={{ fontWeight: 600 }}>
          阶段 {stage.stage}/{stage.total}
        </span>
        <span style={{ color: 'var(--tx-2)' }}>{stage.label}</span>
      </div>
      <div style={{ display: 'flex', gap: '3px' }}>
        {Array.from({ length: stage.total }).map((_, idx) => {
          const stepNum = idx + 1;
          const active = stepNum < stage.stage || (stepNum === stage.stage && (isDone || isRepaired));
          const current = stepNum === stage.stage && !isDone && !isRepaired;
          return (
            <div
              key={stepNum}
              style={{
                flex: 1,
                height: '3px',
                borderRadius: '2px',
                background: active
                  ? 'var(--ac)'
                  : current
                    ? isFallback
                      ? 'var(--seal)'
                      : 'var(--ac-bdr)'
                    : 'var(--bdr-med)',
                transition: 'background-color 0.2s',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

// ─── 主组件 ──────────────────────────────────────────────
interface InsightPanelProps {
  chart: ZiweiChart;
  history?: HistoryEntry[];
  view: TimeView;
  liunianYear: number;
  liuyueMonth: number;
  liuriDate: string;
  liushiHour: number;
  focus?: FocusState | null;
  onClearFocus?: () => void;
  sancai?: SancaiInput;
  onSancaiChange?: (next: SancaiInput) => void;
  onOpenSync?: () => void;
}

export default function InsightPanel({
  chart,
  history = [],
  view,
  liunianYear,
  liuyueMonth,
  liuriDate,
  liushiHour,
  focus,
  onClearFocus,
  sancai,
  onSancaiChange,
  onOpenSync,
}: InsightPanelProps) {
  const sync = useSyncEngineOptional();
  const chartKey = buildProfileChartKey(chart);

  const [messages, setMessages] = useState<Message[]>([]);
  const [threadHydrated, setThreadHydrated] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [mode, setMode] = useState<CouncilMode>('fast');
  const [councilStage, setCouncilStage] = useState<CouncilStageEvent | null>(null);
  const [activeTopic, setActiveTopic] = useState<string>('overview');
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [localSancai, setLocalSancai] = useState<SancaiInput>({});
  const [partnerEntryId, setPartnerEntryId] = useState('');
  const [partnerRelation, setPartnerRelation] = useState<SynastryRelation>('love');
  const currentSancai = sancai ?? localSancai;
  const handleSancaiChange = onSancaiChange ?? setLocalSancai;

  const partnerEntry = useMemo(
    () => history.find(e => e.id === partnerEntryId) ?? null,
    [history, partnerEntryId]
  );
  const partnerChart = useMemo(() => {
    if (!partnerEntry) return null;
    try {
      return generateChart(formToBirthInfo(partnerEntry.form));
    } catch {
      return null;
    }
  }, [partnerEntry]);

  const messagesRef = useRef<Message[]>([]);
  const loadingRef = useRef(false);
  const autoLoaded = useRef(false);
  const lastFocusKey = useRef<string>('');
  const lastPromptRef = useRef<{ text: string; hidden: boolean } | null>(null);
  const lastSyncedThreadAtRef = useRef<number>(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    try {
      const savedMode = window.localStorage.getItem(INTERPRET_MODE_STORAGE_KEY);
      if (savedMode === 'council' || savedMode === 'fast') {
        setMode(savedMode);
      }
    } catch {
      // ignore storage errors
    }
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleModeChange = useCallback((nextMode: CouncilMode) => {
    setMode(nextMode);
    try {
      window.localStorage.setItem(INTERPRET_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // 挂载及远程数据同步刷新时，从 IndexedDB / 同步线程恢复本盘 AI 对话记录
  const dataRevision = sync?.dataRevision ?? 0;
  const syncReady = sync ? sync.ready : true;
  const initialSyncDone = sync ? sync.initialSyncDone : true;
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!sync) {
        if (!cancelled) setThreadHydrated(true);
        return;
      }
      if (!sync.ready) return;
      const thread = await sync.getChatThread(chartKey);
      if (cancelled || !mountedRef.current) return;
      if (!loadingRef.current) {
        if (thread && thread.updatedAt >= lastSyncedThreadAtRef.current) {
          lastSyncedThreadAtRef.current = thread.updatedAt;
          if (thread.messages.length > 0) {
            setMessages(thread.messages);
            autoLoaded.current = true;
          }
        } else if (!thread && lastSyncedThreadAtRef.current > 0) {
          setMessages([]);
          autoLoaded.current = true;
        }
      }
      if (sync.initialSyncDone || sync.status === 'offline' || sync.status === 'unpaired' || sync.status === 'error') {
        setThreadHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chartKey, sync, syncReady, initialSyncDone, sync?.status, dataRevision]);

  const persistCompletedMessages = useCallback(
    async (completed: Message[]) => {
      if (!sync || !completed.length) return;
      try {
        const saved = await sync.saveChatThread(chartKey, completed);
        lastSyncedThreadAtRef.current = saved.updatedAt;
      } catch {
        // ignore storage error
      }
    },
    [chartKey, sync],
  );

  const streamResponse = useCallback(
    async (baseMessagesWithUser: Message[]) => {
      setError(false);
      setErrorMessage('');
      setThinking(false);
      setCouncilStage(null);
      const apiMessages = baseMessagesWithUser.map(m => ({ role: m.role, content: m.content }));
      try {
        const res = await clientApiFetch('/api/interpret', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chart,
            messages: apiMessages,
            mode,
            view,
            liunianYear,
            liuyueMonth,
            liuriDate,
            liushiHour,
            ...(currentSancai.human ? { human: currentSancai.human } : {}),
            ...(currentSancai.geo ? { geo: currentSancai.geo } : {}),
            ...(partnerChart
              ? {
                  partnerChart,
                  partnerRelation,
                  partnerLabel: partnerEntry?.label || partnerChart.birthInfo.name,
                }
              : {}),
          }),
        });
        if (!res.ok) {
          let msg = `请求失败 (${res.status})`;
          try {
            const text = await res.text();
            if (text) {
              try {
                const json = JSON.parse(text);
                if (json?.error) msg = json.error;
              } catch {
                msg = text;
              }
            }
          } catch {
            /* ignore */
          }
          throw new Error(msg);
        }
        if (!res.body) throw new Error('无响应流');

        const reader = res.body.getReader();
        if (!mountedRef.current) {
          reader.cancel().catch(() => {});
          return;
        }
        const decoder = new TextDecoder();
        let buffer = '';
        let assistantText = '';
        let receivedSources: KnowledgeCitation[] | undefined;
        let receivedAudit: RedTeamAuditResult | undefined;
        let streamDone = false;

        setMessages([...baseMessagesWithUser, { role: 'assistant', content: '', createdAt: Date.now() }]);

        const processLine = (rawLine: string) => {
          if (!mountedRef.current) return;
          const line = rawLine.trim();
          if (!line.startsWith('data: ')) return;
          const data = line.slice(6).trim();
          if (data === '[DONE]') {
            streamDone = true;
            return;
          }
          let parsed: {
            status?: string;
            error?: string;
            sources?: KnowledgeCitation[];
            councilStage?: CouncilStageEvent;
            delta?: { text?: string };
            replaceText?: string;
            audit?: RedTeamAuditResult;
          } | null = null;
          try {
            parsed = JSON.parse(data);
          } catch {
            return;
          }
          if (!parsed) return;
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (parsed.councilStage) {
            setCouncilStage(parsed.councilStage);
            return;
          }
          if (Array.isArray(parsed.sources)) {
            receivedSources = parsed.sources;
            setMessages(prev => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: 'assistant',
                content: assistantText,
                sources: receivedSources,
                ...(receivedAudit ? { audit: receivedAudit } : {}),
                createdAt: updated[updated.length - 1]?.createdAt ?? Date.now(),
              };
              return updated;
            });
            return;
          }
          if (parsed.status === 'thinking') {
            setThinking(true);
            return;
          }
          if (typeof parsed.replaceText === 'string' && parsed.replaceText.length > 0) {
            setThinking(false);
            assistantText = parsed.replaceText;
            setMessages(prev => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: 'assistant',
                content: assistantText,
                sources: receivedSources,
                ...(receivedAudit ? { audit: receivedAudit } : {}),
                createdAt: updated[updated.length - 1]?.createdAt ?? Date.now(),
              };
              return updated;
            });
            return;
          }
          if (parsed.audit && typeof parsed.audit === 'object') {
            receivedAudit = parsed.audit;
            setMessages(prev => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: 'assistant',
                content: assistantText,
                sources: receivedSources,
                audit: receivedAudit,
                createdAt: updated[updated.length - 1]?.createdAt ?? Date.now(),
              };
              return updated;
            });
            return;
          }
          const delta = parsed.delta?.text ?? '';
          if (delta) {
            setThinking(false);
            assistantText += delta;
            setMessages(prev => {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: 'assistant',
                content: assistantText,
                sources: receivedSources,
                ...(receivedAudit ? { audit: receivedAudit } : {}),
                createdAt: updated[updated.length - 1]?.createdAt ?? Date.now(),
              };
              return updated;
            });
          }
        };

        while (!streamDone) {
          const { done, value } = await reader.read();
          if (!mountedRef.current) {
            reader.cancel().catch(() => {});
            return;
          }
          if (done) {
            buffer += decoder.decode();
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            processLine(line);
            if (streamDone) break;
          }
        }

        if (!mountedRef.current) return;

        if (!streamDone && buffer.trim()) {
          processLine(buffer);
        }

        if (!assistantText.trim()) {
          throw new Error('模型未返回有效内容，请重试');
        }

        const completedMessages: Message[] = [
          ...baseMessagesWithUser,
          {
            role: 'assistant',
            content: assistantText,
            ...(receivedSources ? { sources: receivedSources } : {}),
            ...(receivedAudit ? { audit: receivedAudit } : {}),
            createdAt: Date.now(),
          },
        ];
        setMessages(completedMessages);
        await persistCompletedMessages(completedMessages);
      } catch (err) {
        if (mountedRef.current) {
          setError(true);
          setErrorMessage(err instanceof Error ? err.message : '');
          setMessages(prev => {
            const next = [...prev];
            if (next.length > 0 && next[next.length - 1].role === 'assistant' && !next[next.length - 1].content) {
              next.pop();
            }
            if (next.length > 0 && next[next.length - 1].role === 'user') {
              next.pop();
            }
            return next;
          });
        }
      } finally {
        if (mountedRef.current) {
          setThinking(false);
          setCouncilStage(null);
          setLoading(false);
        }
        loadingRef.current = false;
      }
    },
    [chart, mode, view, liunianYear, liuyueMonth, liuriDate, liushiHour, currentSancai, partnerChart, partnerRelation, partnerEntry, persistCompletedMessages],
  );

  const sendMessage = useCallback(
    (text: string, hidden = false) => {
      if (!text.trim() || loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      lastPromptRef.current = { text, hidden };
      const userMsg: Message = { role: 'user', content: text, hidden, createdAt: Date.now() };
      const nextWithUser = [...messagesRef.current, userMsg];
      setMessages(nextWithUser);
      setInput('');
      void streamResponse(nextWithUser);
    },
    [streamResponse],
  );

  const isDisconnected = Boolean(sync && (sync.status === 'offline' || sync.status === 'unpaired'));

  // 仅当本盘无已缓存对话且当前在线时，自动生成一次命格总览
  useEffect(() => {
    if (!threadHydrated || autoLoaded.current) return;
    if (messagesRef.current.length > 0) {
      autoLoaded.current = true;
      return;
    }
    if (isDisconnected) return;
    autoLoaded.current = true;
    const directive = buildViewDirective(view, liunianYear, liuyueMonth, liuriDate, liushiHour);
    sendMessage(`${TOPIC_PROMPTS.overview}${directive}`, true);
  }, [threadHydrated, isDisconnected, view, liunianYear, liuyueMonth, liuriDate, liushiHour, sendMessage]);

  // 聚焦变化时自动分析
  useEffect(() => {
    if (!focus) return;
    const key = JSON.stringify(focus);
    if (key === lastFocusKey.current) return;
    lastFocusKey.current = key;

    let prompt = '';
    if (focus.type === 'palace' && focus.palace) {
      const p = focus.palace;
      const majorStars = p.stars.filter(s => s.type === 'major');
      const starDesc =
        majorStars.length > 0
          ? majorStars.map(s => `${s.name}${s.siHua ? '化' + s.siHua : ''}`).join('、')
          : '空宫（借对宫）';
      const role = PALACE_ROLES[p.name] ?? '';
      prompt = `请以倪师铁口直断风格直断【${p.name}】（主管：${role}，主星：${starDesc}）。开篇必须先明确拍板此宫的吉凶底色（真吉 / 先难后易 / 表面风光内藏破 / 必须重点避坑），结合三方四正与对宫冲照点出具体会在什么现实生活场景应验、应验在什么大限流年，并给出明确「宜做 / 忌碰」破局法则（严禁「好坏参半」套话）。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`;
    } else if (focus.type === 'star' && focus.star && focus.palace) {
      prompt = `请以倪师铁口直断风格直断【${focus.star.name}】星坐【${focus.palace.name}】${focus.star.siHua ? '化' + focus.star.siHua : ''}的真实力道。开篇先拍板该星在此宫是得位发挥、劳而多功还是受制暗损（严禁模棱两可），说清它会把命主推向哪类具体处境或人际摩擦，并给出明确「宜 / 忌」破局抓手。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`;
    } else if (focus.type === 'sihua' && focus.starName && focus.siHua) {
      const palaceOfStar = focus.palace ?? chart.palaces.find(p => p.stars.some(s => s.name === focus.starName));
      const viewLabel =
        view === 'daxian'
          ? '大限'
          : view === 'liunian' || view === 'liuyue'
            ? '流年'
            : view === 'liuri'
              ? '流日'
              : view === 'liushi'
                ? '流时'
                : '本命';
      prompt = `请以倪师铁口直断风格直断【${viewLabel}${focus.starName}化${focus.siHua}】落入【${palaceOfStar?.name ?? ''}】引发的连锁反应。开篇先定性是真得实利、权责压身、虚名消耗还是实打实的破耗冲克，点明对宫受冲处与最容易在现实中触发的事件类型，并给出具体「宜 / 忌」化解招。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`;
    } else if (focus.type === 'pattern' && focus.pattern) {
      const pat = focus.pattern;
      prompt = `请结合本命盘与当前大限，以倪师铁口直断风格直解格局【${pat.name}】（涉及宫位：${pat.palaces.join('、')}；判定：${pat.description}）。开篇先拍板此格局在本盘究竟是真成大器、带煞反成还是破格漏气（严禁端水），点名成败关键落在哪个宫/哪颗星、哪段大限发力、最忌讳犯哪条忌讳。

${SECTION_FORMAT_RULE}
其中【核心判断】每条以"◎"开头，【避坑雷区】以"⚠"开头，【破局行动】以"→"开头。`;
    }

    if (prompt) {
      const directive = buildViewDirective(view, liunianYear, liuyueMonth, liuriDate, liushiHour);
      sendMessage(`${prompt}${directive}`, true);
    }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleTopicClick = (key: string) => {
    if (loadingRef.current) return;
    setActiveTopic(key);
    const directive = buildViewDirective(view, liunianYear, liuyueMonth, liuriDate, liushiHour);
    sendMessage(`${TOPIC_PROMPTS[key]}${directive}`, true);
  };

  const handleRegenerateOverview = () => {
    if (loadingRef.current) return;
    onClearFocus?.();
    setActiveTopic('overview');
    const directive = buildViewDirective(view, liunianYear, liuyueMonth, liuriDate, liushiHour);
    sendMessage(`${TOPIC_PROMPTS.overview}${directive}`, true);
  };

  const handleRetry = () => {
    setError(false);
    setErrorMessage('');
    const last = lastPromptRef.current;
    if (last) {
      sendMessage(last.text, last.hidden);
    } else {
      const directive = buildViewDirective(view, liunianYear, liuyueMonth, liuriDate, liushiHour);
      sendMessage(`${TOPIC_PROMPTS[activeTopic]}${directive}`, true);
    }
  };

  const handleClear = () => {
    if (loadingRef.current) return;
    setMessages([]);
    setError(false);
    setErrorMessage('');
    lastFocusKey.current = '';
    autoLoaded.current = true;
    onClearFocus?.();
    if (sync) {
      void sync.clearChatThread(chartKey).then(() => {
        lastSyncedThreadAtRef.current = Date.now();
      });
    }
  };

  const getFocusLabel = () => {
    if (!focus) return null;
    if (focus.type === 'palace') return focus.palace?.name;
    if (focus.type === 'star') return `${focus.star?.name} · ${focus.palace?.name}`;
    if (focus.type === 'sihua') return `${focus.starName ?? focus.star?.name ?? ''} 化${focus.siHua}`;
    if (focus.type === 'pattern') return `格局 · ${focus.pattern?.name ?? focus.label}`;
    return focus.label;
  };

  const focusLabel = getFocusLabel();
  const quickQuestions =
    view === 'liushi'
      ? [`${liuriDate} ${BRANCHES[liushiHour]}时流时运势如何？`, '今日流日落宫吉凶？', '当前大限重点？']
      : view === 'liuri'
        ? [`${liuriDate} 流日运势重点？`, '本月斗君流月如何？', '当前大限重点？']
        : view === 'liuyue'
          ? [`${liunianYear}年${formatLunarMonth(liuyueMonth)}流月重点？`, '今年流年整体如何？', '当前大限重点？']
          : view === 'liunian'
            ? [`${liunianYear}年流年重点？`, '感情何时到来？', '当前大限重点？']
            : ['今年财运如何？', '感情何时到来？', '当前大限重点？'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* 离线 / 未配对横幅（保留本地已缓存的 AI 对话历史） */}
      {isDisconnected && (
        <div className="offline-banner">
          <span>当前离线或未连接 Linux 主机，可浏览已缓存解读；联网后可继续追问</span>
          {onOpenSync && (
            <button
              type="button"
              onClick={onOpenSync}
              className="btn-ghost"
              style={{ padding: '2px 8px', fontSize: '11px', flexShrink: 0 }}
            >
              连接设置
            </button>
          )}
        </div>
      )}

      {/* 聚焦面包屑 */}
      {focusLabel && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '6px 11px',
            background: 'var(--ac-bg)',
            border: '1px solid var(--ac-bdr)',
            borderRadius: 'var(--r-sm)',
            marginBottom: '8px',
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: '12px', color: 'var(--ac-dim)', fontWeight: 600 }}>
            当前聚焦：{focusLabel}
          </span>
          <button
            type="button"
            onClick={onClearFocus}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--ac-dim)',
              fontSize: '15px',
              padding: '0 4px',
              opacity: 0.7,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* 主题切换条 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '12px',
          paddingBottom: '10px',
          borderBottom: '1px solid var(--bdr)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          {TOPICS.map(t => {
            const isActive = activeTopic === t.key && !focus;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleTopicClick(t.key)}
                disabled={loading}
                style={{
                  padding: '4px 11px',
                  borderRadius: 'var(--r-sm)',
                  fontSize: '12px',
                  fontWeight: isActive ? 600 : 400,
                  color: isActive ? 'var(--ac-dim)' : 'var(--tx-2)',
                  background: isActive ? 'var(--ac-bg)' : 'var(--bg-0)',
                  border: `1px solid ${isActive ? 'var(--ac-bdr)' : 'var(--bdr)'}`,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.55 : 1,
                  transition: 'all 0.14s',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {messages.length > 0 && !loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={handleRegenerateOverview}
              style={{
                background: 'none',
                border: '1px solid var(--bdr)',
                borderRadius: 'var(--r-xs)',
                color: 'var(--tx-2)',
                fontSize: '11px',
                cursor: 'pointer',
                padding: '3px 7px',
              }}
            >
              重新生成总览
            </button>
            <button
              type="button"
              onClick={handleClear}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--tx-3)',
                fontSize: '11px',
                cursor: 'pointer',
                padding: '3px 6px',
              }}
            >
              清空本盘记录
            </button>
          </div>
        )}
      </div>

      {/* 解盘模式切换（极速直断 | 宗师会诊） */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '10px',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div
          role="group"
          aria-label="解盘模式切换"
          style={{
            display: 'inline-flex',
            padding: '2px',
            borderRadius: 'var(--r-sm)',
            background: 'var(--bg-0)',
            border: '1px solid var(--bdr-med)',
            gap: '2px',
          }}
        >
          {([
            { id: 'fast' as const, label: '极速直断' },
            { id: 'council' as const, label: '宗师会诊' },
          ]).map(item => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleModeChange(item.id)}
                disabled={loading}
                style={{
                  padding: '3px 10px',
                  borderRadius: '4px',
                  border: active ? '1px solid var(--ac-bdr)' : '1px solid transparent',
                  background: active ? 'var(--surface)' : 'transparent',
                  color: active ? 'var(--ac-dim)' : 'var(--tx-2)',
                  fontSize: '11.5px',
                  fontWeight: active ? 600 : 400,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.6 : 1,
                  transition: 'all 0.14s',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <span style={{ fontSize: '11px', color: 'var(--tx-3)' }}>
          {mode === 'council'
            ? '3专委深挖 + 宗师总断 + 红队自动修正'
            : '单路流式直断 + 0-token红队审计'}
        </span>
      </div>

      {/* 三才「人 · 地」渐进式档案抽屉 */}
      <SancaiDrawer
        chart={chart}
        value={currentSancai}
        onChange={handleSancaiChange}
        onRunSancai={() => {
          onClearFocus?.();
          handleTopicClick('sancai');
        }}
        disabled={loading}
      />

      {/* 双盘合参抽屉 */}
      <SynastryDrawer
        chart={chart}
        partnerChart={partnerChart}
        targetYear={liunianYear}
        history={history}
        partnerEntryId={partnerEntryId}
        relation={partnerRelation}
        onPartnerChange={setPartnerEntryId}
        onRelationChange={setPartnerRelation}
        onRunSynastry={() => {
          onClearFocus?.();
          handleTopicClick('synastry');
        }}
        disabled={loading}
      />

      {/* 消息流 */}
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          minHeight: 0,
          paddingRight: '4px',
        }}
      >
        {/* 空态 */}
        {messages.length === 0 && !loading && !error && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              textAlign: 'center',
              gap: '10px',
              color: 'var(--tx-3)',
            }}
          >
            <TaijiIcon size={28} ring style={{ opacity: 0.2 }} />
            <p style={{ fontSize: '12px', lineHeight: 1.6 }}>
              {isDisconnected
                ? '此命盘暂无本地缓存解读，连接 Linux 主机后可一键生成并三端同步'
                : '选择上方专题或点击左侧宫位/格局，开始分析'}
            </p>
            {!isDisconnected && threadHydrated && (
              <button type="button" onClick={handleRegenerateOverview} className="btn-ghost" style={{ fontSize: '12px' }}>
                生成命格总览
              </button>
            )}
          </div>
        )}

        {/* 加载中（尚未生成助手占位时） */}
        {loading && messages.every(m => m.hidden || m.role === 'user') && (
          <LoadingSpinner label={thinking ? '太极推演中…' : '正在分析命盘…'} />
        )}

        {/* 错误态 */}
        {error && (
          <div
            style={{
              padding: '14px',
              borderRadius: 'var(--r-sm)',
              border: '1px solid rgba(166,52,41,0.24)',
              background: 'rgba(166,52,41,0.04)',
            }}
          >
            <p style={{ fontSize: '13px', color: 'var(--tx-0)', fontWeight: 500, marginBottom: '6px' }}>
              分析暂时不可用
            </p>
            <p style={{ fontSize: '12px', color: 'var(--tx-2)', marginBottom: '10px' }}>
              {errorMessage || '网络异常或服务繁忙，你的命盘数据已保留。'}
            </p>
            <button type="button" onClick={handleRetry} className="btn-ghost" style={{ fontSize: '12px' }}>
              重新分析
            </button>
          </div>
        )}

        {/* 消息列表 */}
        {messages.map((msg, i) => {
          if (msg.role === 'user' && msg.hidden) return null;

          if (msg.role === 'user') {
            return (
              <div key={i} style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <div
                  style={{
                    maxWidth: '86%',
                    padding: '8px 12px',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--bg-0)',
                    border: '1px solid var(--bdr-med)',
                    fontSize: '13px',
                    color: 'var(--tx-0)',
                  }}
                >
                  {msg.content}
                </div>
              </div>
            );
          }

          const isLast = i === messages.length - 1;
          return (
            <div key={i} style={{ paddingBottom: '4px' }}>
              <div
                style={{
                  fontSize: '10px',
                  letterSpacing: '0.08em',
                  color: 'var(--tx-3)',
                  marginBottom: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <TaijiIcon size={11} style={{ color: 'var(--ac)', opacity: 0.7 }} />
                <span>天机解盘</span>
              </div>
              {loading && isLast && councilStage && <CouncilStageStrip stage={councilStage} />}
              {loading && isLast && msg.content === '' ? (
                councilStage ? null : (
                  <LoadingSpinner label={thinking ? '太极推演中…' : '正在分析命盘…'} />
                )
              ) : (
                <>
                  <AiContent text={msg.content} streaming={loading && isLast} />
                  {msg.content !== '' && !(loading && isLast) && (
                    <>
                      {msg.audit && <AuditBadge audit={msg.audit} />}
                      {msg.sources && msg.sources.length > 0 && <SourcesBar sources={msg.sources} />}
                    </>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* 追问输入区 */}
      <div
        style={{
          flexShrink: 0,
          paddingTop: '10px',
          borderTop: '1px solid var(--bdr)',
          marginTop: '10px',
        }}
      >
        {!loading && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {quickQuestions.map(q => (
              <button
                key={q}
                type="button"
                onClick={() => setInput(q)}
                style={{
                  fontSize: '11px',
                  padding: '3px 9px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--bdr-med)',
                  background: 'var(--bg-0)',
                  color: 'var(--tx-2)',
                  cursor: 'pointer',
                }}
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && sendMessage(input)}
            placeholder={isDisconnected ? '离线中，连接主机后可继续追问…' : '继续追问，如：当前大限适合换工作吗？'}
            disabled={loading}
            className="input-base"
          />
          <button
            type="button"
            onClick={() => sendMessage(input)}
            disabled={loading || !input.trim()}
            style={{
              flexShrink: 0,
              padding: '0 14px',
              borderRadius: 'var(--r-sm)',
              border: 'none',
              background: loading || !input.trim() ? 'var(--bg-2)' : 'var(--tx-0)',
              color: loading || !input.trim() ? 'var(--tx-3)' : 'var(--surface)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
              transition: 'all 0.14s',
            }}
          >
            <span>{loading ? '…' : '发送'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
