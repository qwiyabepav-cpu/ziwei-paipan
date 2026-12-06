import { BRANCHES, STEMS } from './constants';
import type { BrightnessRaw, Palace, SiHua, Star, ZiweiChart } from './types';

export type StarSystemCategory = 'solo' | 'dual' | 'malefic' | 'gender_brightness';
export type StarSystemPolarity = 'auspicious' | 'mixed' | 'warning';
export type StarSystemScope = 'palace' | 'shen_palace' | 'sanfang';

export interface StarSystemCondition {
  /** Allowed palace names when scope is 'palace' (omit to inspect all palaces) */
  palaces?: string[];
  /** Evaluation scope: single palace, 身宫, or 命宫三方四正 */
  scope?: StarSystemScope;
  /** Stars that must all appear in the target palace (or sanfang when scope='sanfang') */
  starsAll: string[];
  /** At least one of these stars must also appear */
  starsAny?: string[];
  /** None of these stars may appear in the target palace (or flanking for 辅弼) */
  starsAbsent?: string[];
  /** Require empty-major-star palace borrowing or direct presence; default false */
  allowBorrowed?: boolean;
  /** Require no other major stars besides starsAll in the target palace */
  soloMajorOnly?: boolean;
  /** Restrict to specific earthly branch indices (0=子..11=亥) */
  branches?: number[];
  /** Brightness requirement for the first star in starsAll ('bright'=庙/旺, 'dim'=陷/地) */
  brightness?: 'bright' | 'dim' | BrightnessRaw[];
  /** Brightness requirement for the second star in starsAll when dual */
  secondBrightness?: 'bright' | 'dim' | BrightnessRaw[];
  /** Gender filter */
  gender?: 'male' | 'female';
  /** Require at least one of these SiHua marks in the target palace */
  siHuaAny?: SiHua[];
  /** Require a specific star to carry a specific natal SiHua */
  starSiHua?: { star: string; siHua: SiHua };
  /** Check flanking palaces for 左辅/右弼 when assessing 孤君 */
  checkFlankFuBiAbsent?: boolean;
  /** Require that NOT both starsAny appear together (e.g. 左辅/右弼单星孤守) */
  exclusiveAny?: boolean;
}

export interface StarSystemRule {
  id: string;
  name: string;
  category: StarSystemCategory;
  polarity: StarSystemPolarity;
  priority: number;
  condition: StarSystemCondition;
  verdict: string;
  actionHint: string;
  source: string;
}

export interface StarSystemMatch {
  ruleId: string;
  name: string;
  category: StarSystemCategory;
  polarity: StarSystemPolarity;
  priority: number;
  palaceName: string;
  palaceBranch: number;
  ganzhi: string;
  matchedStars: string[];
  borrowed: boolean;
  verdict: string;
  actionHint: string;
  source: string;
}

const SHA_SET = new Set(['擎羊', '陀罗', '火星', '铃星', '地空', '地劫']);

function formatGanzhi(p: Palace): string {
  return `${STEMS[p.stem]}${BRANCHES[p.branch]}`;
}

function matchesBrightness(star: Star | undefined, req?: 'bright' | 'dim' | BrightnessRaw[]): boolean {
  if (!req) return true;
  if (!star) return false;
  const raw = star.brightnessRaw;
  if (Array.isArray(req)) {
    return raw ? req.includes(raw) : false;
  }
  if (req === 'bright') {
    return raw ? raw === '庙' || raw === '旺' : star.brightness === 'bright';
  }
  return raw ? raw === '陷' || raw === '地' : star.brightness === 'dim';
}

export const STAR_SYSTEM_RULES: StarSystemRule[] = [
  // =========================================================================
  // 一、十四主星分宫专断（覆盖紫微~破军十四主星与命/身/夫妻/财/官/疾/田/福/父/兄/子/友/迁）
  // =========================================================================
  {
    id: 'solo-ziwei-no-fubi-ming',
    name: '紫微坐命无辅弼·孤君格',
    category: 'solo',
    polarity: 'warning',
    priority: 92,
    condition: {
      palaces: ['命宫'],
      starsAll: ['紫微'],
      starsAbsent: ['左辅', '右弼', '天府'],
      checkFlankFuBiAbsent: true,
    },
    verdict: '帝座独行而缺左右辅弼夹拱，性本孤高厚重、事必躬亲，手下难留真正顶用的得力副手。',
    actionHint: '重大决策前强制找两位专业顾问或资深副手复核，忌一个人关门拍板。',
    source: '《天机道》[P05]、《听课笔记》03',
  },
  {
    id: 'solo-ziwei-with-fubi',
    name: '紫微得辅弼·君臣庆会',
    category: 'solo',
    polarity: 'auspicious',
    priority: 94,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['紫微'],
      starsAny: ['左辅', '右弼'],
    },
    verdict: '帝星得左辅右弼护持，正印官带显贵，主统御有方、本地或大平台稳步掌印掌权。',
    actionHint: '善用组织与举荐贤才来放大格局，切忌事必躬亲抢下属功劳。',
    source: '《天机道》[P05]、《骨髓赋》',
  },
  {
    id: 'solo-ziwei-qianyi',
    name: '紫微坐迁移·外地逢贵',
    category: 'solo',
    polarity: 'mixed',
    priority: 76,
    condition: {
      palaces: ['迁移宫'],
      starsAll: ['紫微'],
    },
    verdict: '帝星居迁移宫，出外发展反而易遇高层贵人与大平台照拂，但身在异乡骨子里仍感孤立。',
    actionHint: '事业半径宜跨出原籍五十里外布局，外地结交资深前辈比在家乡死磕更顺。',
    source: '《听课笔记》05、《天机道》[P09]',
  },
  {
    id: 'solo-tianji-ming',
    name: '天机守命·文官机敏格',
    category: 'solo',
    polarity: 'mixed',
    priority: 78,
    condition: {
      palaces: ['命宫'],
      starsAll: ['天机'],
      soloMajorOnly: true,
    },
    verdict: '天机独坐命垣，反应极快、擅企划拆解且带文官教职气场，但本身无解厄制化之力、思虑过重易耗神。',
    actionHint: '首选策士、幕僚、教研、公职或精密技术岗，忌靠冲动豪赌压重注。',
    source: '《天机道》[P05]、《听课笔记》03',
  },
  {
    id: 'solo-tianji-xiong-you',
    name: '天机入交友/兄弟·合而不深',
    category: 'solo',
    polarity: 'mixed',
    priority: 68,
    condition: {
      palaces: ['交友宫', '兄弟宫'],
      starsAll: ['天机'],
    },
    verdict: '天机落人际宫位主来往平和灵动，但人情多随利益或阶段变动而流动，难成铁板绑定的长期合伙人。',
    actionHint: '与同辈、朋友共事宜按项目清账结缘，忌把长期身家捆绑在同一口锅里。',
    source: '《听课笔记》05',
  },
  {
    id: 'solo-taiyang-bright-ming-guan',
    name: '太阳庙旺入命官·日照正位',
    category: 'solo',
    polarity: 'auspicious',
    priority: 90,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['太阳'],
      brightness: 'bright',
    },
    verdict: '阳星庙旺得正位，气宇光明、有武职/执法/主官威仪且不惧明面担责，白昼及台前行业最能放光。',
    actionHint: '宜走军警法政、公共管理或大品牌台前主理路线，越公开透明越起势。',
    source: '《天机道》[P05]、《天机道》[P13]',
  },
  {
    id: 'solo-taiyang-wuwang-caibo',
    name: '太阳旺守财帛·横财商道',
    category: 'solo',
    polarity: 'auspicious',
    priority: 82,
    condition: {
      palaces: ['财帛宫'],
      starsAll: ['太阳'],
      brightness: 'bright',
    },
    verdict: '太阳入财帛主非固定薪俸之经商大财（横财），敢承担波动者可做贸易、实业或自营老板。',
    actionHint: '适合做市场扩张与品牌流转生意，忌把自己困死在固定低薪岗位。',
    source: '《天机道》[P05]',
  },
  {
    id: 'solo-taiyang-dim-tianzhai-jie',
    name: '太阳落陷入田宅/疾厄·宅火目疾警讯',
    category: 'solo',
    polarity: 'warning',
    priority: 84,
    condition: {
      palaces: ['田宅宫', '疾厄宫'],
      starsAll: ['太阳'],
      brightness: 'dim',
    },
    verdict: '太阳夜出落陷于田宅防电路火患与家宅少阳光，落疾厄则直指眼目视力、血压与心脑火热之疾。',
    actionHint: '定期排查居家燃气电路及眼底心血管指标，忌长期昼夜颠倒熬夜伤目。',
    source: '《天机道》[P11]、《听课笔记》06',
  },
  {
    id: 'solo-wuqu-ming-cai',
    name: '武曲守命财·财星之王',
    category: 'solo',
    polarity: 'auspicious',
    priority: 86,
    condition: {
      palaces: ['命宫', '财帛宫'],
      starsAll: ['武曲'],
      brightness: 'bright',
    },
    verdict: '武曲为财星之王兼武官贵星，脾气来得快去得快、执行力狠辣果断，靠实业或金融硬算账起家。',
    actionHint: '首选实体营收、财务风控、金融或硬技术落地业务，忌拖泥带水搞人情生意。',
    source: '《天机道》[P05]、《听课笔记》03',
  },
  {
    id: 'solo-wuqu-fuqi-xingke',
    name: '武曲入夫妻·刚直少温存',
    category: 'solo',
    polarity: 'warning',
    priority: 76,
    condition: {
      palaces: ['夫妻宫'],
      starsAll: ['武曲'],
      allowBorrowed: true,
    },
    verdict: '武曲刚金寡宿入夫妻宫，配偶重实际算计与执行却缺情绪柔和，早婚极易陷入硬碰硬或分居冷战。',
    actionHint: '晚婚或各自专忙独立事业最优，家庭财务须明确规则而非凭情绪扯皮。',
    source: '《天机道终稿》案例、《骨髓赋》',
  },
  {
    id: 'solo-tiantong-renhe',
    name: '天同守命/交友·人和聚气',
    category: 'solo',
    polarity: 'auspicious',
    priority: 79,
    condition: {
      palaces: ['命宫', '交友宫', '官禄宫'],
      starsAll: ['天同'],
      brightness: 'bright',
    },
    verdict: '天同主人和与解厄，在人际与合作赛道上能聚拢人心、化戾气为助力，偏重合作共赢与服务口碑。',
    actionHint: '遇乱局或团队协作事务可先用人和搭台，但须配制衡条款防被人占便宜。',
    source: '《天机道》[P05]、《听课笔记》03',
  },
  {
    id: 'solo-tiantong-dim-fuqi',
    name: '天同落陷居夫妻·和顺反吉',
    category: 'solo',
    polarity: 'auspicious',
    priority: 72,
    condition: {
      palaces: ['夫妻宫'],
      starsAll: ['天同'],
      brightness: 'dim',
    },
    verdict: '天同本主人和福星，纵落陷居夫妻宫亦主伴侣性格温顺、少恶斗心眼，唯恐过度安逸散漫需后天督促。',
    actionHint: '婚内忌因小事摆烂逃避沟通，定下明确生活分工反而比强势星曜长久。',
    source: '《听课笔记》09',
  },
  {
    id: 'solo-lianzhen-xiongsu',
    name: '廉贞独守寅申·雄宿朝元格',
    category: 'solo',
    polarity: 'mixed',
    priority: 88,
    condition: {
      palaces: ['命宫'],
      starsAll: ['廉贞'],
      branches: [2, 8],
      soloMajorOnly: true,
    },
    verdict: '廉贞独坐寅申入庙成雄宿朝元，利武职军政及独当一面的经商老板，但晚景或盛期最易毁于桃花与官非。',
    actionHint: '盛年功成务必在酒色交际与合约税务上立死规矩，防一念放纵翻盘。',
    source: '《天机道》[P13]、《听课笔记》07',
  },
  {
    id: 'solo-lianzhen-ji',
    name: '廉贞化忌·桃花是非官非星',
    category: 'solo',
    polarity: 'warning',
    priority: 89,
    condition: {
      palaces: ['命宫', '夫妻宫', '官禄宫', '疾厄宫'],
      starsAll: ['廉贞'],
      starSiHua: { star: '廉贞', siHua: '忌' },
      allowBorrowed: true,
    },
    verdict: '廉贞为次桃花兼囚星，逢化忌主桃色纠纷、契约讼累或血光暗疾，感情在限内未过忌前绝难安稳。',
    actionHint: '婚恋宜过忌后成婚，职场严禁走灰色捷径或卷入暧昧三角纠缠。',
    source: '《听课笔记》12、《天机道》[P23]',
  },
  {
    id: 'solo-tianfu-no-jiede',
    name: '天府守命·文教细算且难解厄',
    category: 'solo',
    polarity: 'mixed',
    priority: 83,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['天府'],
      soloMajorOnly: true,
    },
    verdict: '天府为南斗财库文官教星，外表温和、内心极有主见且心眼细密，但天府本身毫无解厄制化之力，逢煞照样应灾。',
    actionHint: '宜走教研、公职、金融财务或企业守成管理，绝对别跨去硬拼军警武职或冒险搏杀。',
    source: '《天机道》[P05]、《天机道》[P21]',
  },
  {
    id: 'solo-tianfu-tianma-fuqi',
    name: '天府会天马居夫妻·贤内持家',
    category: 'solo',
    polarity: 'auspicious',
    priority: 77,
    condition: {
      palaces: ['夫妻宫'],
      starsAll: ['天府', '天马'],
      allowBorrowed: true,
    },
    verdict: '天府库星配天马入夫妻，主伴侣吃苦耐劳、善理财持家且能共担风霜，属务实顾家之佳配。',
    actionHint: '家宅理财可放心交由擅长守库一方统筹，忌在无谓面子消费上掣肘。',
    source: '《听课笔记》14',
  },
  {
    id: 'solo-taiyin-yuelang-tianmen',
    name: '太阴庙旺亥子守命·月朗天门/水澄桂萼',
    category: 'solo',
    polarity: 'auspicious',
    priority: 91,
    condition: {
      palaces: ['命宫'],
      starsAll: ['太阴'],
      branches: [0, 11],
      brightness: 'bright',
    },
    verdict: '夜月当空入庙守命，女命清秀灵慧、男命清贵仕途顺遂（水澄桂萼），主正财丰盈且带文官清流气象。',
    actionHint: '首选公职、科研、文教、财务或品牌清贵路线，财源重细水长流与不动产积累。',
    source: '《天机道》[P13]、《听课笔记》07',
  },
  {
    id: 'solo-taiyin-dim-xiongdi',
    name: '太阴落陷居兄弟·手足少靠或夭折',
    category: 'solo',
    polarity: 'warning',
    priority: 75,
    condition: {
      palaces: ['兄弟宫'],
      starsAll: ['太阴'],
      brightness: 'dim',
    },
    verdict: '太阴阴星落陷守兄弟宫，主兄弟姐妹缘分薄弱、独生或早年有手足折损、日后亦难在钱财上互借助力。',
    actionHint: '经济与事业规划全按独立核算设计，不指望手足兜底或联手合伙。',
    source: '《听课笔记》05',
  },
  {
    id: 'solo-tanlang-haizi-taohua',
    name: '贪狼居亥子·泛水桃花',
    category: 'solo',
    polarity: 'mixed',
    priority: 87,
    condition: {
      palaces: ['命宫', '夫妻宫', '福德宫'],
      starsAll: ['贪狼'],
      branches: [0, 11],
      allowBorrowed: true,
    },
    verdict: '贪狼入水乡亥子方成正格桃花星，主酒色财气赌欲炽盛、人脉魅力极强；旺则借名气社交发财，陷或逢煞则因欲破身。',
    actionHint: '演艺、公关、商务开拓可用其名气变现，私生活须设财务与男女边界防反噬。',
    source: '《天机道》[P09]、《天机道》[P13]',
  },
  {
    id: 'solo-tanlang-wu-wuguan',
    name: '贪狼居午/非水宫·武贵煞星勿乱批桃花',
    category: 'solo',
    polarity: 'mixed',
    priority: 81,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['贪狼'],
      branches: [6],
      brightness: 'bright',
    },
    verdict: '贪狼居午宫非水乡，不当单纯桃花看，实为刚狠执拗的武官星，遇火星铃星成火贵格主爆发式武贵与大财。',
    actionHint: '宜从事高度竞争、开拓或军警实业赛道，忌以温吞退让错失窗口期。',
    source: '《天机道》[P09]、《听课笔记》05',
  },
  {
    id: 'solo-jumen-bright-caiguan',
    name: '巨门庙旺守命/官·口才辩才正道',
    category: 'solo',
    polarity: 'mixed',
    priority: 82,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['巨门'],
      brightness: 'bright',
    },
    verdict: '巨门本主口舌暗星，庙旺则灾去大半转为犀利口才与条理辨析力，靠嘴巴、法律、教育或研究吃饭最贴题。',
    actionHint: '首选律师、讲师、咨询、公关谈判或精密审计，忌在私下传话惹口舌。',
    source: '《天机道》[P07]、《天机道》[P21]',
  },
  {
    id: 'solo-jumen-dim-or-ji',
    name: '巨门落陷或化忌·官司牢狱是非警示',
    category: 'solo',
    polarity: 'warning',
    priority: 90,
    condition: {
      palaces: ['命宫', '田宅宫', '交友宫', '迁移宫', '父母宫', '子女宫'],
      starsAll: ['巨门'],
      brightness: 'dim',
    },
    verdict: '巨门落陷不论何宫皆主严重口舌官非、暗箭构陷乃至牢狱风波；落田宅忌置争议产权，落交友忌合伙反目。',
    actionHint: '一切协议合同必须留书面铁证、严格守法合规，远离口舌是非圈与借贷担保。',
    source: '《天机道》[P07]、《天机道》[P21]',
  },
  {
    id: 'solo-jumen-caibo-gongzhi',
    name: '巨门守财帛·以口生财忌盲商',
    category: 'solo',
    polarity: 'mixed',
    priority: 74,
    condition: {
      palaces: ['财帛宫'],
      starsAll: ['巨门'],
      soloMajorOnly: true,
    },
    verdict: '巨门坐财帛主靠专业口才、公职或咨询议价取财，独自盲目重资产经商极易因账务契约争议破耗。',
    actionHint: '取财优先走专业顾问、教育、法务或公门俸禄，忌不签合同凭交情做大买卖。',
    source: '《听课笔记》15',
  },
  {
    id: 'solo-tianxiang-ming',
    name: '天相守命·天上宰相佐才星',
    category: 'solo',
    polarity: 'auspicious',
    priority: 84,
    condition: {
      palaces: ['命宫'],
      starsAll: ['天相'],
      soloMajorOnly: true,
    },
    verdict: '天相为印绶佐才星，为人厚道谦和、重体面秩序，天生适合当顶尖副手、幕僚或大平台核心执行官，位高而常不居头把交椅。',
    actionHint: '找对明主或正规大平台做二把手/核心管家最能放大身价，忌强出头硬扛全盘风险。',
    source: '《天机道》[P05]、《天机道》[P11]',
  },
  {
    id: 'solo-tianliang-wugong-ming',
    name: '天梁入庙居午命·允文允武一品官印',
    category: 'solo',
    polarity: 'auspicious',
    priority: 91,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['天梁'],
      branches: [6],
      brightness: 'bright',
    },
    verdict: '天梁庙旺坐午宫（寿星入庙），允文允武且带监察生杀之权，易居军警法检、医疗监督或核心主管高位。',
    actionHint: '宜走专业权威、公检法医或企业内控督导岗，但忌老气横秋好为人师。',
    source: '《天机道》[P05]、《天机道》[P13]',
  },
  {
    id: 'solo-tianliang-shishen-jie',
    name: '天梁入疾厄/官禄·食神外交与外来之灾',
    category: 'solo',
    polarity: 'mixed',
    priority: 73,
    condition: {
      palaces: ['疾厄宫', '官禄宫'],
      starsAll: ['天梁'],
      brightness: 'bright',
    },
    verdict: '天梁又名食神星，庙旺代表能吃能睡、内脏底子稳，官禄逢之主应酬交际多；若限年逢凶多属交通外伤而非内发暗疾。',
    actionHint: '控住应酬酒食体重并注意出行交通安全，少涉高危机械或夜间急行。',
    source: '《天机道》[P05]',
  },
  {
    id: 'solo-qisha-chaodou',
    name: '七杀朝斗/仰斗·申寅子午将星入命',
    category: 'solo',
    polarity: 'auspicious',
    priority: 90,
    condition: {
      palaces: ['命宫'],
      starsAll: ['七杀'],
      branches: [0, 2, 6, 8],
      brightness: 'bright',
      soloMajorOnly: true,
    },
    verdict: '七杀居寅申子午入庙朝斗（对宫紫府），将星独行其道，性格极刚极急却能独当一面、越硬的仗越打得赢。',
    actionHint: '首选开疆拓土、军警法纪、危机攻坚或独立操盘项目，忌听信谄言刚愎自用。',
    source: '《天机道》[P11]、《天机道》[P13]、《骨髓赋》',
  },
  {
    id: 'solo-qisha-fumu-xiongdi',
    name: '七杀独守父母/兄弟·刚克离靠',
    category: 'solo',
    polarity: 'warning',
    priority: 74,
    condition: {
      palaces: ['父母宫', '兄弟宫'],
      starsAll: ['七杀'],
      soloMajorOnly: true,
    },
    verdict: '孤刚将星落六亲宫，主长辈或手足脾气硬、聚少离多或早年即须离家独立闯荡，难享现成荫庇。',
    actionHint: '与原生家庭保持适当物理距离与边界，凡事靠自己白手建功立业。',
    source: '《听课笔记》05、《天机道》[P11]',
  },
  {
    id: 'solo-pojun-yingshi-rumiao',
    name: '破军子午守命·英星入庙',
    category: 'solo',
    polarity: 'mixed',
    priority: 88,
    condition: {
      palaces: ['命宫'],
      starsAll: ['破军'],
      branches: [0, 6],
      brightness: 'bright',
      soloMajorOnly: true,
    },
    verdict: '破军居子午正位为英星入庙，男命威震边疆大发武职开创；但破军本性孤僻自守、不重小利，无论男女皆忌早婚。',
    actionHint: '走破旧立新、军警工程或开拓型事业，婚恋宁缺毋滥，忌被母亲或长辈金钱绑架。',
    source: '《天机道》[P13]、《天机道》[P19]',
  },
  {
    id: 'solo-pojun-caibo',
    name: '破军守财帛·大进大出防漏财',
    category: 'solo',
    polarity: 'warning',
    priority: 78,
    condition: {
      palaces: ['财帛宫'],
      starsAll: ['破军'],
      allowBorrowed: true,
    },
    verdict: '破军为耗星入财帛，对金钱看得不重且敢一次梭哈，极易大赚一笔随即大破或流浪奔波求财。',
    actionHint: '到手现金必须强制转入定存或稳健硬资产，绝不可让活钱长期留在手边赌下一把。',
    source: '《天机道》[P07]、《听课笔记》05',
  },
  {
    id: 'solo-tianzhai-sha-ji',
    name: '田宅宫见忌煞·破祖业防产权纠纷',
    category: 'solo',
    polarity: 'warning',
    priority: 84,
    condition: {
      palaces: ['田宅宫'],
      starsAll: [],
      starsAny: ['地空', '地劫', '巨门'],
      siHuaAny: ['忌'],
    },
    verdict: '田宅为财库与祖业之宫，见化忌配空劫或巨门，主早年难承祖产、置业极易买到问题房或因不动产惹官非。',
    actionHint: '买房只选现房且查清产调，不与亲友共有产权，更不可借贷替人垫资买房。',
    source: '《天机道》[P03]、《听课笔记》12',
  },
  {
    id: 'solo-zinv-hua-ji',
    name: '子女宫化忌·子息缘薄或冲突大',
    category: 'solo',
    polarity: 'warning',
    priority: 85,
    condition: {
      palaces: ['子女宫'],
      starsAll: [],
      siHuaAny: ['忌'],
      allowBorrowed: true,
    },
    verdict: '化忌入子女宫（或空宫对冲化忌），按《天机道》断男丁极薄乃至无子，或亲子脾气硬顶冲突极深、晚年难指望贴身养老。',
    actionHint: '养老与资产提前独立安排，亲子教育重放手与边界，不可强加意志给下一代。',
    source: '《天机道》[P11]、《天机道》[P19]',
  },

  // =========================================================================
  // 二、十四主星核心双星组合全覆盖（24组双星同宫/会照规律）
  // =========================================================================
  {
    id: 'dual-zifu-yinshen',
    name: '紫府同宫·帝库坐垣格',
    category: 'dual',
    polarity: 'auspicious',
    priority: 95,
    condition: {
      palaces: ['命宫', '官禄宫', '财帛宫'],
      starsAll: ['紫微', '天府'],
      branches: [2, 8],
    },
    verdict: '紫微帝星与天府财库同坐寅申，居命官位列三台、爵禄荣昌；入财帛则极适合在大私企做高管或掌财权。',
    actionHint: '走稳健高端管理或大型实业平台，唯一戒律是防自满守旧、不肯用新锐副手。',
    source: '《天机道》[P11]、《听课笔记》06',
  },
  {
    id: 'dual-zitan-maoyou',
    name: '紫贪同宫·帝星桃花权欲并炽',
    category: 'dual',
    polarity: 'mixed',
    priority: 86,
    condition: {
      palaces: ['命宫', '夫妻宫', '福德宫'],
      starsAll: ['紫微', '贪狼'],
      branches: [3, 9],
      allowBorrowed: true,
    },
    verdict: '紫微配贪狼于卯酉，号「桃花犯主」，才华魅力与企图心极猛；女命若再逢化权则气场极强、易压制配偶令夫不安。',
    actionHint: '把旺盛表现欲与掌控欲全投向事业舞台，婚姻内务必收起居高临下的说教与控制。',
    source: '《天机道》[P25]、《天机道终稿》案例',
  },
  {
    id: 'dual-zixiang-chenxu',
    name: '紫相同宫·君相一体掌权佐政',
    category: 'dual',
    polarity: 'auspicious',
    priority: 85,
    condition: {
      palaces: ['命宫', '官禄宫', '父母宫'],
      starsAll: ['紫微', '天相'],
      branches: [4, 10],
    },
    verdict: '紫微天相同坐辰戌，刚柔兼济、既有主帅决断又懂行政调停；在命官主掌权机构负责人，在父母主双亲有官威体面。',
    actionHint: '极适合医疗院所、学校、大型机构主官或核心合伙决策席，遇无辅弼时戒刚愎。',
    source: '《天机道》[P19]、《天机道》[P25]、《天机道》[P27]',
  },
  {
    id: 'dual-zisha-sihai',
    name: '紫杀同宫·权星制煞化权',
    category: 'dual',
    polarity: 'mixed',
    priority: 87,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['紫微', '七杀'],
      branches: [5, 11],
    },
    verdict: '紫微帝星坐镇压制七杀将星，化煞为权，官禄遇之主官权压众、镇得住硬摊子；唯处事极狠、人际留余地少。',
    actionHint: '宜领军攻坚、做实业总裁或执法主管，处理团队矛盾忌一刀切逼死退路。',
    source: '《听课笔记》05、《天机道终稿》案例',
  },
  {
    id: 'dual-zipo-chouwei',
    name: '紫破同宫·破旧立新难安逸',
    category: 'dual',
    polarity: 'mixed',
    priority: 85,
    condition: {
      palaces: ['命宫', '迁移宫', '夫妻宫'],
      starsAll: ['紫微', '破军'],
      branches: [1, 7],
    },
    verdict: '紫微配破军于丑未，开创新局魄力极猛、喜颠覆旧秩序，坐迁移则外地成就大；坐夫妻主伴侣独立刚强难顺从。',
    actionHint: '适合改革重组、创业攻坚或驻外开拓，感情忌拿「必须听我的」硬绑伴侣。',
    source: '《天机道》[P11]、《天机道》[P21]',
  },
  {
    id: 'dual-jiyin-yinshen',
    name: '机阴同宫·巧思细腻藏情绪',
    category: 'dual',
    polarity: 'mixed',
    priority: 82,
    condition: {
      palaces: ['命宫', '夫妻宫', '福德宫'],
      starsAll: ['天机', '太阴'],
      branches: [2, 8],
      allowBorrowed: true,
    },
    verdict: '天机智慧配太阴细腻同居寅申，外表客气好商量、骨子里算盘极精，最易因重情念旧而在亲近之人身上暗吃哑巴亏。',
    actionHint: '适合规划、金融、文教、设计等精细专业，人际与婚恋忌反复猜心内耗。',
    source: '《天机道终稿》案例、《骨髓赋》',
  },
  {
    id: 'dual-jiju-maoyou',
    name: '机巨同宫·辩才犀利防二婚口舌',
    category: 'dual',
    polarity: 'warning',
    priority: 84,
    condition: {
      palaces: ['命宫', '夫妻宫', '兄弟宫'],
      starsAll: ['天机', '巨门'],
      branches: [3, 9],
      allowBorrowed: true,
    },
    verdict: '天机配巨门于卯酉，脑筋转得飞快且嘴上寸步不让；居命夫极易因讲道理撕破温情，女命多见二婚波折或早婚难安。',
    actionHint: '把辩才用在讲课、谈判、技术研发上，家里绝对禁止「非要赢下每一句嘴仗」。',
    source: '《天机道》[P27]、《天机道终稿》案例',
  },
  {
    id: 'dual-jiliang-chenxu',
    name: '机梁同宫·高明参谋策士格',
    category: 'dual',
    polarity: 'auspicious',
    priority: 81,
    condition: {
      palaces: ['命宫', '官禄宫', '子女宫'],
      starsAll: ['天机', '天梁'],
      branches: [4, 10],
    },
    verdict: '天机善谋配天梁荫佑同坐辰戌，为天生参谋幕僚、医药教研及公职督导人才；唯早年性急多疑，中年后方稳。',
    actionHint: '首选专业技术顾问、医疗医药、政策研究或大机构智囊，忌单枪匹马高杠杆投机。',
    source: '《天机道》[P05]、《听课笔记》09',
  },
  {
    id: 'dual-riyue-chouwei',
    name: '日月同宫丑未·阴阳昼夜交战',
    category: 'dual',
    polarity: 'mixed',
    priority: 83,
    condition: {
      palaces: ['命宫', '田宅宫', '福德宫'],
      starsAll: ['太阳', '太阴'],
      branches: [1, 7],
      allowBorrowed: true,
    },
    verdict: '太阳太阴同居丑未必有一亮一暗，性格外热内冷、情绪常在主动冲锋与退缩敏锐间摇摆，会昌曲成名但女命防感情多扰。',
    actionHint: '作息切忌颠倒，重大决定等情绪冷静一夜后再拍板，多借白天固定节奏稳住心神。',
    source: '《天机道》[P13]、《听课笔记》07',
  },
  {
    id: 'dual-juri-bright',
    name: '巨日同宫/旺照·大商巨富名嘴格',
    category: 'dual',
    polarity: 'auspicious',
    priority: 92,
    condition: {
      palaces: ['命宫', '财帛宫', '官禄宫'],
      starsAll: ['巨门', '太阳'],
      brightness: 'bright',
      secondBrightness: 'bright',
    },
    verdict: '巨门与太阳双双庙旺同垣（寅申等旺位），口才化财禄，主靠嘴皮、名声、跨界贸易成巨富显名。',
    actionHint: '做大品牌营销、媒体、外贸或高端顾问最旺，但名利越盛越要守住税务与口风。',
    source: '《天机道》[P13]、《天机道》[P21]',
  },
  {
    id: 'dual-juri-dim',
    name: '巨日失辉·表里不一与口舌损耗',
    category: 'dual',
    polarity: 'warning',
    priority: 86,
    condition: {
      scope: 'sanfang',
      starsAll: ['巨门', '太阳'],
      secondBrightness: 'dim',
    },
    verdict: '命三方四正会照巨门与失辉太阳（如巳亥对拱或太阳陷位），男命喜怒无常、台前台后反差极重，女命主偏房、晚婚或受离异对象牵绊且劳心。',
    actionHint: '婚恋绝不介入模糊三角关系，择偶看清对方底细再进场，言语务必留三分余地。',
    source: '《听课笔记》07、《天机道》[P21]、《天机道》[P29]',
  },
  {
    id: 'dual-riliang-maoyou',
    name: '日梁同宫卯酉·公职司法教研格',
    category: 'dual',
    polarity: 'auspicious',
    priority: 80,
    condition: {
      palaces: ['命宫', '官禄宫'],
      starsAll: ['太阳', '天梁'],
      branches: [3, 9],
    },
    verdict: '太阳配天梁于卯酉（卯宫日照雷门尤佳），兼有官贵与食神督导之象，适任公职、司法、医学、高校或专业执业师。',
    actionHint: '拿硬执照（医师、律师、会计师、教师）执业最有底气，忌急功近利走偏门。',
    source: '《天机道》[P15]、《听课笔记》07',
  },
  {
    id: 'dual-wufu-ziwu',
    name: '武府同宫子午·财库双全守业格',
    category: 'dual',
    polarity: 'auspicious',
    priority: 88,
    condition: {
      palaces: ['命宫', '财帛宫', '田宅宫'],
      starsAll: ['武曲', '天府'],
      branches: [0, 6],
    },
    verdict: '武曲财星之王配天府财库于子午，生财有道且极为守库聚财，田宅田产稳步增厚，重实利重结果。',
    actionHint: '宜深耕金融资产、实业经营与房产积累，唯一忌讳是过于算计小钱错失大格局合作。',
    source: '《天机道》[P05]、《天机道终稿》案例',
  },
  {
    id: 'dual-wutan-chouwei',
    name: '武贪同宫丑未·先熬后发晚成暴富',
    category: 'dual',
    polarity: 'auspicious',
    priority: 89,
    condition: {
      palaces: ['命宫', '财帛宫', '迁移宫'],
      starsAll: ['武曲', '贪狼'],
      branches: [1, 7],
      brightness: 'bright',
    },
    verdict: '武曲贪狼同入丑未庙旺，正格「武贪不发少年人」：早年冲撞见不到大钱，中壮年后胆识与人脉并到，主武贵或实业大富。',
    actionHint: '三十岁前死磕硬本领与核心人脉积累，三十五岁后风口一到敢果断重注扩张。',
    source: '《听课笔记》07、《天机道》[P13]、《天机道》[P27]',
  },
  {
    id: 'dual-wuxiang-yinshen',
    name: '武相同宫寅申·刚柔并用实务操盘',
    category: 'dual',
    polarity: 'auspicious',
    priority: 80,
    condition: {
      palaces: ['命宫', '财帛宫', '官禄宫'],
      starsAll: ['武曲', '天相'],
      branches: [2, 8],
    },
    verdict: '武曲果断财务手腕配天相印绶协调于寅申，既有算账落地能力又懂规则分寸，主掌大型组织财务或实务重权。',
    actionHint: '适合大企业CFO、项目总控、法财复合岗，忌替他人滥开保票盖印章。',
    source: '《天机道终稿》案例、《听课笔记》09',
  },
  {
    id: 'dual-wusha-maoyou-bright',
    name: '武杀同宫庙旺·离祖异乡武职建功',
    category: 'dual',
    polarity: 'mixed',
    priority: 86,
    condition: {
      palaces: ['命宫', '迁移宫', '福德宫'],
      starsAll: ['武曲', '七杀'],
      branches: [3, 9],
      brightness: 'bright',
    },
    verdict: '武曲配七杀刚性叠乘，离祖外出异乡方能发迹，男人从军警执法或硬核实业大利，若纯粹坐店经商反主劳多功少。',
    actionHint: '往外地大市场或硬核竞争赛道闯荡，切忌守在老家小圈子磨日子。',
    source: '《天机道》[P11]',
  },
  {
    id: 'dual-wusha-dim',
    name: '武杀落陷同宫·兵阵血光损伤警讯',
    category: 'dual',
    polarity: 'warning',
    priority: 91,
    condition: {
      palaces: ['命宫', '疾厄宫', '迁移宫', '福德宫'],
      starsAll: ['武曲', '七杀'],
      brightness: 'dim',
    },
    verdict: '武曲落陷配七杀落陷同垣，金属煞气过重，主剧烈碰撞、金属利器血光手术或硬碰硬惨败（兵阵折损象）。',
    actionHint: '严禁飙车、危险户外极限运动及冲动械斗，重器操作与出行必须守死安全规程。',
    source: '《天机道》[P13]、《听课笔记》07',
  },
  {
    id: 'dual-wupo-sihai',
    name: '武破同宫巳亥·将星得地破财再聚',
    category: 'dual',
    polarity: 'mixed',
    priority: 84,
    condition: {
      palaces: ['命宫', '官禄宫', '夫妻宫'],
      starsAll: ['武曲', '破军'],
      branches: [5, 11],
    },
    verdict: '武曲破军两颗武官星同会巳亥，权力欲望与破局冲劲极重；男命利武职开拓，女命则嫌性刚易被人利用、婚恋难顺从。',
    actionHint: '选允许独立拍板的变革型或技术型岗位，财务与合伙绝不轻信甜言蜜语垫资。',
    source: '《听课笔记》07、《天机道》[P13]',
  },
  {
    id: 'dual-tongyin-ziwu',
    name: '同阴同宫子午·水澄温润宜公职稳财',
    category: 'dual',
    polarity: 'auspicious',
    priority: 82,
    condition: {
      palaces: ['命宫', '财帛宫', '田宅宫'],
      starsAll: ['天同', '太阴'],
      branches: [0, 6],
    },
    verdict: '天同太阴同驻子午（子宫水澄桂萼尤佳），为人温良重情义、正财稳健；午宫落陷则较劳心求成，宜细水长流。',
    actionHint: '宜走文教、医药、公职或稳健服务型现金流，忌贪快搞高风险短线博弈。',
    source: '《天机道》[P13]、《天机道终稿》案例',
  },
  {
    id: 'dual-tongju-chouwei',
    name: '同巨同宫丑未·先暗后明防夫妻暗较劲',
    category: 'dual',
    polarity: 'warning',
    priority: 80,
    condition: {
      palaces: ['命宫', '夫妻宫', '福德宫'],
      starsAll: ['天同', '巨门'],
      branches: [1, 7],
      allowBorrowed: true,
    },
    verdict: '天同配巨门同落丑未，外表温和却常心怀隐忧猜忌、有话不直说而闷在肚里；落夫妻主婚后暗里拉锯消耗。',
    actionHint: '遇事有矛盾须当面摆事实摊开讲清，绝不可玩冷战猜测与事后翻旧账。',
    source: '《天机道》[P15]、《听课笔记》03',
  },
  {
    id: 'dual-tongliang-yinshen',
    name: '同梁同宫寅申·机月同梁作吏人',
    category: 'dual',
    polarity: 'auspicious',
    priority: 83,
    condition: {
      palaces: ['命宫', '官禄宫', '财帛宫'],
      starsAll: ['天同', '天梁'],
      branches: [2, 8],
    },
    verdict: '天同人和配天梁荫星同守寅申，典型「机月同梁作吏人」核心结构，稳重守规则，大宜公职、医疗、教育及大机构专业岗。',
    actionHint: '依托大平台或体制规则稳步升迁，忌轻信风口盲目辞职重资产单干。',
    source: '《听课笔记》15、《骨髓赋》',
  },
  {
    id: 'dual-lianfu-chenxu',
    name: '廉府同宫辰戌·清廉稳重打工正财格',
    category: 'dual',
    polarity: 'auspicious',
    priority: 79,
    condition: {
      palaces: ['命宫', '夫妻宫', '官禄宫'],
      starsAll: ['廉贞', '天府'],
      branches: [4, 10],
      allowBorrowed: true,
    },
    verdict: '廉贞清廉配天府厚重于辰戌，为人正派讲规矩；在夫妻主配偶温和清秀、重正财稳健，不搞投机歪门邪道。',
    actionHint: '靠稳健受薪与大机构晋升积累财富，勿被旁人暴富故事诱惑下场投机。',
    source: '《听课笔记》05',
  },
  {
    id: 'dual-liantan-sihai-dim',
    name: '廉贪陷落巳亥·半空折翅天罗地网',
    category: 'dual',
    polarity: 'warning',
    priority: 97,
    condition: {
      palaces: ['命宫', '迁移宫', '夫妻宫', '福德宫', '身宫'],
      starsAll: ['廉贞', '贪狼'],
      branches: [5, 11],
      brightness: 'dim',
      allowBorrowed: true,
    },
    verdict: '廉贞贪狼双落陷于巳亥天罗地网（含对冲命夫福身），号「半空折翅」：主三十岁前后或盛年骤起波折，极防疾厄暗发、情色官非或轻生失守。',
    actionHint: '彻底远离酒色财气赌、不借高息贷、重体检防隐疾，情绪低谷期立即向亲友与专业医师求助。',
    source: '《天机道》[P11]、《听课笔记》06',
  },
  {
    id: 'dual-lianxiang-ziwu',
    name: '廉相同宫子午·清刚配印重规矩',
    category: 'dual',
    polarity: 'mixed',
    priority: 78,
    condition: {
      palaces: ['命宫', '官禄宫', '财帛宫'],
      starsAll: ['廉贞', '天相'],
      branches: [0, 6],
    },
    verdict: '廉贞之锐配天相之稳同驻子午，宜法务、行政合规、纪律督察岗；最怕再逢刑忌夹或官非星引动契约诉讼。',
    actionHint: '重大签字审批务必三方复核留痕，不替任何人背书担保。',
    source: '《天机道》[P05]、《天机道终稿》案例',
  },
  {
    id: 'dual-liansha-chouwei-bright',
    name: '廉杀庙旺同宫未丑·积富武贵显威',
    category: 'dual',
    polarity: 'auspicious',
    priority: 86,
    condition: {
      palaces: ['命宫', '官禄宫', '财帛宫'],
      starsAll: ['廉贞', '七杀'],
      branches: [1, 7],
      brightness: 'bright',
    },
    verdict: '廉贞七杀庙旺同临丑未（未宫尤稳），「凶处藏吉」之象：历经高压磨砺后反能积聚厚财或掌握实务重权。',
    actionHint: '中年三四十岁当权或事业发力期敢担重责，守法合规即可化煞为大财。',
    source: '《天机道》[P13]、《听课笔记》07',
  },
  {
    id: 'dual-liansha-dim',
    name: '廉杀落陷会三方·半路折损横祸警示',
    category: 'dual',
    polarity: 'warning',
    priority: 93,
    condition: {
      scope: 'sanfang',
      starsAll: ['廉贞', '七杀'],
      brightness: 'dim',
      secondBrightness: 'dim',
    },
    verdict: '廉贞（亥陷）与七杀（卯陷）会照命三方四正（若再逢煞忌叠冲），古诀「半路埋尸」，吉处藏凶最忌暗处骤发交通血光、突发恶疾或致命冲突。',
    actionHint: '坚决戒怒戒飙车、高危工地与夜间独行，每年定期做全身深层筛查。',
    source: '《天机道》[P11]、《听课笔记》06',
  },
  {
    id: 'dual-lianpo-maoyou',
    name: '廉破同宫卯酉·水中作冢与生离死别',
    category: 'dual',
    polarity: 'warning',
    priority: 94,
    condition: {
      palaces: ['命宫', '迁移宫', '夫妻宫', '福德宫', '疾厄宫'],
      starsAll: ['廉贞', '破军'],
      branches: [3, 9],
      allowBorrowed: true,
    },
    verdict: '廉贞破军聚于卯酉，号「水中作冢」：入命迁疾防溺水肾泌尿及突发重疾，入夫妻/福德则主配偶生离或死别极险。',
    actionHint: '避开涉水高危活动及不规范婚姻关系，婚配宜晚婚/年差7岁以上或结合阳宅方位调度。',
    source: '《天机道》[P15]、《天机道》[P21]、《听课笔记》06',
  },

  // =========================================================================
  // 三、煞星 / 空劫 / 四化 / 孤星规则
  // =========================================================================
  {
    id: 'malefic-sha-bright-good-in-bad',
    name: '煞星庙旺·凶处藏吉明险可过',
    category: 'malefic',
    polarity: 'mixed',
    priority: 75,
    condition: {
      palaces: ['命宫', '官禄宫', '迁移宫'],
      starsAll: [],
      starsAny: ['擎羊', '陀罗', '火星', '铃星'],
      brightness: 'bright',
    },
    verdict: '六煞星入庙旺宫位为「凶处藏吉」：冲突、压力与风险摆在明面上看得见，只要戒之初、有防备就能扛过去，反成破局锋芒。',
    actionHint: '不抱侥幸心，把每场竞争和危机当明棋预演，先备预案再动即可全身而退。',
    source: '《天机道》[P07]、《天机道》[P11]',
  },
  {
    id: 'malefic-sha-dim-bad-in-good',
    name: '煞星落陷·吉处藏凶暗险最毒',
    category: 'malefic',
    polarity: 'warning',
    priority: 88,
    condition: {
      palaces: ['命宫', '夫妻宫', '财帛宫', '疾厄宫', '迁移宫'],
      starsAll: [],
      starsAny: ['擎羊', '陀罗', '火星', '铃星'],
      brightness: 'dim',
    },
    verdict: '煞星落陷或地级为「吉处藏凶」：表面看似风平浪静，实则暗处伏下背叛、旧疾爆破或合同陷阱，最怕得意忘形时翻车。',
    actionHint: '越顺风越要收住野心与虚荣，关键合同一律第三方背调、体检绝不拖延。',
    source: '《天机道》[P07]、《天机道》[P11]',
  },
  {
    id: 'malefic-dijie-solo',
    name: '地劫独守无正星·半空踩空大凶',
    category: 'malefic',
    polarity: 'warning',
    priority: 92,
    condition: {
      palaces: ['命宫', '迁移宫', '疾厄宫', '财帛宫'],
      starsAll: ['地劫'],
      starsAbsent: ['紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军'],
    },
    verdict: '地劫孤星独守空垣（无十四主星压阵），本宫与对冲宫俱凶：主计划半路夭折、血汗投入归零或突发意外横损。',
    actionHint: '绝对禁止在该维度加杠杆、押身家；逢大限流年踩入更要彻底收拢战线保本。',
    source: '《天机道》[P15]、《听课笔记》08',
  },
  {
    id: 'malefic-wuqu-dijie',
    name: '武曲同地劫·破小财不伤大局',
    category: 'malefic',
    polarity: 'mixed',
    priority: 77,
    condition: {
      palaces: ['命宫', '财帛宫', '田宅宫'],
      starsAll: ['武曲', '地劫'],
    },
    verdict: '武曲刚财得逢地劫同宫，仅作局部周转损耗或破小财看，不足以撼动大财星根基（远轻于地劫独守空宫）。',
    actionHint: '账面上预留一笔应急损益缓冲金即可，不因小损耗乱掉长线节奏。',
    source: '《天机道》[P15]、《听课笔记》08',
  },
  {
    id: 'malefic-kongjie-caibo',
    name: '空劫入财帛·财如流水过手难留',
    category: 'malefic',
    polarity: 'warning',
    priority: 86,
    condition: {
      palaces: ['财帛宫'],
      starsAll: [],
      starsAny: ['地空', '地劫'],
    },
    verdict: '地空地劫居财帛，钱财最易在半路被截胡或因错信他人、盲目扩张化为泡影，过手大而沉淀少。',
    actionHint: '首选专业技术或创意冷门取酬，绝对排除替人担保、垫资合伙与短线炒币炒股。',
    source: '《骨髓赋》、《听课笔记》10',
  },
  {
    id: 'malefic-matou-daijian',
    name: '擎羊午宫守命·马头带箭格',
    category: 'malefic',
    polarity: 'mixed',
    priority: 83,
    condition: {
      palaces: ['命宫'],
      starsAll: ['擎羊'],
      branches: [6],
    },
    verdict: '擎羊守午宫命垣，古名「马头带箭，镇卫边疆」，性情极为刚决果断、敢啃硬骨头，但极易伤人伤己见血光。',
    actionHint: '宜往军警、外科、执法或高竞争外拓跑道发泄锋芒，日常戒怒防利器碰撞。',
    source: '《紫微斗数全书》卷一、《天机道》[P07]',
  },
  {
    id: 'malefic-jiaoyou-sha-ji',
    name: '交友宫见破军/六煞/化忌·合伙必败',
    category: 'malefic',
    polarity: 'warning',
    priority: 90,
    condition: {
      palaces: ['交友宫'],
      starsAll: [],
      starsAny: ['破军', '擎羊', '陀罗', '火星', '铃星', '地空', '地劫', '巨门'],
      siHuaAny: ['忌'],
    },
    verdict: '仆役（交友）宫集聚空耗煞星或化忌，合伙必败、亲友借钱或作保必反目成仇，替朋友奔波白忙且破大财。',
    actionHint: '独立操盘或纯甲乙方契约合作，绝对排除与朋友熟人合伙投钱、联名借贷。',
    source: '《天机道》[P03]、《天机道》[P15]、《听课笔记》09',
  },
  {
    id: 'malefic-yangtuo-jie-blood',
    name: '疾厄宫见擎羊/陀罗·开刀血光旧疾警示',
    category: 'malefic',
    polarity: 'warning',
    priority: 82,
    condition: {
      palaces: ['疾厄宫'],
      starsAll: [],
      starsAny: ['擎羊', '陀罗'],
    },
    verdict: '羊陀血光刑刃入疾厄宫，对应地支所属脏腑经络易遇手术开刀、筋骨创伤或久拖不愈之顽疾。',
    actionHint: '按疾厄地支对应脏腑做早筛，不硬扛小病成大手术，运动与驾驶谨防拉伤磕碰。',
    source: '《听课笔记》12、《天机道》[P03]',
  },
  {
    id: 'malefic-huotan-lingtan',
    name: '火贪/铃贪会照·暴发与暴落一线之隔',
    category: 'malefic',
    polarity: 'mixed',
    priority: 89,
    condition: {
      palaces: ['命宫', '财帛宫', '官禄宫', '迁移宫'],
      starsAll: ['贪狼'],
      starsAny: ['火星', '铃星'],
    },
    verdict: '贪狼同会火星或铃星，贪狼庙旺且无空劫时成「火贪/铃贪」爆发格，主突发横财武贵；若落陷或夹空劫则先赢后惨赔。',
    actionHint: '机会来时敢抓但盈利达到目标必须分批落袋锁仓，绝不把爆发当常态无限加码。',
    source: '《天机道》[P09]、《听课笔记》05',
  },
  {
    id: 'malefic-guxing-fubi-fuqi',
    name: '左辅或右弼单守夫妻/父母/兄弟·孤星波折',
    category: 'malefic',
    polarity: 'warning',
    priority: 80,
    condition: {
      palaces: ['夫妻宫', '父母宫', '兄弟宫', '子女宫'],
      starsAll: [],
      starsAny: ['左辅', '右弼'],
      starsAbsent: ['紫微'],
      exclusiveAny: true,
    },
    verdict: '辅弼单星入有人的宫位而无紫微统帅，号「孤星独守」：入夫妻主二婚或感情生疏，入父母主双亲分离，入兄弟难得助力。',
    actionHint: '六亲关系须靠清晰规则与留白维系，婚恋勿将「帮手变第三者介入」。',
    source: '《天机道》[P13]、《天机道》[P21]、《听课笔记》07',
  },
  {
    id: 'malefic-ke-ji-same-palace',
    name: '化科化忌同宫·才艺与杀伐并见',
    category: 'malefic',
    polarity: 'warning',
    priority: 83,
    condition: {
      palaces: ['命宫', '财帛宫', '官禄宫', '夫妻宫'],
      starsAll: [],
      siHuaAny: ['科', '忌'],
      allowBorrowed: false,
    },
    verdict: '科主名气才艺、忌主劫杀阻滞，科忌同宫须防「因专长反惹祸、因成名惹官司」或从事高危切割、执法外科等带杀行当。',
    actionHint: '若走外科、审计、法务等「以杀止杀」正当行业反能转化；平时极防文书签名出错吃官司。',
    source: '《天机道》[P21]',
  },
  {
    id: 'malefic-caibo-quan-lucun',
    name: '财帛宫权禄相逢·必做事业当老板',
    category: 'malefic',
    polarity: 'auspicious',
    priority: 88,
    condition: {
      palaces: ['财帛宫'],
      starsAll: ['禄存'],
      siHuaAny: ['权'],
    },
    verdict: '化权配禄存同聚财帛宫（权禄相逢），天生不甘给人打死工，必然自己掌账、创业当老板或带独立利润盘子。',
    actionHint: '趁黄金大限筹备主理人赛道，财务权与审批权抓牢在手方能做大。',
    source: '《天机道》[P15]、《听课笔记》09',
  },
  {
    id: 'malefic-guanlu-huaquan',
    name: '官禄宫化权·星得正位必掌印权',
    category: 'malefic',
    polarity: 'auspicious',
    priority: 87,
    condition: {
      palaces: ['官禄宫'],
      starsAll: [],
      siHuaAny: ['权'],
    },
    verdict: '化权主官印性刚，正入官禄宫乃「星得正位」：主控局、独当一面带团队或掌公私部门实权，屈居庸主之下反生摩擦。',
    actionHint: '优选能明确担责掌权的核心管理位或自主负责业务线，忌甘心当边缘打杂。',
    source: '《天机道》[P05]、《天机道》[P15]',
  },
  {
    id: 'malefic-fude-ji',
    name: '福德宫化忌·心病内耗兼损婚姻财福',
    category: 'malefic',
    polarity: 'warning',
    priority: 91,
    condition: {
      palaces: ['福德宫'],
      starsAll: [],
      siHuaAny: ['忌'],
      allowBorrowed: true,
    },
    verdict: '福德宫为一世福禄兼婚姻精神底盘，化忌入福德主天生多思钻牛角尖、常觉不顺，且对冲财帛导致情绪化破财与婚内冷耗。',
    actionHint: '必须靠高规律体力作息与宗教哲学/专业修行把「念头」放宽，忌闲居独坐钻死胡同。',
    source: '《天机道》[P03]、《天机道》[P15]、《听课笔记》09',
  },

  // =========================================================================
  // 四、男女命分论、身宫专断与庙陷对照规则
  // =========================================================================
  {
    id: 'gb-female-taiyang-dim-mingfu',
    name: '女命太阳落陷守命夫·夫父少靠宜大龄/二婚配',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 90,
    condition: {
      palaces: ['命宫', '夫妻宫'],
      starsAll: ['太阳'],
      brightness: 'dim',
      gender: 'female',
      allowBorrowed: true,
    },
    verdict: '女命太阳代表父、夫、子，太阳落陷则披星戴月独扛重担，正常早婚配同龄人极易生离死别或怨偶劳心。',
    actionHint: '婚配优选年长7岁以上、历练成熟或有过婚史者，同时保持经济完全独立。',
    source: '《天机道》[P29]、《听课笔记》15',
  },
  {
    id: 'gb-female-taiyang-bright-mingfu',
    name: '女命太阳庙旺·旺夫清亮然性刚劳心',
    category: 'gender_brightness',
    polarity: 'auspicious',
    priority: 81,
    condition: {
      palaces: ['命宫', '夫妻宫'],
      starsAll: ['太阳'],
      brightness: 'bright',
      gender: 'female',
    },
    verdict: '女命逢太阳庙旺守命夫，性格热忱大方、极旺丈夫与子女前程；惟个人好强挑重担，容易替家人操心过度。',
    actionHint: '学会把家务与家族事务合理分权给伴侣，别一个人大包大揽揽光所有累活。',
    source: '《天机道》[P05]、《听课笔记》10',
  },
  {
    id: 'gb-male-taiyin-ji',
    name: '男命太阴化忌/陷·婆媳失和与母权掣肘',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 88,
    condition: {
      palaces: ['命宫', '夫妻宫', '父母宫', '田宅宫', '福德宫'],
      starsAll: ['太阴'],
      starSiHua: { star: '太阴', siHua: '忌' },
      gender: 'male',
    },
    verdict: '男命太阴代表母亲与妻子，太阴化忌必主婆媳天生气场冲突、母亲过度干预婚事，甚至连累婚姻折损或太太为二婚。',
    actionHint: '婚后务必与父母分居（独立居住空间），男方绝不可做「让妈管媳妇」的传话筒。',
    source: '《天机道》[P27]、《听课笔记》12',
  },
  {
    id: 'gb-female-taiyin-ming',
    name: '女命太阴坐命·柔美细腻宜正财清流',
    category: 'gender_brightness',
    polarity: 'auspicious',
    priority: 80,
    condition: {
      palaces: ['命宫'],
      starsAll: ['太阴'],
      gender: 'female',
    },
    verdict: '女命太阴坐命主气质柔美、举止斯文有女人味，事业多走文官、金融财务或教职正财路线，宜静水深流积累不动产。',
    actionHint: '首选稳健资产管理或文教行政岗位，最忌受甜言蜜语哄骗去替人背债。',
    source: '《天机道》[P05]、《听课笔记》03',
  },
  {
    id: 'gb-female-tianxiang-ming',
    name: '女命天相坐命·贤佐良才最宜女命',
    category: 'gender_brightness',
    polarity: 'auspicious',
    priority: 86,
    condition: {
      palaces: ['命宫'],
      starsAll: ['天相'],
      gender: 'female',
    },
    verdict: '《天机道》明断女命以天相坐命为上佳：处事温和厚道、进退有度不争死权，极能旺夫辅佐团队而自身体面安稳。',
    actionHint: '担任核心参谋、大机构专业主理或与强实干型伴侣互补共赢，忌压抑自己委屈求全。',
    source: '《天机道》[P11]、《天机道》[P05]',
  },
  {
    id: 'gb-female-wuguan-stars',
    name: '女命逢武官刚星·女身男命易孤独强扛',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 85,
    condition: {
      palaces: ['命宫', '福德宫'],
      starsAll: [],
      starsAny: ['七杀', '破军', '武曲'],
      gender: 'female',
    },
    verdict: '七杀、破军、武曲皆为刚猛武官星，女命拿到主个性硬朗不服输、凡事自己扛，若入福德更易有精神孤独与难妥协之象。',
    actionHint: '事业上放手去做大女主强业务，回到亲密关系则须刻意收住命令口吻与防备心。',
    source: '《天机道》[P11]、《天机道》[P19]、《听课笔记》10',
  },
  {
    id: 'gb-female-ziwei-fude',
    name: '女命紫微独坐福德·性高难入凡俗眼',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 82,
    condition: {
      palaces: ['福德宫'],
      starsAll: ['紫微'],
      starsAbsent: ['左辅', '右弼'],
      gender: 'female',
      soloMajorOnly: true,
    },
    verdict: '女命福德宫独见紫微而少辅弼，骨子里眼光极高、精神洁癖重且性本孤，婚后常觉伴侣配不上自己的精神要求。',
    actionHint: '择偶优先选志趣格调相当或各自保有精神空间的伴侣，切忌拿帝王标准挑剔日常琐事。',
    source: '《天机道》[P05]',
  },
  {
    id: 'gb-male-juri-vs-female',
    name: '女命巨日格·偏房情路警示',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 87,
    condition: {
      scope: 'sanfang',
      starsAll: ['巨门', '太阳'],
      gender: 'female',
    },
    verdict: '《天机道》特论女命命三方四正会聚巨日格（同宫或对拱），主口舌操心极重，感情极易走入偏房、聚少离多或先散后合格局。',
    actionHint: '绝对排除不明不白的第三者或无名分关系，婚前必核查对方婚姻清白度。',
    source: '《天机道》[P21]、《天机道》[P23]、《听课笔记》11',
  },
  {
    id: 'gb-shen-qisha',
    name: '七杀临身宫·一辈子多败少成警讯',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 95,
    condition: {
      scope: 'shen_palace',
      starsAll: ['七杀'],
    },
    verdict: '倪师铁口：「最怕七杀临身，一辈子多败少成、劳心奔波」。无论先天命宫多稳，中年后天行运常遇硬仗拆台或反复清零重来。',
    actionHint: '后天每逢大限转向务必「先保底再进攻」，善用居住方位与稳健合伙人制衡冲动，绝不孤注一掷。',
    source: '《天机道》[P09]、《天纪精要》',
  },
  {
    id: 'gb-shen-caibo-female',
    name: '女命身宫落财帛·必为职业妇女',
    category: 'gender_brightness',
    polarity: 'auspicious',
    priority: 84,
    condition: {
      scope: 'shen_palace',
      palaces: ['财帛宫'],
      starsAll: [],
      gender: 'female',
    },
    verdict: '女性身宫在财帛宫，后天骨子里一定要进私企掌财或自己做生意当职业女性，强行归隐当全职主妇反而浑身憋屈生病。',
    actionHint: '婚育后也绝对保留独立赚钱赛道与现金主权，工作就是最好的气场护身符。',
    source: '《天机道》[P09]、《天纪精要》',
  },
  {
    id: 'gb-shen-guanlu',
    name: '身宫落官禄·后天志在公门与职权',
    category: 'gender_brightness',
    polarity: 'auspicious',
    priority: 76,
    condition: {
      scope: 'shen_palace',
      palaces: ['官禄宫'],
      starsAll: [],
    },
    verdict: '身宫寄于官禄宫，后天人生核心执念与发力点全在职位、名位与公门/大机构晋升，越往中年越看重社会头衔与舞台。',
    actionHint: '事业规划优先瞄准有明确晋升阶梯的正规军与大平台，忌频繁裸辞打散工。',
    source: '《天机道》[P09]、《听课笔记》05',
  },
  {
    id: 'gb-shen-qianyi',
    name: '身宫落迁移·后天异乡发展格局',
    category: 'gender_brightness',
    polarity: 'mixed',
    priority: 78,
    condition: {
      scope: 'shen_palace',
      palaces: ['迁移宫'],
      starsAll: [],
    },
    verdict: '身宫在迁移宫，先天根基虽在原籍，后天大发展必然离乡背井、远走外地或跨城跨国方能真正打开局面。',
    actionHint: '早年定好专业基石后即可大胆向外地中心城市迁徙，留守本地反而施展不开。',
    source: '《天机道》[P09]、《听课笔记》08',
  },
  {
    id: 'gb-shen-fuqi',
    name: '身宫落夫妻·后天重心深系婚姻伴侣',
    category: 'gender_brightness',
    polarity: 'mixed',
    priority: 77,
    condition: {
      scope: 'shen_palace',
      palaces: ['夫妻宫'],
      starsAll: [],
    },
    verdict: '身宫寄于夫妻宫，后天人生大半喜怒哀乐与转折皆随伴侣与家庭牵动，遇良配则共兴、遇凶配则深陷拖累。',
    actionHint: '择偶把关权重须排在第一线，同时守住自身独立财务与社交圈以免彻底依附失衡。',
    source: '《天机道》[P09]、《听课笔记》05',
  },
  {
    id: 'gb-fumu-riyue-ji',
    name: '父母宫日月失辉或化忌·早年少靠与离家象',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 81,
    condition: {
      palaces: ['父母宫'],
      starsAll: [],
      starsAny: ['太阳', '太阴'],
      siHuaAny: ['忌'],
    },
    verdict: '父母宫主双亲与早年文书庇荫，日月逢忌或失辉聚杀，主早年与父母聚少离多、长辈健康承压或少现成家庭荫庇。',
    actionHint: '早年尽早独立立户、不啃老，同时重点留意父母对应长辈（阳父阴母）体检防护。',
    source: '《天机道》[P11]、《天机道》[P23]',
  },
  {
    id: 'gb-ming-empty-borrow',
    name: '命宫空宫借对宫·随境遇强则强',
    category: 'solo',
    polarity: 'mixed',
    priority: 79,
    condition: {
      palaces: ['命宫'],
      starsAll: [],
      starsAbsent: ['紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军'],
    },
    verdict: '命宫无十四主星守垣，全借对宫迁移主星定格，可塑性极强却极受身边环境、圈层与伴侣风气牵引，近朱则赤、近墨则黑。',
    actionHint: '人生第一要务是「挑环境、换圈子、选明师」，迁入优质平台即能直接借势起飞。',
    source: '《天机道》[P11]、《骨髓赋》',
  },
  {
    id: 'gb-jiyue-tongliang-sanfang',
    name: '机月同梁会命三方·文教公职专业稳局',
    category: 'dual',
    polarity: 'auspicious',
    priority: 85,
    condition: {
      scope: 'sanfang',
      starsAll: ['天机', '太阴', '天同', '天梁'],
    },
    verdict: '「机月同梁作吏人」正格：命三方四正会齐机月同梁，心思缜密、条理分明，最利体制公职、学术、医疗、大企幕僚长期累积。',
    actionHint: '深耕正规军专业壁垒与职称阶梯，绝对排除短线豪赌与盲目冲动单干。',
    source: '《骨髓赋》、《听课笔记》15',
  },
  {
    id: 'gb-shapolang-sanfang',
    name: '杀破狼会命三方·开创变动不甘平庸',
    category: 'dual',
    polarity: 'mixed',
    priority: 86,
    condition: {
      scope: 'sanfang',
      starsAll: ['七杀', '破军', '贪狼'],
    },
    verdict: '七杀破军贪狼必然同会命三方四正，天生主变动开创、坐不住安稳冷板凳，早年冲动试错多，中年后方能沉淀大成。',
    actionHint: '选允许持续迭代与开拓战场的赛道，早年控制风险敞口，留足翻本筹码到中年发力。',
    source: '《天机道》[P07]、《骨髓赋》',
  },
  {
    id: 'gb-wenchang-wenqu-ke',
    name: '昌曲会化科·科甲文名专业溢价',
    category: 'solo',
    polarity: 'auspicious',
    priority: 81,
    condition: {
      palaces: ['命宫', '官禄宫', '财帛宫'],
      starsAll: [],
      starsAny: ['文昌', '文曲'],
      siHuaAny: ['科'],
    },
    verdict: '昌曲文星遇化科加持，主考运佳、专业技术声名远播，宜靠职称、执照、执业品牌（医法教研工）建立长期溢价。',
    actionHint: '用权威证书、公开著作或专业教学建立知名度，切忌有虚名无实学或盲目兼跨行。',
    source: '《天机道》[P05]、《天机道》[P15]',
  },
  {
    id: 'gb-hongluan-tianxi-fuqi',
    name: '红鸾/天喜入命夫·良缘招美贵配',
    category: 'gender_brightness',
    polarity: 'auspicious',
    priority: 76,
    condition: {
      palaces: ['命宫', '夫妻宫'],
      starsAll: [],
      starsAny: ['红鸾', '天喜'],
    },
    verdict: '红鸾天喜交会命夫，男招端庄美妻、女得贵夫良配（若逢化忌则主有婚而多争，过忌即安），早年动情缘分显明。',
    actionHint: '趁无化忌冲破之红鸾旺年顺势成婚，婚后勿把外缘魅力滥用到婚姻之外。',
    source: '《天机道》[P07]、《天机道》[P19]',
  },
  {
    id: 'gb-fude-luanxi-duo',
    name: '红鸾天喜入福德·情缘反复或再婚象',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 78,
    condition: {
      palaces: ['福德宫'],
      starsAll: [],
      starsAny: ['红鸾', '天喜'],
    },
    verdict: '《天机道》特论红鸾天喜落福德宫（女命福德看婚姻），婚后仍易在精神或现实中起二次情缘波澜，主多婚或感情改组。',
    actionHint: '择偶须避草率早婚，婚后用共同成长与清晰边界锁住感情新鲜度，勿留暧昧口子。',
    source: '《听课笔记》12',
  },
  {
    id: 'gb-sanfang-quankelu',
    name: '命三方会齐科权禄·一方之主格局',
    category: 'dual',
    polarity: 'auspicious',
    priority: 93,
    condition: {
      scope: 'sanfang',
      starsAll: [],
      siHuaAny: ['禄', '权', '科'],
    },
    verdict: '科权禄三奇聚于命宫三方四正（无论分居命财官迁），主名望、实权、财禄三大支柱齐备，属一方之主大格（须防煞忌破局）。',
    actionHint: '瞄准行业头部或独立领军席位稳扎稳打，切忌因小成自傲招小人先下手。',
    source: '《天机道》[P25]、《骨髓赋》',
  },
  {
    id: 'gb-caibo-tianxiang-dim-lucun',
    name: '财帛天相落陷配禄存·守财悭吝防空耗',
    category: 'gender_brightness',
    polarity: 'mixed',
    priority: 75,
    condition: {
      palaces: ['财帛宫'],
      starsAll: ['天相', '禄存'],
      brightness: 'dim',
    },
    verdict: '财帛天相落陷会禄存，极其会算计账目、守财严谨乃至略显小气，适合替人理财把关但不宜盲目放贷投资。',
    actionHint: '守好财务审慎优势即可，重要日常人情开支切勿过度算计反伤贵人缘。',
    source: '《听课笔记》10',
  },
  {
    id: 'gb-tianliang-yinshen-yixing',
    name: '天梁落陷居巳亥/申酉·奔波漂泊防风波',
    category: 'gender_brightness',
    polarity: 'warning',
    priority: 79,
    condition: {
      palaces: ['命宫', '迁移宫'],
      starsAll: ['天梁'],
      brightness: 'dim',
    },
    verdict: '天梁失辉落巳亥申酉（如「梁同巳亥」或孤梁落陷），荫星失力主早年漂泊劳心、爱替人操心背锅却讨不到好。',
    actionHint: '立定一门硬手艺安身，收起滥好人心态，不再替他人烂摊子无底线兜底。',
    source: '《天机道终稿》案例、《骨髓赋》',
  },
  {
    id: 'gb-ming-sihua-ji',
    name: '生年化忌坐命宫·早年辛苦心眼密防内伤',
    category: 'malefic',
    polarity: 'warning',
    priority: 87,
    condition: {
      palaces: ['命宫'],
      starsAll: [],
      siHuaAny: ['忌'],
    },
    verdict: '生年化忌直落命宫，早年磨砺偏多、性情刚拗而心思细密多防，极易因想不开或凡事死扛而自己害自己。',
    actionHint: '建立硬核专长熬过早年大限，遇事强迫自己找信得过的人商量、忌一个人闷头钻死胡同。',
    source: '《天机道》[P27]、《听课笔记》15',
  },
  {
    id: 'gb-qianyi-hualu',
    name: '迁移宫生年化禄·外地经商大利',
    category: 'solo',
    polarity: 'auspicious',
    priority: 85,
    condition: {
      palaces: ['迁移宫'],
      starsAll: [],
      siHuaAny: ['禄'],
    },
    verdict: '生年化禄正落迁移宫，属标准「外地大利」格：财禄与贵人机会都在家乡以外的广阔市场，适合外地经商或跨区拓展。',
    actionHint: '早日走出原籍去大都市或外地市场扎根，留在老家守株待兔最浪费天命财源。',
    source: '《天机道》[P23]、《听课笔记》13',
  },
  {
    id: 'gb-qianyi-huaji-chongming',
    name: '迁移宫化忌直冲命宫·半生外阻防折翼',
    category: 'malefic',
    polarity: 'warning',
    priority: 92,
    condition: {
      palaces: ['迁移宫'],
      starsAll: [],
      siHuaAny: ['忌'],
    },
    verdict: '生年化忌居迁移直冲命垣，外出奔波易遇暗箭小人、事倍功半乃至突发横逆；若命宫无吉星护持，三十至四十岁大限须严加防灾。',
    actionHint: '远行与重大签约必做多重风控，绝不抢快冒进，运势低压期宜进修读书沉淀避风头。',
    source: '《天机道》[P17]、《天机道》[P23]、《听课笔记》09',
  },
  {
    id: 'gb-xiongdi-huaji',
    name: '兄弟宫化忌·手足不和或早损切忌合伙',
    category: 'malefic',
    polarity: 'warning',
    priority: 83,
    condition: {
      palaces: ['兄弟宫'],
      starsAll: [],
      siHuaAny: ['忌'],
    },
    verdict: '兄弟宫带生年化忌，主手足缘分浅薄、多口角疏离或曾有兄弟折损，日后与同辈、亲友合资做生意必闹掰反目。',
    actionHint: '亲兄弟明算账，绝对排除兄弟亲戚共同出资合伙或相互担保借贷。',
    source: '《天机道》[P23]、《天机道》[P29]',
  },
];

function checkSanfangAllSiHua(palaces: Palace[], required: SiHua[]): boolean {
  const present = new Set<SiHua>();
  for (const p of palaces) {
    for (const s of p.stars) {
      if (s.siHua) present.add(s.siHua);
    }
  }
  return required.every(r => present.has(r));
}

function getEffectivePalaceStars(
  palace: Palace,
  palaceByBranch: Map<number, Palace>,
  allowBorrowed: boolean
): { stars: Star[]; borrowed: boolean } {
  const ownMajors = palace.stars.filter(s => s.type === 'major');
  if (ownMajors.length > 0 || !allowBorrowed) {
    return { stars: palace.stars, borrowed: false };
  }
  const opp = palaceByBranch.get((palace.branch + 6) % 12);
  if (!opp) return { stars: palace.stars, borrowed: false };
  const oppMajorsAndSiHua = opp.stars.filter(s => s.type === 'major' || Boolean(s.siHua));
  return {
    stars: [...palace.stars, ...oppMajorsAndSiHua],
    borrowed: oppMajorsAndSiHua.length > 0,
  };
}

function evaluateConditionOnPalace(
  cond: StarSystemCondition,
  palace: Palace,
  chart: ZiweiChart,
  palaceByBranch: Map<number, Palace>
): { matched: boolean; borrowed: boolean; matchedStars: string[] } {
  if (cond.branches && !cond.branches.includes(palace.branch)) {
    return { matched: false, borrowed: false, matchedStars: [] };
  }
  if (cond.gender && chart.birthInfo.gender !== cond.gender) {
    return { matched: false, borrowed: false, matchedStars: [] };
  }

  const { stars, borrowed } = getEffectivePalaceStars(
    palace,
    palaceByBranch,
    cond.allowBorrowed === true
  );
  const starMap = new Map<string, Star>();
  for (const s of stars) {
    if (!starMap.has(s.name)) starMap.set(s.name, s);
  }

  if (cond.soloMajorOnly) {
    const majors = stars.filter(s => s.type === 'major');
    if (majors.length !== cond.starsAll.length) {
      return { matched: false, borrowed, matchedStars: [] };
    }
  }

  for (const reqStar of cond.starsAll) {
    if (!starMap.has(reqStar)) {
      return { matched: false, borrowed, matchedStars: [] };
    }
  }

  if (cond.starsAny && cond.starsAny.length > 0) {
    const matchedAny = cond.starsAny.filter(name => starMap.has(name));
    if (matchedAny.length === 0) {
      return { matched: false, borrowed, matchedStars: [] };
    }
    if (cond.exclusiveAny && matchedAny.length > 1) {
      return { matched: false, borrowed, matchedStars: [] };
    }
  }

  if (cond.starsAbsent && cond.starsAbsent.length > 0) {
    if (cond.starsAbsent.some(name => starMap.has(name))) {
      return { matched: false, borrowed, matchedStars: [] };
    }
  }

  if (cond.checkFlankFuBiAbsent) {
    const prev = palaceByBranch.get((palace.branch + 11) % 12);
    const next = palaceByBranch.get((palace.branch + 1) % 12);
    const flanked =
      (prev?.stars.some(s => s.name === '左辅') && next?.stars.some(s => s.name === '右弼')) ||
      (prev?.stars.some(s => s.name === '右弼') && next?.stars.some(s => s.name === '左辅'));
    if (flanked) {
      return { matched: false, borrowed, matchedStars: [] };
    }
  }

  // Brightness checks
  if (cond.brightness) {
    if (cond.starsAll.length > 0) {
      const s1 = starMap.get(cond.starsAll[0]);
      if (!matchesBrightness(s1, cond.brightness)) {
        return { matched: false, borrowed, matchedStars: [] };
      }
    } else if (cond.starsAny && cond.starsAny.length > 0) {
      const anyBrightMatch = cond.starsAny.some(name =>
        matchesBrightness(starMap.get(name), cond.brightness)
      );
      if (!anyBrightMatch) {
        return { matched: false, borrowed, matchedStars: [] };
      }
    }
  }

  if (cond.secondBrightness && cond.starsAll.length >= 2) {
    const s2 = starMap.get(cond.starsAll[1]);
    if (!matchesBrightness(s2, cond.secondBrightness)) {
      return { matched: false, borrowed, matchedStars: [] };
    }
  }

  // SiHua checks
  if (cond.siHuaAny && cond.siHuaAny.length > 0) {
    // When both '科' and '忌' are listed together with starsAll=[], check if both exist (for 科忌同宫) vs any
    if (cond.siHuaAny.length === 2 && cond.siHuaAny.includes('科') && cond.siHuaAny.includes('忌') && cond.starsAll.length === 0) {
      const hasKe = stars.some(s => s.siHua === '科');
      const hasJi = stars.some(s => s.siHua === '忌');
      if (!hasKe || !hasJi) {
        return { matched: false, borrowed, matchedStars: [] };
      }
    } else {
      const hasAnySiHua = cond.siHuaAny.some(sh => stars.some(s => s.siHua === sh));
      if (!hasAnySiHua) {
        return { matched: false, borrowed, matchedStars: [] };
      }
    }
  }

  if (cond.starSiHua) {
    const target = starMap.get(cond.starSiHua.star);
    if (!target || target.siHua !== cond.starSiHua.siHua) {
      return { matched: false, borrowed, matchedStars: [] };
    }
  }

  const matchedStars = [
    ...cond.starsAll,
    ...(cond.starsAny ? cond.starsAny.filter(name => starMap.has(name)) : []),
  ];

  // For brightness-only malefic rules without starsAll, still confirm matched sha star itself matched brightness
  if (cond.starsAll.length === 0 && cond.starsAny && cond.brightness) {
    const filtered = cond.starsAny.filter(name =>
      matchesBrightness(starMap.get(name), cond.brightness)
    );
    return { matched: filtered.length > 0, borrowed, matchedStars: filtered };
  }

  // Avoid trivial empty match on 命宫空宫 rule if own majors exist
  if (
    cond.starsAll.length === 0 &&
    !cond.starsAny?.length &&
    !cond.siHuaAny?.length &&
    !cond.starSiHua &&
    cond.starsAbsent?.length
  ) {
    return { matched: true, borrowed: false, matchedStars: ['空宫'] };
  }

  // Note: for 煞星规则 where starsAny includes both 破军/巨门 + 煞星, ensure matchedStars deduplicated
  return {
    matched: true,
    borrowed,
    matchedStars: Array.from(new Set(matchedStars)),
  };
}

/**
 * Evaluates all encoded 《天机道》 star-system rules against a ZiweiChart deterministically.
 */
export function evaluateStarSystems(chart: ZiweiChart): StarSystemMatch[] {
  const palaceByBranch = new Map<number, Palace>(chart.palaces.map(p => [p.branch, p]));
  const mingPalace = palaceByBranch.get(chart.mingGongBranch);
  const shenPalace = palaceByBranch.get(chart.shenGongBranch);

  const sanFangPalaces = [
    chart.mingGongBranch,
    (chart.mingGongBranch + 4) % 12,
    (chart.mingGongBranch + 8) % 12,
    (chart.mingGongBranch + 6) % 12,
  ]
    .map(b => palaceByBranch.get(b))
    .filter((p): p is Palace => Boolean(p));

  const matches: StarSystemMatch[] = [];

  for (const rule of STAR_SYSTEM_RULES) {
    const cond = rule.condition;
    const scope: StarSystemScope = cond.scope ?? 'palace';

    if (scope === 'sanfang') {
      if (cond.gender && chart.birthInfo.gender !== cond.gender) continue;
      const sfStars = sanFangPalaces.flatMap(p => p.stars);
      const sfStarMap = new Map<string, Star>();
      for (const s of sfStars) {
        if (!sfStarMap.has(s.name)) sfStarMap.set(s.name, s);
      }
      const hasAll = cond.starsAll.every(name => sfStarMap.has(name));
      if (!hasAll) continue;
      if (cond.starsAny && !cond.starsAny.some(name => sfStarMap.has(name))) continue;
      if (cond.starsAbsent && cond.starsAbsent.some(name => sfStarMap.has(name))) continue;
      if (cond.brightness && cond.starsAll.length > 0 && !matchesBrightness(sfStarMap.get(cond.starsAll[0]), cond.brightness)) {
        continue;
      }
      if (cond.secondBrightness && cond.starsAll.length >= 2 && !matchesBrightness(sfStarMap.get(cond.starsAll[1]), cond.secondBrightness)) {
        continue;
      }
      if (cond.siHuaAny && !checkSanfangAllSiHua(sanFangPalaces, cond.siHuaAny)) continue;

      if (mingPalace) {
        matches.push({
          ruleId: rule.id,
          name: rule.name,
          category: rule.category,
          polarity: rule.polarity,
          priority: rule.priority,
          palaceName: '命宫三方四正',
          palaceBranch: mingPalace.branch,
          ganzhi: formatGanzhi(mingPalace),
          matchedStars: cond.starsAll.length > 0 ? cond.starsAll : cond.siHuaAny ?? [],
          borrowed: false,
          verdict: rule.verdict,
          actionHint: rule.actionHint,
          source: rule.source,
        });
      }
      continue;
    }

    if (scope === 'shen_palace') {
      if (!shenPalace) continue;
      if (cond.palaces && cond.palaces.length > 0 && !cond.palaces.includes(shenPalace.name)) {
        continue;
      }
      const res = evaluateConditionOnPalace(cond, shenPalace, chart, palaceByBranch);
      if (res.matched) {
        matches.push({
          ruleId: rule.id,
          name: rule.name,
          category: rule.category,
          polarity: rule.polarity,
          priority: rule.priority,
          palaceName: `身宫(${shenPalace.name})`,
          palaceBranch: shenPalace.branch,
          ganzhi: formatGanzhi(shenPalace),
          matchedStars: res.matchedStars.length > 0 ? res.matchedStars : ['身宫'],
          borrowed: res.borrowed,
          verdict: rule.verdict,
          actionHint: rule.actionHint,
          source: rule.source,
        });
      }
      continue;
    }

    // Standard palace scope
    const candidatePalaces =
      cond.palaces && cond.palaces.length > 0
        ? chart.palaces.filter(p => cond.palaces!.includes(p.name) || (cond.palaces!.includes('身宫') && p.isShenGong))
        : chart.palaces;

    for (const palace of candidatePalaces) {
      const res = evaluateConditionOnPalace(cond, palace, chart, palaceByBranch);
      if (res.matched) {
        // Avoid firing generic solo rule if palace also contains another major star in same dual rule? No, keep all factual matches sorted by priority!
        const extraNote =
          rule.id === 'malefic-sha-bright-good-in-bad' || rule.id === 'malefic-sha-dim-bad-in-good'
            ? res.matchedStars.filter(n => SHA_SET.has(n))
            : res.matchedStars;
        matches.push({
          ruleId: rule.id,
          name: rule.name,
          category: rule.category,
          polarity: rule.polarity,
          priority: rule.priority,
          palaceName: palace.name,
          palaceBranch: palace.branch,
          ganzhi: formatGanzhi(palace),
          matchedStars: extraNote,
          borrowed: res.borrowed,
          verdict: rule.verdict,
          actionHint: rule.actionHint,
          source: rule.source,
        });
      }
    }
  }

  // Deduplicate exact same ruleId + palaceBranch and sort by priority descending
  const seen = new Set<string>();
  return matches
    .filter(m => {
      const key = `${m.ruleId}::${m.palaceBranch}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.priority - a.priority || a.palaceBranch - b.palaceBranch);
}
