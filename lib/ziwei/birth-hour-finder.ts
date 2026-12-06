import { generateChart } from './algorithm';
import { BRANCHES, SHICHEN, STEMS } from './constants';
import { checkHairWhorlMatch, type HairWhorlType } from './sancai';
import { computeTransitInfo } from './transit';
import type { BirthInfo, Palace, ZiweiChart } from './types';

export type AppearanceTrait =
  | 'facial_scar_childhood'
  | 'high_myopia_headache'
  | 'sleepy_soft_build'
  | 'lean_sharp';

export type PersonalityTrait =
  | 'social_anxiety_but_polite'
  | 'logic_never_admit_wrong'
  | 'strong_control'
  | 'impulsive_direct'
  | 'overthink_grudge';

export type FamilyTrait =
  | 'father_kind_mechanical'
  | 'father_distant_or_hard'
  | 'sibling_few_or_adopted'
  | 'grandparent_gamble_longevity';

export type CareerTrait =
  | 'audit_finance_law'
  | 'language_media'
  | 'tech_engineering';

export interface BirthHourInferenceInput {
  year: number;
  month: number;
  day: number;
  gender: BirthInfo['gender'];
  hairWhorl?: HairWhorlType | '';
  appearanceTraits?: AppearanceTrait[];
  personalityTraits?: PersonalityTrait[];
  familyTraits?: FamilyTrait[];
  careerTraits?: CareerTrait[];
  loveStartYear?: number;
  loveStartMonth?: number;
  conflictYear?: number;
}

export interface BirthHourCandidate {
  hour: number;
  branchName: string;
  timeRange: string;
  representativeClockHour: number;
  score: number;
  mingPalaceLabel: string;
  shenPalaceLabel: string;
  fuMuPalaceLabel: string;
  matchedEvidence: string[];
  conflicts: string[];
  chart: ZiweiChart;
}

export interface BirthHourInferenceResult {
  candidates: BirthHourCandidate[];
  top3: BirthHourCandidate[];
  distinguishingQuestions: string[];
}

function getEffectiveMajorsAndAll(palace: Palace, byBranch: Map<number, Palace>) {
  const ownMajors = palace.stars.filter(s => s.type === 'major');
  if (ownMajors.length > 0) {
    return { stars: palace.stars, borrowed: false };
  }
  const opp = byBranch.get((palace.branch + 6) % 12);
  return {
    stars: [...palace.stars, ...(opp ? opp.stars.filter(s => s.type === 'major' || s.siHua) : [])],
    borrowed: true,
  };
}

function summarizePalaceStars(p: Palace): string {
  const majors = p.stars.filter(s => s.type === 'major');
  const extras = p.stars.filter(
    s => s.type !== 'major' && (s.type === 'lucky' || s.type === 'sha' || s.name === '禄存' || s.name === '天刑' || Boolean(s.siHua))
  );
  const parts = [...majors, ...extras.slice(0, 4)].map(
    s => `${s.name}${s.brightnessRaw ? `(${s.brightnessRaw})` : ''}${s.siHua ? `[化${s.siHua}]` : ''}`
  );
  return `${p.name}[${STEMS[p.stem]}${BRANCHES[p.branch]}] ${parts.join('、') || '空宫'}`;
}

/**
 * 在已知公历生日与性别但未知准确时辰时，按《天机道》全天 12 盘盲推定盘筛选最吻合时辰。
 */
export function inferBirthHours(input: BirthHourInferenceInput): BirthHourInferenceResult {
  const appearanceSet = new Set(input.appearanceTraits ?? []);
  const personalitySet = new Set(input.personalityTraits ?? []);
  const familySet = new Set(input.familyTraits ?? []);
  const careerSet = new Set(input.careerTraits ?? []);

  const candidates: BirthHourCandidate[] = [];
  const clockHours = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];

  for (let hour = 0; hour < 12; hour++) {
    const chart = generateChart({
      year: input.year,
      month: input.month,
      day: input.day,
      hour,
      gender: input.gender,
    });

    const byBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));
    const ming = chart.palaces.find(p => p.isMingGong)!;
    const shen = chart.palaces.find(p => p.isShenGong)!;
    const qian = byBranch.get((ming.branch + 6) % 12)!;
    const xiong = chart.palaces.find(p => p.name === '兄弟宫')!;
    const fuqi = chart.palaces.find(p => p.name === '夫妻宫')!;
    const ji = chart.palaces.find(p => p.name === '疾厄宫')!;
    const guan = chart.palaces.find(p => p.name === '官禄宫')!;
    const cai = chart.palaces.find(p => p.name === '财帛宫')!;
    const fude = chart.palaces.find(p => p.name === '福德宫')!;
    const fumu = chart.palaces.find(p => p.name === '父母宫')!;

    const mingEff = getEffectiveMajorsAndAll(ming, byBranch);
    const fuDeEff = getEffectiveMajorsAndAll(fude, byBranch);
    const fuMuEff = getEffectiveMajorsAndAll(fumu, byBranch);
    const fuQiEff = getEffectiveMajorsAndAll(fuqi, byBranch);
    const mingAndQian = [...ming.stars, ...qian.stars];

    let score = 0;
    const matchedEvidence: string[] = [];
    const conflicts: string[] = [];

    // 1. 头顶发旋定生时诀（天机道书页11）
    if (input.hairWhorl) {
      const whorl = checkHairWhorlMatch(hour, input.hairWhorl);
      if (whorl?.matched) {
        score += 14;
        matchedEvidence.push(`发旋符合${BRANCHES[hour]}时分组（${whorl.expectedGroup}）`);
      } else if (whorl) {
        score -= 8;
        conflicts.push(`发旋偏向 ${whorl.actualLabel}，与${BRANCHES[hour]}时常规组略异`);
      }
    }

    // 2. 外貌/体质线索
    if (appearanceSet.has('facial_scar_childhood')) {
      const scarStars = ['火星', '擎羊', '天刑', '陀罗', '破军'];
      const mingHits = ming.stars.filter(s => scarStars.includes(s.name) || (s.name === '太阳' && s.siHua === '忌'));
      const qianHits = qian.stars.filter(s => scarStars.includes(s.name));
      const protHits = mingAndQian.filter(s => ['天魁', '天钺', '左辅', '右弼', '红鸾', '天喜'].includes(s.name));
      if (mingHits.length > 0 || qianHits.length > 0) {
        const pts = 10 + (mingHits.length > 0 ? 2 : 0) + (protHits.length >= 2 ? 4 : protHits.length === 1 ? 2 : 0);
        score += pts;
        matchedEvidence.push(
          `头面跌伤虚惊：命迁见 ${[...mingHits, ...qianHits].map(s => s.name).join('、')}` +
            (protHits.length > 0 ? `，且得 ${protHits.map(s => s.name).join('、')} 护佑留疤不重` : '')
        );
      } else {
        score -= 4;
        conflicts.push('命迁未见显著头面磕碰刑伤煞星');
      }
    }

    if (appearanceSet.has('high_myopia_headache')) {
      const sunDimJi = [...ming.stars, ...fude.stars, ...ji.stars, ...fumu.stars].find(
        s => s.name === '太阳' && (s.siHua === '忌' || s.brightnessRaw === '陷' || s.brightnessRaw === '闲')
      );
      const taiYinDim = [...ming.stars, ...ji.stars].find(s => s.name === '太阴' && s.brightnessRaw === '陷');
      if (sunDimJi && sunDimJi.siHua === '忌') {
        score += 14;
        matchedEvidence.push(`高度近视与头痛：${chart.palaces.find(p => p.stars.includes(sunDimJi))?.name}见太阳(${sunDimJi.brightnessRaw ?? ''})化忌`);
      } else if (sunDimJi || taiYinDim) {
        score += 7;
        matchedEvidence.push(`目疾/头痛信号：命疾福见日月失辉`);
      }
    }

    if (appearanceSet.has('sleepy_soft_build')) {
      const softStars = [...mingEff.stars, ...shen.stars].filter(s =>
        ['天同', '太阴', '天府'].includes(s.name)
      );
      const hardAlone = ming.stars.some(s => s.name === '七杀' || s.name === '破军') && softStars.length === 0;
      if (softStars.length > 0) {
        const pts = softStars.some(s => s.name === '天同') && softStars.some(s => s.name === '太阴') ? 13 : 9;
        score += pts;
        matchedEvidence.push(`体虚嗜睡/脂包骨身形：命身得 ${Array.from(new Set(softStars.map(s => s.name))).join('、')}`);
      } else if (hardAlone) {
        score -= 5;
        conflicts.push('命身偏刚烈杀星，不太符合脂包骨/多睡体虚特征');
      }
    }

    if (appearanceSet.has('lean_sharp')) {
      const leanStars = mingEff.stars.filter(s => ['七杀', '破军', '天机', '巨门', '擎羊'].includes(s.name));
      if (leanStars.length > 0) {
        score += 9;
        matchedEvidence.push(`骨骼轮廓利落：命宫见 ${leanStars.map(s => s.name).join('、')}`);
      }
    }

    // 3. 性格与吵架模式
    if (personalitySet.has('social_anxiety_but_polite')) {
      const shyInMing = ming.stars.some(s => ['天同', '巨门', '太阴', '天机'].includes(s.name)) &&
        ming.stars.some(s => ['寡宿', '孤辰'].includes(s.name) || s.brightnessRaw === '陷');
      const politeProtect = mingAndQian.some(s => s.name === '天魁' || s.name === '天钺') ||
        mingAndQian.some(s => s.name === '红鸾' || s.name === '天喜');
      if (shyInMing && politeProtect) {
        score += 17;
        matchedEvidence.push('内里极度社恐怕尴尬却外在得体：命宫带柔/暗/孤星，又逢魁钺或鸾喜护持体面');
      } else if (shyInMing || politeProtect) {
        score += 7;
        matchedEvidence.push('具备部分社恐避尴尬或体面外显组合');
      }
    }

    if (personalitySet.has('logic_never_admit_wrong')) {
      const logicStars = [...ming.stars, ...fuDeEff.stars].filter(
        s => ['巨门', '天刑', '天机', '擎羊'].includes(s.name) || (s.name === '太阳' && s.siHua === '忌')
      );
      if (logicStars.length >= 2) {
        score += 13;
        matchedEvidence.push(`讲逻辑扣细节不认错：命/福德见 ${Array.from(new Set(logicStars.map(s => s.name))).join('、')}`);
      } else if (logicStars.length === 1) {
        score += 5;
      }
    }

    if (personalitySet.has('strong_control')) {
      const ctrl = mingEff.stars.filter(s => ['紫微', '天府', '武曲', '七杀'].includes(s.name) || s.siHua === '权');
      if (ctrl.length > 0) {
        score += 10;
        matchedEvidence.push(`强掌控主见：命宫见 ${ctrl.map(s => s.name).join('、')}`);
      }
    }

    if (personalitySet.has('impulsive_direct')) {
      const imp = ming.stars.filter(s => ['擎羊', '火星', '破军', '七杀'].includes(s.name));
      if (imp.length > 0) {
        score += 10;
        matchedEvidence.push(`直率急躁当场爆发：命宫见 ${imp.map(s => s.name).join('、')}`);
      }
    }

    if (personalitySet.has('overthink_grudge')) {
      const over = [...fude.stars, ...ming.stars].filter(
        s => ['铃星', '陀罗', '太阴'].includes(s.name) || s.siHua === '忌'
      );
      if (over.length > 0) {
        score += 10;
        matchedEvidence.push(`内心反复反刍憋怨：命/福见 ${over.map(s => s.name).join('、')}`);
      }
    }

    // 4. 父母、祖辈与手足家世
    if (familySet.has('father_kind_mechanical')) {
      const hasKind = fuMuEff.stars.some(s => ['天相', '天同', '天府'].includes(s.name));
      const hasMechOrMetal = fuMuEff.stars.some(s => s.name === '武曲' || s.siHua === '科');
      const hasShaOrJi = fumu.stars.some(
        s => ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'].includes(s.name) || s.siHua === '忌'
      );
      if (hasKind && hasMechOrMetal && !hasShaOrJi) {
        score += 20;
        matchedEvidence.push(`父亲老实厚道又涉农机/实业手艺：${summarizePalaceStars(fumu)}（纯吉无煞忌）`);
      } else if (hasKind && !hasShaOrJi) {
        score += 10;
        matchedEvidence.push(`父母宫见温和正星且无煞忌：${summarizePalaceStars(fumu)}`);
      } else if (hasShaOrJi) {
        score -= 8;
        conflicts.push(`父母宫(${fumu.stars.filter(s => ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'].includes(s.name) || s.siHua === '忌').map(s => s.name).join('、')})带煞忌，不太符合父亲敦厚顺遂之象`);
      }
    }

    if (familySet.has('father_distant_or_hard')) {
      const hasHard = fumu.stars.some(
        s => ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'].includes(s.name) || s.siHua === '忌'
      );
      if (hasHard) {
        score += 12;
        matchedEvidence.push(`父母缘偏严苛/聚少离多：${summarizePalaceStars(fumu)}`);
      }
    }

    if (familySet.has('sibling_few_or_adopted')) {
      const xiongBreaks = xiong.stars.filter(
        s =>
          ['地空', '地劫', '孤辰', '寡宿', '擎羊', '陀罗', '火星', '铃星'].includes(s.name) ||
          s.siHua === '忌'
      );
      const singleFuBi =
        (xiong.stars.some(s => s.name === '左辅') && !xiong.stars.some(s => s.name === '右弼')) ||
        (xiong.stars.some(s => s.name === '右弼') && !xiong.stars.some(s => s.name === '左辅'));
      if (xiongBreaks.length > 0 || singleFuBi) {
        score += 12;
        matchedEvidence.push(
          `手足稀少/离家过继：兄弟宫见 ${[...xiongBreaks.map(s => s.name), ...(singleFuBi ? ['单星辅弼'] : [])].join('、')}`
        );
      }
    }

    if (familySet.has('grandparent_gamble_longevity')) {
      const gambleBreak = fude.stars.some(
        s => (s.name === '太阳' && s.siHua === '忌') || s.name === '破碎' || s.name === '地空' || s.name === '地劫'
      );
      const hasTianLiang = fuDeEff.stars.some(s => s.name === '天梁');
      if (gambleBreak && hasTianLiang) {
        score += 16;
        matchedEvidence.push(`祖父破耗与祖母寿荫并见：福德宫同见忌/破碎与天梁`);
      } else if (gambleBreak || hasTianLiang) {
        score += 6;
      }
    }

    // 5. 专业与职业倾向
    if (careerSet.has('audit_finance_law')) {
      const auditPool = [...guan.stars, ...cai.stars, ...ming.stars, ...fuDeEff.stars, ...fumu.stars];
      const hits = auditPool.filter(s => ['天梁', '天刑', '武曲', '巨门', '文曲', '文昌'].includes(s.name));
      if (hits.length >= 3) {
        score += 9;
        matchedEvidence.push(`契合审计/财务/法律监察：核心宫见 ${Array.from(new Set(hits.map(s => s.name))).slice(0, 4).join('、')}`);
      }
    }
    if (careerSet.has('language_media')) {
      const langPool = [...ming.stars, ...guan.stars, ...fuQiEff.stars, ...fuDeEff.stars];
      const hits = langPool.filter(s => ['巨门', '文昌', '文曲', '红鸾', '天姚'].includes(s.name));
      if (hits.length >= 2) {
        score += 8;
        matchedEvidence.push(`语言表达/外语天分：见 ${Array.from(new Set(hits.map(s => s.name))).join('、')}`);
      }
    }
    if (careerSet.has('tech_engineering')) {
      const techPool = [...ming.stars, ...guan.stars, ...cai.stars];
      const hits = techPool.filter(s => ['天机', '武曲', '七杀', '破军', '擎羊', '天刑'].includes(s.name));
      if (hits.length >= 2) {
        score += 8;
        matchedEvidence.push(`偏实操技术工程线：见 ${Array.from(new Set(hits.map(s => s.name))).join('、')}`);
      }
    }

    // 6. 恋爱与冲突年份时间锚点
    if (input.loveStartYear && input.loveStartYear >= input.year) {
      const yr = input.loveStartYear;
      const yStem = ((yr - 4) % 10 + 10) % 10;
      const yBranch = ((yr - 4) % 12 + 12) % 12;
      const age = yr - input.year + 1;
      const dx = chart.daXians.find(d => age >= d.startAge && age <= d.endAge);
      const dxP = dx ? byBranch.get(dx.palaceBranch) : undefined;
      const lnFuQiBranch = (yBranch + 10) % 12;
      const lnSanFang = [lnFuQiBranch, (lnFuQiBranch + 6) % 12, (lnFuQiBranch + 4) % 12, (lnFuQiBranch + 8) % 12];
      const hasLuanXi = lnSanFang.some(b =>
        byBranch.get(b)?.stars.some(s => s.name === '红鸾' || s.name === '天喜')
      );
      const dxHitsFuQi =
        dxP && (dxP.branch === fuqi.branch || (dxP.branch + 6) % 12 === fuqi.branch) ||
        false;
      let monthMatch = false;
      if (input.loveStartMonth && input.loveStartMonth >= 1 && input.loveStartMonth <= 12) {
        const solarDate = `${yr}-${String(input.loveStartMonth).padStart(2, '0')}-21`;
        const tr = computeTransitInfo(chart, { view: 'liuri', solarDate });
        const lmMing = byBranch.get(tr.liuYueBranch);
        const lmFuQi = byBranch.get((tr.liuYueBranch + 10) % 12);
        monthMatch = Boolean(
          lmMing &&
            (lmMing.isMingGong ||
              lmMing.branch === fuqi.branch ||
              lmMing.stars.some(s => s.name === '红鸾' || s.name === '天喜') ||
              lmFuQi?.branch === fuqi.branch ||
              lmFuQi?.stars.some(s => s.name === '红鸾' || s.name === '天喜'))
        );
      }
      if (hasLuanXi || dxHitsFuQi || monthMatch) {
        const pts = (hasLuanXi ? 6 : 0) + (monthMatch ? 6 : 0) + (dxHitsFuQi ? 3 : 0);
        score += pts;
        matchedEvidence.push(`${yr}年动情时间锚点吻合（${[hasLuanXi ? '鸾喜会流年夫妻' : '', monthMatch ? '当月流月踩红鸾/夫妻' : ''].filter(Boolean).join(' + ')}）`);
      }
    }

    if (input.conflictYear && input.conflictYear >= input.year) {
      const yr = input.conflictYear;
      const yStem = ((yr - 4) % 10 + 10) % 10;
      const yBranch = ((yr - 4) % 12 + 12) % 12;
      const jiStar = ['廉贞', '太阴', '廉贞', '巨门', '天机', '文曲', '天同', '文昌', '武曲', '贪狼'][yStem];
      const jiTarget = chart.palaces.find(p => p.stars.some(s => s.name === jiStar));
      const hitsRel =
        yBranch === fuqi.branch ||
        (jiTarget && ['夫妻宫', '命宫', '福德宫', '田宅宫'].includes(jiTarget.name));
      if (hitsRel) {
        score += 8;
        matchedEvidence.push(`${yr}年磨擦升级(${jiStar}忌落${jiTarget?.name ?? '核心宫'})`);
      }
    }

    candidates.push({
      hour,
      branchName: BRANCHES[hour],
      timeRange: SHICHEN[hour]?.range ?? '',
      representativeClockHour: clockHours[hour],
      score,
      mingPalaceLabel: summarizePalaceStars(ming),
      shenPalaceLabel: summarizePalaceStars(shen),
      fuMuPalaceLabel: summarizePalaceStars(fumu),
      matchedEvidence,
      conflicts,
      chart,
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.hour - b.hour);
  const top3 = candidates.slice(0, 3);

  const distinguishingQuestions: string[] = [];
  if (top3.length >= 2) {
    const c1 = top3[0];
    const c2 = top3[1];
    distinguishingQuestions.push(
      `发旋与第一直觉核验：从后脑勺看头顶发旋，更符合【${c1.branchName}时】还是【${c2.branchName}时】组别？（寅申巳亥偏右 / 子午卯酉居中偏左 / 辰戌丑未双旋）`
    );
    distinguishingQuestions.push(
      `父母宫对照：【${c1.branchName}时】父母宫是「${c1.fuMuPalaceLabel}」；【${c2.branchName}时】父母宫是「${c2.fuMuPalaceLabel}」，哪一个更贴近现实双亲性情与职业？`
    );
    distinguishingQuestions.push(
      `命身格局对照：【${c1.branchName}时】命宫为「${c1.mingPalaceLabel}」（身@${c1.shenPalaceLabel.split('[')[0]}）；【${c2.branchName}时】为「${c2.mingPalaceLabel}」（身@${c2.shenPalaceLabel.split('[')[0]}）。`
    );
  }

  return {
    candidates,
    top3,
    distinguishingQuestions,
  };
}
