import type { ZiweiChart, Palace } from './types';

export interface Pattern {
  name: string;
  level: 'excellent' | 'good' | 'neutral' | 'caution';
  description: string;
  palaces: string[];  // 涉及的宫位
  /** 成立判据（便于测试与界面核对） */
  conditions?: string[];
  /** 采用的古籍或公开定义出处 */
  source?: string;
}

const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

// 获取某宫位的主星名列表
function getMajorStarNames(palace: Palace): string[] {
  return palace.stars.filter(s => s.type === 'major').map(s => s.name);
}

// 某颗主星在哪个宫
function findStarPalace(chart: ZiweiChart, starName: string): Palace | undefined {
  return chart.palaces.find(p =>
    p.stars.some(s => s.type === 'major' && s.name === starName)
  );
}

// 命宫、财帛宫、官禄宫、迁移宫 (三方四正)
function getSanFangPalaces(chart: ZiweiChart): Palace[] {
  const mingBranch = chart.mingGongBranch;
  const sanFangBranches = [
    mingBranch,
    (mingBranch + 4) % 12,   // 财帛宫
    (mingBranch + 8) % 12,   // 官禄宫
    (mingBranch + 6) % 12,   // 迁移宫 (对宫)
  ];
  return chart.palaces.filter(p => sanFangBranches.includes(p.branch));
}

// 某颗星所在的宫（包含辅星、煞星），用于禄存、天马、擎羊等非主星
function findAnyStarPalace(chart: ZiweiChart, starName: string): Palace | undefined {
  return chart.palaces.find(p => p.stars.some(s => s.name === starName));
}

function getStar(palace: Palace, starName: string) {
  return palace.stars.find(s => s.name === starName);
}

// 庙旺：按本项目盘面六档取「庙 / 旺」。若调用方只提供展示层亮度，
// 则以 bright 作为兼容回退（平/闲/陷/地均不算）。
function isMiaoWang(palace: Palace, starName: string): boolean {
  const star = getStar(palace, starName);
  if (!star) return false;
  if (star.brightnessRaw) return star.brightnessRaw === '庙' || star.brightnessRaw === '旺';
  return star.brightness === 'bright';
}

function branchesLabel(branches: number[]): string {
  return branches.map(b => BRANCHES[b]).join('、');
}

/**
 * 紫府朝垣
 *
 * 采用定义：紫微与天府同宫于命宫，或分别落于命宫三方四正且会照命宫。
 * 即两名帝星共同「朝」命垣；不要求二星彼此同宫。
 *
 * 出处：《紫微斗数全书》卷三〈论诸星同垣各司所宜分别富贵贫贱夭寿〉：
 * 「紫府朝垣活禄逢，终身福厚至三公」，注「命坐寅申再加吉星妙」；
 * 本项目按任务给定的三方四正口径实现，并保留同宫情形。
 * 参考：https://zh.wikisource.org/wiki/紫微斗數全書/卷三
 */
export function detectZiFuChaoYuan(chart: ZiweiChart): Pattern | null {
  const ziweiPalace = findStarPalace(chart, '紫微');
  const tianfuPalace = findStarPalace(chart, '天府');
  if (!ziweiPalace || !tianfuPalace) return null;

  const sanFangBranches = [
    chart.mingGongBranch,
    (chart.mingGongBranch + 4) % 12,
    (chart.mingGongBranch + 8) % 12,
    (chart.mingGongBranch + 6) % 12,
  ];
  const ziweiInSanFang = sanFangBranches.includes(ziweiPalace.branch);
  const tianfuInSanFang = sanFangBranches.includes(tianfuPalace.branch);
  if (!ziweiInSanFang || !tianfuInSanFang) return null;

  const samePalace = ziweiPalace.branch === tianfuPalace.branch;
  return {
    name: '紫府朝垣',
    level: 'excellent',
    description: samePalace
      ? '紫微天府同宫守命，帝星与财库星同垣，主尊贵稳重、财官双美，得辅弼吉星更能发挥。'
      : '紫微天府双帝星会照命宫三方四正，主格局尊贵、得贵人扶持，宜任要职，一生福厚。',
    palaces: samePalace
      ? [ziweiPalace.name]
      : [ziweiPalace.name, tianfuPalace.name],
    conditions: ['紫微、天府同在命宫三方四正（含同宫）'],
    source: '《紫微斗数全书》卷三「紫府朝垣活禄逢，终身福厚至三公」',
  };
}

/**
 * 马头带箭
 *
 * 采用定义：擎羊坐命宫于午。午为马头（子午为马之头尾，午属马），
 * 擎羊为刃、为箭；古籍原名「马头带剑」。
 *
 * 澄清：不是「天马 + 破军」。天马只居寅申巳亥，不可能与擎羊同宫；
 * 《紫微斗数全书》卷一〈定贵局〉注「谓马有刃是也不是居午格」，
 * 本实现从通行「擎羊守午命」口径，不把破军当箭。
 *
 * 出处：《紫微斗数全书》卷一〈定贵局〉「马头带剑，谓马有刃是也不是居午格」；
 * 卷一〈骨髓赋〉「马头带剑，镇卫边疆」。
 */
export function detectMaTouDaiJian(chart: ZiweiChart): Pattern | null {
  const mingPalace = chart.palaces.find(p => p.branch === chart.mingGongBranch);
  if (!mingPalace || mingPalace.branch !== 6) return null;
  if (!mingPalace.stars.some(s => s.name === '擎羊')) return null;

  return {
    name: '马头带箭',
    level: 'good',
    description: '擎羊守午宫命垣，午为马头、羊为刃箭，古称「马头带剑，镇卫边疆」。主果决刚强、行动力强，宜军警、执法、竞争性行业；见吉星制化则威权出众。',
    palaces: [mingPalace.name],
    conditions: ['命宫在午', '擎羊坐命宫'],
    source: '《紫微斗数全书》卷一〈定贵局〉「马头带剑，谓马有刃是也不是居午格」',
  };
}

/**
 * 禄马交驰
 *
 * 采用定义：禄存与天马同宫，或分居对宫相照（本仓库既有 API 提示口径）。
 * 仅「同宫或对宫」，不把三合宫算入，避免把「禄马交驰」放宽成普通会照。
 *
 * 出处：《紫微斗数全书》卷一〈骨髓赋〉「禄马最喜交驰」；
 * 卷二〈安天马星诀〉「不然禄马交驰亦吉」；
 * 本项目 app/api/interpret/route.ts 原口径：「禄存与天马同宫或对宫」。
 */
export function detectLuMaJiaoChi(chart: ZiweiChart): Pattern | null {
  const lucunPalace = findAnyStarPalace(chart, '禄存');
  const tianmaPalace = findAnyStarPalace(chart, '天马');
  if (!lucunPalace || !tianmaPalace) return null;

  const samePalace = lucunPalace.branch === tianmaPalace.branch;
  const opposite = (lucunPalace.branch - tianmaPalace.branch + 12) % 12 === 6;
  if (!samePalace && !opposite) return null;

  return {
    name: '禄马交驰',
    level: 'excellent',
    description: samePalace
      ? '禄存与天马同宫，财禄随驿马而动。主动中生财、越动越旺，宜外勤、商旅、跨区经营；此财多由辛劳奔波而得。'
      : '禄存与天马对宫交驰，财禄与行动相互激荡。主异地求财、事业奔波有成，动中得利；宜主动开拓，不宜守成。',
    palaces: samePalace
      ? [lucunPalace.name]
      : [lucunPalace.name, tianmaPalace.name],
    conditions: [samePalace ? '禄存与天马同宫' : '禄存与天马分居对宫'],
    source: '《紫微斗数全书》卷一〈骨髓赋〉「禄马最喜交驰」；本项目既有口径「同宫或对宫」',
  };
}

/**
 * 刑囚夹印
 *
 * 采用定义（本仓库权威底本）：天刑（刑）与廉贞（囚）同临命宫或身宫。
 * 这是《紫微斗数全书》卷一〈定贵局〉的原注「天刑廉贞同临身命，
 * 主武勇之人」，也是本仓库《排盘口径》唯一权威依据倪海厦教材所属体系
 * 可实际排出的形态。
 *
 * 流派说明：另有通行派别把「刑囚夹印」解为廉贞（囚）与擎羊（刑）
 * 分夹天相（印）。但在本项目安星表中，陀罗恒在禄存后一宫、擎羊恒在
 * 前一宫，廉贞与擎羊无法分居天相两侧同夹天相；该读法实际不可达
 * （1980–1995 全时辰抽样 0 例，可由 geometry 验证）。为不把不可达条件
 * 写成「永远 false」的死代码，本函数采用可达的古籍注文定义；
 * 任务所列三星由独立函数 detectLianYangJiaYin 保留，判「廉贞、擎羊
 * 分夹天相」这一通行形，便于调用方显式选择。
 *
 * 出处：《紫微斗数全书》卷一〈骨髓赋〉「刑囚夹印，刑杖惟司」；
 * 卷一〈定贵局〉注「天刑廉贞同临身命主武勇之人」。
 */
export function detectXingQiuJiaYin(chart: ZiweiChart): Pattern | null {
  const mingPalace = chart.palaces.find(p => p.branch === chart.mingGongBranch);
  const shenPalace = chart.palaces.find(p => p.branch === chart.shenGongBranch);
  const hasLianXing = (palace?: Palace) =>
    !!palace && palace.stars.some(s => s.name === '廉贞') &&
    palace.stars.some(s => s.name === '天刑');
  if (!hasLianXing(mingPalace) && !hasLianXing(shenPalace)) return null;

  const inMing = hasLianXing(mingPalace);
  return {
    name: '刑囚夹印',
    level: 'caution',
    description: '天刑为刑、廉贞为囚，两星同临命宫或身宫，古称「刑囚夹印，刑杖惟司」。主个性刚烈、行动果决，宜军警、执法、法律、医疗等需胆识的领域；若廉贞化忌或煞曜会聚，需防官非、契约与意外纠纷，宜守正自律。',
    palaces: [inMing ? mingPalace!.name : shenPalace!.name, '身宫'],
    conditions: ['天刑与廉贞同宫', '同宫之宫位为命宫或身宫'],
    source: '《紫微斗数全书》卷一〈定贵局〉注「天刑廉贞同临身命主武勇之人」',
  };
}

/**
 * 刑囚夹印（通行夹印形）
 *
 * 采用定义：廉贞（囚）与擎羊（刑）分居天相（印）前后相邻宫。
 * 该形在部分通行紫微斗数资料中称「刑囚夹印」，但以本项目安星表
 * 常态下不可达；保留为显式独立判定，不混入 detectXingQiuJiaYin，
 * 以免把不可达定义悄悄替代可达定义。
 *
 * 出处：通行定义；《紫微斗数全书》卷一〈骨髓赋〉「刑囚夹印，刑杖惟司」。
 */
export function detectLianYangJiaYin(chart: ZiweiChart): Pattern | null {
  const lianPalace = findStarPalace(chart, '廉贞');
  const xiangPalace = findStarPalace(chart, '天相');
  const yangPalace = findAnyStarPalace(chart, '擎羊');
  if (!lianPalace || !xiangPalace || !yangPalace) return null;

  const prev = (xiangPalace.branch + 11) % 12;
  const next = (xiangPalace.branch + 1) % 12;
  const flanks =
    (lianPalace.branch === prev && yangPalace.branch === next) ||
    (lianPalace.branch === next && yangPalace.branch === prev);
  if (!flanks) return null;

  return {
    name: '刑囚夹印（廉羊夹相）',
    level: 'caution',
    description: '廉贞为囚、擎羊为刑，两星分夹天相印星。主行事易遇法纪、契约或人事是非，需防冲动招怨；若廉贞化忌或煞曜再会，更应谨慎处理文书、合约与法律事务。',
    palaces: [lianPalace.name, xiangPalace.name, yangPalace.name],
    conditions: ['天相居中', '廉贞与擎羊分居天相前后相邻宫'],
    source: '通行定义：廉贞、擎羊夹天相；本仓库安星表下不可达',
  };
}

/**
 * 日月并明
 *
 * 采用定义：太阳与太阴均落于命宫三方四正（命、财、官、迁），
 * 且两星亮度均为庙或旺。日月可同宫，也可分居三方四正。
 * 「并明」重点是两星皆明亮，不采「必须在巳酉」等单派宫位限定。
 *
 * 出处：倪海厦《天纪·天机道》第13集讲「太阳太阴同时会到命宫，
 * 就叫做日月并明格」；《紫微斗数全书》卷一〈骨髓赋〉
 * 「日月并明，佐九重于尧殿」。
 */
export function detectRiYueBingMing(chart: ZiweiChart): Pattern | null {
  const sunPalace = findStarPalace(chart, '太阳');
  const moonPalace = findStarPalace(chart, '太阴');
  if (!sunPalace || !moonPalace) return null;

  const sanFangBranches = [
    chart.mingGongBranch,
    (chart.mingGongBranch + 4) % 12,
    (chart.mingGongBranch + 8) % 12,
    (chart.mingGongBranch + 6) % 12,
  ];
  if (!sanFangBranches.includes(sunPalace.branch)) return null;
  if (!sanFangBranches.includes(moonPalace.branch)) return null;
  if (!isMiaoWang(sunPalace, '太阳') || !isMiaoWang(moonPalace, '太阴')) return null;

  const sun = getStar(sunPalace, '太阳');
  const moon = getStar(moonPalace, '太阴');
  return {
    name: '日月并明',
    level: 'excellent',
    description: '太阳太阴同会命宫三方四正且均庙旺，日月并明、阴阳调和。主为人公正清明、做事左右逢源，一生荣华，事业格局宏大；再会科权禄则更显。',
    palaces: sunPalace.branch === moonPalace.branch
      ? [sunPalace.name]
      : [sunPalace.name, moonPalace.name],
    conditions: [
      `太阳、太阴同会命宫三方四正（${branchesLabel(sanFangBranches)}）`,
      `太阳${sun?.brightnessRaw ?? 'bright'}、太阴${moon?.brightnessRaw ?? 'bright'}，均庙旺`,
    ],
    source: '倪海厦《天纪·天机道》第13集；《紫微斗数全书》卷一〈骨髓赋〉「日月并明，佐九重于尧殿」',
  };
}

export function detectPatterns(chart: ZiweiChart): Pattern[] {
  const patterns: Pattern[] = [];
  const sanFang = getSanFangPalaces(chart);
  const sanFangStars = sanFang.flatMap(p => getMajorStarNames(p));
  const mingPalace = chart.palaces.find(p => p.branch === chart.mingGongBranch)!;
  const mingStars = getMajorStarNames(mingPalace);

  // ── 新增格局：紫府朝垣、马头带箭、禄马交驰、刑囚夹印、日月并明 ──
  // 独立判定后统一追加，不改变既有格局的原有行为。
  const ziFuChaoYuan = detectZiFuChaoYuan(chart);
  const maTouDaiJian = detectMaTouDaiJian(chart);
  const luMaJiaoChi = detectLuMaJiaoChi(chart);
  const xingQiuJiaYin = detectXingQiuJiaYin(chart);
  const lianYangJiaYin = detectLianYangJiaYin(chart);
  const riYueBingMing = detectRiYueBingMing(chart);
  for (const pattern of [
    ziFuChaoYuan,
    maTouDaiJian,
    luMaJiaoChi,
    xingQiuJiaYin,
    lianYangJiaYin,
    riYueBingMing,
  ]) {
    if (pattern) patterns.push(pattern);
  }

  // ── 1. 紫府同宫 ──────────────────────────────────────────
  const ziweiPalace = findStarPalace(chart, '紫微');
  const tianfuPalace = findStarPalace(chart, '天府');
  if (ziweiPalace && tianfuPalace && ziweiPalace.branch === tianfuPalace.branch) {
    patterns.push({
      name: '紫府同宫',
      level: 'excellent',
      description: '紫微天府同宫，帝相并临，尊贵之命。主人品行端正，一生衣食无忧，有领导才能，适合担任要职。',
      palaces: [ziweiPalace.name],
    });
  }

  // ── 2. 杀破狼 ──────────────────────────────────────────
  const shaPo = ['七杀', '破军', '贪狼'];
  const shaPoInSanFang = shaPo.filter(s => sanFangStars.includes(s));
  if (shaPoInSanFang.length >= 2) {
    patterns.push({
      name: '杀破狼格',
      level: 'good',
      description: '七杀破军贪狼入命三方，为开创进取之命格。主一生变动多、闯荡四方，适合创业、军警、业务等需要冲劲的领域，晚年方能守成。',
      palaces: sanFang.filter(p => getMajorStarNames(p).some(s => shaPo.includes(s))).map(p => p.name),
    });
  }

  // ── 3. 机月同梁 ──────────────────────────────────────────
  const jiyueliang = ['天机', '太阴', '天同', '天梁'];
  const jiyuliangInSanFang = jiyueliang.filter(s => sanFangStars.includes(s));
  if (jiyuliangInSanFang.length === jiyueliang.length) {
    patterns.push({
      name: '机月同梁格',
      level: 'good',
      description: '天机太阴天同天梁聚于命迁财官，主人聪慧善谋、文质彬彬，适合公职、学术、文艺、服务业，稳定求发展为上策。',
      palaces: sanFang.filter(p => getMajorStarNames(p).some(s => jiyueliang.includes(s))).map(p => p.name),
    });
  }

  // ── 4. 廉贞天相 ──────────────────────────────────────────
  const lianPalace = findStarPalace(chart, '廉贞');
  const xianPalace = findStarPalace(chart, '天相');
  if (lianPalace && xianPalace && lianPalace.branch === xianPalace.branch) {
    patterns.push({
      name: '廉贞天相格',
      level: 'good',
      description: '廉贞天相同宫，印绶格局，主人秉公处事，宜任公职或行政管理职务，有清廉之名，贵人相助。',
      palaces: [lianPalace.name],
    });
  }

  // ── 5. 武曲七杀 ──────────────────────────────────────────
  const wuPalace = findStarPalace(chart, '武曲');
  const qishaPalace = findStarPalace(chart, '七杀');
  if (wuPalace && qishaPalace && wuPalace.branch === qishaPalace.branch) {
    const inMingSanFang = sanFang.some(p => p.branch === wuPalace.branch);
    patterns.push({
      name: '武曲七杀',
      level: inMingSanFang ? 'excellent' : 'good',
      description: '武曲七杀同宫，将星配财星，主人果决刚毅、理财能力强，适合金融、军警、创业，一生奋斗中积财。',
      palaces: [wuPalace.name],
    });
  }

  // ── 6. 天同天梁 ──────────────────────────────────────────
  const tongPalace = findStarPalace(chart, '天同');
  const liangPalace = findStarPalace(chart, '天梁');
  if (tongPalace && liangPalace && tongPalace.branch === liangPalace.branch) {
    patterns.push({
      name: '天同天梁格',
      level: 'good',
      description: '天同天梁同宫，主人宽厚和善，乐于助人，宜从事医疗、教育、宗教、社会公益等荫庇他人的行业。',
      palaces: [tongPalace.name],
    });
  }

  // ── 7. 日月同宫/夹命 ──────────────────────────────────────
  const sunPalace = findStarPalace(chart, '太阳');
  const moonPalace = findStarPalace(chart, '太阴');
  if (sunPalace && moonPalace) {
    if (sunPalace.branch === moonPalace.branch) {
      patterns.push({
        name: '日月同宫',
        level: 'good',
        description: '太阳太阴同宫，光华映照，主人阴阳平衡，文武兼备，异性缘佳，事业顺遂，名声远播。',
        palaces: [sunPalace.name],
      });
    } else {
      const sunStar = sunPalace.stars.find(s => s.type === 'major' && s.name === '太阳');
      const moonStar = moonPalace.stars.find(s => s.type === 'major' && s.name === '太阴');
      const leftBranch = (chart.mingGongBranch + 1) % 12;
      const rightBranch = (chart.mingGongBranch + 11) % 12;
      const flanksMing =
        (sunPalace.branch === leftBranch && moonPalace.branch === rightBranch) ||
        (sunPalace.branch === rightBranch && moonPalace.branch === leftBranch);
      if (
        flanksMing &&
        mingStars.length === 0 &&
        sunStar?.brightness === 'bright' &&
        moonStar?.brightness === 'bright'
      ) {
        patterns.push({
          name: '日月夹命',
          level: 'excellent',
          description: '太阳太阴分居命宫两侧相邻宫，庙旺夹照空宫命垣，光明磊落，一生贵人相助，事业蓬勃，男主官贵，女主旺夫兴家。',
          palaces: [sunPalace.name, moonPalace.name],
        });
      }
    }
  }

  // ── 8. 紫微命宫 ──────────────────────────────────────────
  if (mingStars.includes('紫微') && !mingStars.includes('天府')) {
    patterns.push({
      name: '紫微入命',
      level: 'excellent',
      description: '紫微独坐命宫，帝王之星，主人有领导魅力、自尊心强，适合独当一面，一生孤高自傲但有贵气。',
      palaces: ['命宫'],
    });
  }

  // ── 9. 贪狼化禄 ──────────────────────────────────────────
  const tanPalace = findStarPalace(chart, '贪狼');
  if (tanPalace) {
    const tanStar = tanPalace.stars.find(s => s.name === '贪狼');
    if (tanStar?.siHua === '禄') {
      patterns.push({
        name: '贪狼化禄',
        level: tanPalace.branch === chart.mingGongBranch ? 'excellent' : 'good',
        description: '贪狼化禄，桃花带财，主人魅力出众、才艺多样，人际关系极佳，因人得财，事业多由人脉拓展。',
        palaces: [tanPalace.name],
      });
    }
  }

  // ── 10. 化忌入命/迁 ────────────────────────────────────
  const qianBranch = (chart.mingGongBranch + 6) % 12;
  for (const palace of chart.palaces) {
    if (palace.branch === chart.mingGongBranch || palace.branch === qianBranch) {
      const jiStar = palace.stars.find(s => s.siHua === '忌');
      if (jiStar) {
        patterns.push({
          name: `${jiStar.name}化忌入${palace.name.replace('宫', '')}`,
          level: 'caution',
          description: `${jiStar.name}化忌坐${palace.name}，需留意${
            palace.branch === chart.mingGongBranch
              ? '自身个性上的固执或心理障碍，凡事宜退一步思考'
              : '外出、异地、人际关系上的波折，宜守不宜动'
          }。化忌不一定坏，代表此星的能量需要特别关注。`,
          palaces: [palace.name],
        });
      }
    }
  }

  // ── 11. 左辅右弼夹命 ──────────────────────────────────
  const zuoPalace = chart.palaces.find(p => p.stars.some(s => s.name === '左辅'));
  const youPalace = chart.palaces.find(p => p.stars.some(s => s.name === '右弼'));
  if (zuoPalace && youPalace) {
    const mingB = chart.mingGongBranch;
    const left = (mingB + 1) % 12;
    const right = (mingB + 11) % 12;
    if (
      (zuoPalace.branch === left && youPalace.branch === right) ||
      (youPalace.branch === left && zuoPalace.branch === right)
    ) {
      patterns.push({
        name: '辅弼夹命',
        level: 'excellent',
        description: '左辅右弼夹辅命宫，一生贵人不断，逢凶化吉，遇难成祥，适合走仕途或大企业，有贵人提携之命。',
        palaces: ['命宫', zuoPalace.name, youPalace.name],
      });
    }
  }

  return patterns;
}

// 获取命宫核心关键词（用于摘要显示）
export function getMingGongSummary(chart: ZiweiChart): {
  stars: string[];
  keywords: string[];
  nature: string;
} {
  const mingPalace = chart.palaces.find(p => p.branch === chart.mingGongBranch);
  if (!mingPalace) return { stars: [], keywords: [], nature: '' };

  const majorStars = mingPalace.stars.filter(s => s.type === 'major');
  const starNames = majorStars.map(s => s.name);

  const keywordMap: Record<string, string[]> = {
    '紫微': ['尊贵', '独立', '领导'],
    '天机': ['智慧', '机变', '善谋'],
    '太阳': ['阳刚', '官贵', '慷慨'],
    '武曲': ['财富', '刚毅', '果断'],
    '天同': ['温和', '享福', '随缘'],
    '廉贞': ['才艺', '桃花', '多变'],
    '天府': ['财库', '稳重', '保守'],
    '太阴': ['柔美', '财富', '细腻'],
    '贪狼': ['欲望', '桃花', '多才'],
    '巨门': ['善辩', '多思', '口才'],
    '天相': ['辅佐', '行政', '稳健'],
    '天梁': ['荫护', '医药', '长辈'],
    '七杀': ['将星', '果决', '孤克'],
    '破军': ['开创', '变动', '破旧'],
  };

  const natureMap: Record<string, string> = {
    '紫微': '帝王星', '天机': '智慧星', '太阳': '贵人星',
    '武曲': '财帛星', '天同': '福德星', '廉贞': '桃花星',
    '天府': '财库星', '太阴': '财富星', '贪狼': '桃花星',
    '巨门': '是非星', '天相': '印绶星', '天梁': '荫庇星',
    '七杀': '将帅星', '破军': '变动星',
  };

  const keywords = starNames.flatMap(n => keywordMap[n] ?? []).slice(0, 5);
  const nature = starNames.length > 0 ? (natureMap[starNames[0]] ?? '') : '空宫';

  return { stars: starNames, keywords, nature };
}
