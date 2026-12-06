import { BRANCHES, SI_HUA_TABLE, STEMS } from './constants';
import { analyzeChartDeep, type DaXianRating } from './inference-engine';
import type { Palace, ZiweiChart } from './types';

export type SynastryRelation = 'love' | 'business' | 'family';

export interface SynastryAxisLink {
  title: string;
  polarity: 'resonance' | 'friction' | 'warning';
  detail: string;
}

export interface SynastrySharedYear {
  year: number;
  ganzhi: string;
  ageA: number;
  ageB: number;
  level: '高危爆破' | '磨合波动' | '缓和转机';
  summary: string;
}

export interface SynastryAnalysis {
  labelA: string;
  labelB: string;
  relation: SynastryRelation;
  headline: string;
  axesLinks: SynastryAxisLink[];
  mutualShaAndPersona: string[];
  daXianSync: string;
  sharedYears: SynastrySharedYear[];
  actionRules: string[];
}

function gz(p: Palace): string {
  return `${STEMS[p.stem]}${BRANCHES[p.branch]}`;
}

function getEffectiveStars(palace: Palace, byBranch: Map<number, Palace>) {
  const ownMajors = palace.stars.filter(s => s.type === 'major');
  if (ownMajors.length > 0) return { stars: palace.stars, borrowed: false };
  const opp = byBranch.get((palace.branch + 6) % 12);
  return {
    stars: [...palace.stars, ...(opp ? opp.stars.filter(s => s.type === 'major' || s.siHua) : [])],
    borrowed: true,
  };
}

function findPalaceOfStar(chart: ZiweiChart, starName: string): Palace | undefined {
  return chart.palaces.find(p => p.stars.some(s => s.name === starName));
}

/**
 * 确定性双盘合参引擎：计算命迁/身宫轴线互扣、双煞情绪共振、大限压力同步与四年流年共振点。
 */
export function analyzeSynastry(
  chartA: ZiweiChart,
  chartB: ZiweiChart,
  options?: {
    targetYear?: number;
    relation?: SynastryRelation;
    labelA?: string;
    labelB?: string;
  }
): SynastryAnalysis {
  const relation: SynastryRelation = options?.relation ?? 'love';
  const targetYear = options?.targetYear || new Date().getFullYear();
  const labelA = options?.labelA?.trim() || chartA.birthInfo.name || '甲方';
  const labelB = options?.labelB?.trim() || chartB.birthInfo.name || '乙方';

  const byBranchA = new Map<number, Palace>(chartA.palaces.map(p => [p.branch, p]));
  const byBranchB = new Map<number, Palace>(chartB.palaces.map(p => [p.branch, p]));

  const mingA = byBranchA.get(chartA.mingGongBranch)!;
  const mingB = byBranchB.get(chartB.mingGongBranch)!;
  const shenA = byBranchA.get(chartA.shenGongBranch)!;
  const shenB = byBranchB.get(chartB.shenGongBranch)!;

  const diagA = analyzeChartDeep(chartA, { view: 'liunian', liunianYear: targetYear });
  const diagB = analyzeChartDeep(chartB, { view: 'liunian', liunianYear: targetYear });

  const axesLinks: SynastryAxisLink[] = [];

  // 1. 命宫 / 命迁轴线互扣
  if (mingA.branch === mingB.branch) {
    axesLinks.push({
      title: `同宫坐命（${BRANCHES[mingA.branch]}宫）`,
      polarity: 'resonance',
      detail: `${labelA}与${labelB}命宫同落${BRANCHES[mingA.branch]}，底层做事节奏、核心自尊与人生主轴同频，熟悉感极强。`,
    });
  } else if ((mingA.branch + 6) % 12 === mingB.branch) {
    axesLinks.push({
      title: `命迁轴 180° 对称互换（${BRANCHES[mingA.branch]}—${BRANCHES[mingB.branch]}）`,
      polarity: 'resonance',
      detail: `${labelA}的命宫(${BRANCHES[mingA.branch]})正是${labelB}的迁移宫，${labelB}的命宫(${BRANCHES[mingB.branch]})正是${labelA}的迁移宫——初识天然“眼缘顺、像家人”，但相处越久越容易拿自己的标准硬要求对方。`,
    });
  } else {
    const mingBInA = byBranchA.get(mingB.branch);
    const mingAInB = byBranchB.get(mingA.branch);
    if (mingBInA && mingAInB) {
      axesLinks.push({
        title: `命宫落位交叉（${mingBInA.name} ↔ ${mingAInB.name}）`,
        polarity: 'resonance',
        detail: `${labelB}的命宫落入${labelA}的【${mingBInA.name}】，${labelA}的命宫落入${labelB}的【${mingAInB.name}】，决定了双方日常关系谁更迁就谁、重心落在哪种事务上。`,
      });
    }
  }

  // 2. 身宫与夫妻/核心宫位互扣
  const shenAIsFuQi = shenA.name === '夫妻宫';
  const shenBIsFuQi = shenB.name === '夫妻宫';
  if (shenA.branch === shenB.branch) {
    axesLinks.push({
      title: shenAIsFuQi && shenBIsFuQi ? '双身同落夫妻宫' : `身宫同宫（${BRANCHES[shenA.branch]}）`,
      polarity: shenAIsFuQi && shenBIsFuQi ? 'warning' : 'resonance',
      detail:
        shenAIsFuQi && shenBIsFuQi
          ? `双方后天身宫双双落入同地支夫妻宫，彼此都将伴侣与家宅当成后天重心，粘性极强但最忌互相捆绑控制。`
          : `双方身宫同落${BRANCHES[shenA.branch]}（${labelA}:${shenA.name} / ${labelB}:${shenB.name}），中年后人生发力方向易绑在同一根线上。`,
    });
  } else if ((shenA.branch + 6) % 12 === shenB.branch) {
    axesLinks.push({
      title: `身宫 180° 正冲（${BRANCHES[shenA.branch]}${shenA.name} — ${BRANCHES[shenB.branch]}${shenB.name}）`,
      polarity: shenAIsFuQi && shenBIsFuQi ? 'warning' : 'friction',
      detail:
        shenAIsFuQi && shenBIsFuQi
          ? `罕见「双身宫入夫妻且 180° 对冲」：两人都极其看重家与伴侣归属（觉得像家人割舍不下），但后天处事习惯迎面相撞，越贴近越容易把彼此磨痛。`
          : `${labelA}身宫(${shenA.name})与${labelB}身宫(${shenB.name})正面对冲，长期共同生活时生活重心与习惯冲突较大，需主动留边界。`,
    });
  }

  // 3. 合作/合伙交叉位（当关系为 business 时补充官财兄友交叉）
  if (relation === 'business') {
    const caiA = chartA.palaces.find(p => p.name === '财帛宫')!;
    const guanB = chartB.palaces.find(p => p.name === '官禄宫')!;
    const caiAInB = byBranchB.get(caiA.branch);
    const guanBInA = byBranchA.get(guanB.branch);
    if (caiAInB && guanBInA) {
      axesLinks.push({
        title: '事业财帛交叉感应',
        polarity: caiAInB.stars.some(s => s.siHua === '忌') || guanBInA.stars.some(s => s.siHua === '忌') ? 'friction' : 'resonance',
        detail: `${labelA}财帛落${labelB}【${caiAInB.name}】，${labelB}官禄落${labelA}【${guanBInA.name}】；合伙前须核对双方交友/官禄是否见空劫与化忌，忌只凭交情不签权责。`,
      });
    }
  }

  // 4. 双煞 / 夹宫 / 情绪机制共振
  const mutualShaAndPersona: string[] = [];
  const hasMingTianXingA = mingA.stars.some(s => s.name === '天刑');
  const hasMingTianXingB = mingB.stars.some(s => s.name === '天刑');
  if (hasMingTianXingA && hasMingTianXingB) {
    mutualShaAndPersona.push(
      `【双天刑坐命】：${labelA}与${labelB}命宫皆带「天刑」，双方骨子里都自认占理、守自己那套绝对规矩；一吵架就像两个法官互相开庭，绝不先低头。`
    );
  }

  const hasMingShaA = mingA.stars.filter(s => ['擎羊', '陀罗', '火星', '铃星'].includes(s.name)).map(s => s.name);
  const hasMingShaB = mingB.stars.filter(s => ['擎羊', '陀罗', '火星', '铃星'].includes(s.name)).map(s => s.name);
  if (hasMingShaA.length > 0 && hasMingShaB.length > 0) {
    mutualShaAndPersona.push(
      `【双刚烈煞星碰头】：${labelA}命带 ${hasMingShaA.join('、')}，${labelB}命带 ${hasMingShaB.join('、')}——情绪起火点都低，争执时极易当场硬顶或冷战拉锯，最忌“谁都想赢那一句话”。`
    );
  }

  const kongJieFuQiA = diagA.clampings.some(
    c => c.flankName.includes('空劫夹') && (c.palaceName === '夫妻宫' || c.palaceName === '官禄宫')
  );
  const kongJieFuQiB = diagB.clampings.some(
    c => c.flankName.includes('空劫夹') && (c.palaceName === '夫妻宫' || c.palaceName === '官禄宫')
  );
  if (kongJieFuQiA && kongJieFuQiB) {
    mutualShaAndPersona.push(
      `【双盘夫妻轴共见空劫夹】：两人夫妻/对冲线皆受地空地劫夹制——最忌 24 小时无边界贴身捆绑与共同财务冒险，越粘越感到虚耗掏空；主动保留独立空间反能化解“空劫”散局。`
    );
  }

  const fuDeA = chartA.palaces.find(p => p.name === '福德宫')!;
  const fuDeB = chartB.palaces.find(p => p.name === '福德宫')!;
  const fqA = getEffectiveStars(chartA.palaces.find(p => p.name === '夫妻宫')!, byBranchA);
  const fqB = getEffectiveStars(chartB.palaces.find(p => p.name === '夫妻宫')!, byBranchB);
  const fqJiA = fqA.stars.some(s => s.siHua === '忌' || s.name === '陀罗' || s.name === '擎羊' || s.name === '火星' || s.name === '铃星');
  const fqJiB = fqB.stars.some(s => s.siHua === '忌' || s.name === '陀罗' || s.name === '擎羊' || s.name === '火星' || s.name === '铃星');
  if (fqJiA || fqJiB) {
    mutualShaAndPersona.push(
      `【福德与夫妻底色】：${labelA}福德(${gz(fuDeA)}：${fuDeA.stars.filter(s => s.type === 'major' || s.type === 'sha' || s.siHua).map(s => s.name + (s.siHua ? `[化${s.siHua}]` : '')).join('、') || '借星'})；` +
      `${labelB}福德(${gz(fuDeB)}：${fuDeB.stars.filter(s => s.type === 'major' || s.type === 'sha' || s.siHua).map(s => s.name + (s.siHua ? `化${s.siHua}` : '')).join('、') || '借星'})——` +
      `${fqJiA && fqJiB ? '双方夫妻线皆带煞忌磨砺，日常沟通切忌旧事重提、讲对错压人' : '单侧夫妻线较重，相处须靠另一方多一份制度与界限托底'}。`
    );
  }

  // 5. 当前与下一大限同步高压检验
  const curDxA = diagA.daXianTimeline.find(d => d.isCurrent);
  const curDxB = diagB.daXianTimeline.find(d => d.isCurrent);
  const nextDxB = curDxB && curDxB.index + 1 < diagB.daXianTimeline.length ? diagB.daXianTimeline[curDxB.index + 1] : undefined;
  const nextDxA = curDxA && curDxA.index + 1 < diagA.daXianTimeline.length ? diagA.daXianTimeline[curDxA.index + 1] : undefined;

  const formatDxShort = (d?: DaXianRating) =>
    d ? `${d.startAge}~${d.endAge}岁 ${d.ganzhi}${d.palaceName}[${d.verdict}/${d.score}分]` : '未入限';

  const overlapHighRisk =
    (curDxA?.verdict === '高危严防' && (curDxB?.verdict === '高危严防' || nextDxB?.verdict === '高危严防')) ||
    (curDxB?.verdict === '高危严防' && (curDxA?.verdict === '高危严防' || nextDxA?.verdict === '高危严防'));

  const daXianSync =
    `${labelA}当前走 ${formatDxShort(curDxA)}${nextDxA ? `（紧接下步 ${formatDxShort(nextDxA)}）` : ''}；` +
    `${labelB}当前走 ${formatDxShort(curDxB)}${nextDxB ? `（紧接下步 ${formatDxShort(nextDxB)}）` : ''}。` +
    (overlapHighRisk
      ? '【双限叠加警示】双方在今明至未来几年存在「高危大限」重叠交锋区，务必先立冲突熔断规矩与财务隔离线，不可稀里糊涂硬扛或仓促重绑。'
      : '双方大限压力节奏存在一松一紧的缓冲余地，可由压力较轻的一方承担情绪稳压器与对外沟通桥梁。');

  // 6. 四年同步共振流年扫描
  const sharedYears: SynastrySharedYear[] = [];
  const coreCheckNames = new Set(['命宫', '夫妻宫', '官禄宫', '田宅宫', '福德宫']);
  for (let yr = targetYear - 1; yr <= targetYear + 2; yr++) {
    const yStem = ((yr - 4) % 10 + 10) % 10;
    const yBranch = ((yr - 4) % 12 + 12) % 12;
    const ageA = yr - chartA.birthInfo.year + 1;
    const ageB = yr - chartB.birthInfo.year + 1;
    const dxA = chartA.daXians.find(d => ageA >= d.startAge && ageA <= d.endAge);
    const dxB = chartB.daXians.find(d => ageB >= d.startAge && ageB <= d.endAge);
    const dxPA = dxA ? byBranchA.get(dxA.palaceBranch) : undefined;
    const dxPB = dxB ? byBranchB.get(dxB.palaceBranch) : undefined;

    const yrJiStar = SI_HUA_TABLE[yStem]?.[3];
    const yrLuStar = SI_HUA_TABLE[yStem]?.[0];
    const jiPalA = yrJiStar ? findPalaceOfStar(chartA, yrJiStar) : undefined;
    const jiPalB = yrJiStar ? findPalaceOfStar(chartB, yrJiStar) : undefined;
    const luPalA = yrLuStar ? findPalaceOfStar(chartA, yrLuStar) : undefined;
    const luPalB = yrLuStar ? findPalaceOfStar(chartB, yrLuStar) : undefined;

    const dxJiA = dxPA ? SI_HUA_TABLE[dxPA.stem]?.[3] : undefined;
    const dxJiB = dxPB ? SI_HUA_TABLE[dxPB.stem]?.[3] : undefined;
    const dxJiPalA = dxJiA ? findPalaceOfStar(chartA, dxJiA) : undefined;
    const dxJiPalB = dxJiB ? findPalaceOfStar(chartB, dxJiB) : undefined;

    const lnFuQiA = byBranchA.get((yBranch + 10) % 12);
    const lnFuQiB = byBranchB.get((yBranch + 10) % 12);
    const scorePartyYear = (
      jiPal?: Palace,
      dxJiPal?: Palace,
      lnFuQi?: Palace
    ): { score: number; stackJi: boolean; lnFuQiHit: boolean } => {
      const hitsCoreOrQuan = Boolean(
        jiPal &&
          (coreCheckNames.has(jiPal.name) ||
            jiPal.isShenGong ||
            jiPal.branch === lnFuQi?.branch ||
            jiPal.branch === ((lnFuQi?.branch ?? 0) + 6) % 12 ||
            jiPal.stars.some(s => s.siHua === '权' || s.siHua === '忌'))
      );
      const stackJi = Boolean(dxJiPal && jiPal && dxJiPal.branch === jiPal.branch);
      const lnFuQiHit = Boolean(
        lnFuQi && (lnFuQi.branch === dxJiPal?.branch || lnFuQi.stars.some(s => s.siHua === '忌'))
      );
      const score = (hitsCoreOrQuan ? 1 : 0) + (stackJi ? 1 : 0) + (lnFuQiHit ? 1 : 0);
      return { score, stackJi, lnFuQiHit };
    };

    const evalA = scorePartyYear(jiPalA, dxJiPalA, lnFuQiA);
    const evalB = scorePartyYear(jiPalB, dxJiPalB, lnFuQiB);

    const isCritical =
      evalA.score >= 1 &&
      evalB.score >= 1 &&
      (evalA.score + evalB.score >= 4 ||
        (jiPalA?.name === '命宫' && evalA.stackJi && evalB.score >= 2) ||
        (jiPalB?.name === '命宫' && evalB.stackJi && evalA.score >= 2));

    const level: SynastrySharedYear['level'] = isCritical
      ? '高危爆破'
      : evalA.score + evalB.score >= 2
        ? '磨合波动'
        : '缓和转机';

    const lnHongLuanA = [lnFuQiA?.branch, ((lnFuQiA?.branch ?? 0) + 6) % 12].some(b =>
      b != null && byBranchA.get(b)?.stars.some(s => s.name === '红鸾' || s.name === '天喜')
    );
    const lnHongLuanB = [lnFuQiB?.branch, ((lnFuQiB?.branch ?? 0) + 6) % 12].some(b =>
      b != null && byBranchB.get(b)?.stars.some(s => s.name === '红鸾' || s.name === '天喜')
    );

    const parts: string[] = [
      `流年${STEMS[yStem]}干 ${yrJiStar}化忌同时落【${labelA}:${jiPalA?.name ?? '-'} / ${labelB}:${jiPalB?.name ?? '-'}】`,
      `化禄${yrLuStar}落【${labelA}:${luPalA?.name ?? '-'} / ${labelB}:${luPalB?.name ?? '-'}】`,
    ];
    if (lnFuQiA && lnFuQiB) {
      parts.push(`流年夫妻(${labelA}:${lnFuQiA.name} / ${labelB}:${lnFuQiB.name})`);
    }
    if (lnHongLuanA || lnHongLuanB) {
      parts.push(`鸾喜引动(${[lnHongLuanA ? labelA : null, lnHongLuanB ? labelB : null].filter(Boolean).join('、')})`);
    }

    sharedYears.push({
      year: yr,
      ganzhi: `${STEMS[yStem]}${BRANCHES[yBranch]}`,
      ageA,
      ageB,
      level,
      summary: parts.join('；'),
    });
  }

  const topDanger = sharedYears.find(y => y.level === '高危爆破') ?? sharedYears.find(y => y.level === '磨合波动');
  const headline =
    axesLinks.some(a => a.title.includes('180°')) || axesLinks.some(a => a.title.includes('同宫'))
      ? `宿缘深锁但双刚交锋之局：轴线正扣让双方像家人般割舍不下，但${mutualShaAndPersona.length >= 2 ? '双煞与情绪防线硬碰' : '相处惯性摩擦'}极重${topDanger ? `，重点严防 ${topDanger.year} ${topDanger.ganzhi} 年共同引爆点` : ''}。`
      : `后天磨合型双盘组合：吸引力在于互补或务实牵引，成败全看是否守住财务边界与大限交接期（${topDanger ? `留意 ${topDanger.year} ${topDanger.ganzhi} 年` : '以稳制变'}）。`;

  const actionRules: string[] = [
    relation === 'love'
      ? '严禁争辩“谁对谁错、逼对方解释/翻旧账”，吵架出现提高嗓门即强制冷静 2 小时以上再谈解决动作。'
      : '合伙必须白纸黑字拆分股权、财务审批权与退出条款，绝不以个人交情代替制度。',
    kongJieFuQiA && kongJieFuQiB
      ? '保持适度物理留白（分房书桌/独立社交与考证事业节奏），避免 24 小时高密度捆绑互耗。'
      : '重大共同决定（领证、背债、重资产购房）避开双方同见「高危爆破」或化忌直冲命夫之年份。',
    '若涉及长期同居，务必优先核验阳宅厨厕与卧室方位是否同时犯到双方忌煞压宫（先改宅位、再调沟通）。',
  ];

  return {
    labelA,
    labelB,
    relation,
    headline,
    axesLinks,
    mutualShaAndPersona,
    daXianSync,
    sharedYears,
    actionRules,
  };
}

/** 格式化输出《双盘合参确定性诊断底稿》，供 Prompt 注入与 UI 复制使用 */
export function formatSynastryDiagnosis(analysis: SynastryAnalysis): string {
  const relLabel =
    analysis.relation === 'business'
      ? '事业/合伙合参'
      : analysis.relation === 'family'
        ? '亲友/家庭合参'
        : '感情/伴侣合参';

  const lines: string[] = [
    `【双盘合参确定性诊断底稿（${analysis.labelA} × ${analysis.labelB}｜${relLabel}）】`,
    `0. 总体定性：${analysis.headline}`,
    '1. 命身轴线互扣：',
    ...analysis.axesLinks.map(a => `   - [${a.title}] ${a.detail}`),
    '2. 双盘煞忌与情绪碰撞机制：',
    ...(analysis.mutualShaAndPersona.length > 0
      ? analysis.mutualShaAndPersona.map(m => `   - ${m}`)
      : ['   - 双方命身煞星未见强烈硬碰，摩擦偏现实作息与沟通习惯差异']),
    `3. 大限节奏同步：${analysis.daXianSync}`,
    '4. 近四年同步流年共振扫描（双盘必须交叉落到实年）：',
    ...analysis.sharedYears.map(
      y => `   - ${y.year} ${y.ganzhi}（${analysis.labelA}虚${y.ageA} / ${analysis.labelB}虚${y.ageB}）→【${y.level}】${y.summary}`
    ),
    '5. 双盘止损底线：',
    ...analysis.actionRules.map(r => `   - ${r}`),
  ];

  return lines.join('\n');
}
