import crypto from 'node:crypto';
import { Solar } from 'lunar-javascript';
import { BRANCHES } from './constants';
import renjianJson from './renjian-index.json';

export type XiaoLiuRenElement = '木' | '土' | '火' | '金' | '水';

export interface XiaoLiuRenPalaceInfo {
  index: number;
  name: '大安' | '留连' | '速喜' | '赤口' | '小吉' | '空亡';
  element: XiaoLiuRenElement;
  polarity: '大吉' | '吉' | '偏滞' | '凶';
  direction: string;
  numbers: string;
  verse: string;
  summary: string;
  domains: {
    wealth: string;
    love: string;
    lost: string;
    travel: string;
    career: string;
  };
}

export interface XiaoLiuRenInput {
  mode?: 'time' | 'numbers';
  numbers?: [number, number, number];
  solarDate?: string;
  hourBranch?: number;
  question?: string;
}

export interface XiaoLiuRenResult {
  method: 'xiaoliuren';
  mode: 'time' | 'numbers';
  question?: string;
  inputs: [number, number, number];
  inputLabels: [string, string, string];
  lunarDateLabel?: string;
  hourLabel?: string;
  steps: [XiaoLiuRenPalaceInfo, XiaoLiuRenPalaceInfo, XiaoLiuRenPalaceInfo];
  finalPalace: XiaoLiuRenPalaceInfo;
  wuxingRelation: string;
  summary: string;
}

export interface TrigramInfo {
  code: number; // 0..7 bottom-to-top bitmask (b0=line1, b1=line2, b2=line3)
  xiantianNumber: number; // 1乾 2兑 3离 4震 5巽 6坎 7艮 8坤
  name: '乾' | '兑' | '离' | '震' | '巽' | '坎' | '艮' | '坤';
  nature: '天' | '泽' | '火' | '雷' | '风' | '水' | '山' | '地';
  symbol: string;
  element: '金' | '火' | '木' | '水' | '土';
}

export interface HexagramSummary {
  number: number;
  name: string;
  symbol: string;
  upperTrigram: TrigramInfo;
  lowerTrigram: TrigramInfo;
  renjianExcerpt: string;
}

export interface JinQianGuaLine {
  position: number; // 1=初爻 .. 6=上爻
  positionLabel: string; // 初爻..上爻
  yaoName: string; // 如 初九 / 六二 / 上九
  coinSum: 6 | 7 | 8 | 9;
  yinYang: 0 | 1; // 本卦阴阳
  changedYinYang: 0 | 1; // 变卦阴阳
  isMoving: boolean;
  label: string; // 老阴(×) / 少阳(—) / 少阴(--) / 老阳(○)
  ascii: string;
}

export interface JinQianGuaInput {
  mode?: 'auto' | 'coins' | 'six_coins' | 'numbers';
  coins?: number[]; // 6 个 6/7/8/9（初爻到上爻）
  sixCoins?: number[]; // 倪师六枚铜板一次定卦：6 个 0(阴背)/1(阳面)（初爻到上爻）
  numbers?: number[]; // 报数起卦：2 个或 3 个正整数 [上卦数, 下卦数, 可选动爻数]
  movingLine?: number; // 1..6（供 six_coins 模式可选标注动爻）
  question?: string;
}

export interface JinQianGuaResult {
  method: 'iching';
  mode: 'auto' | 'coins' | 'six_coins' | 'numbers';
  modeLabel: string;
  question?: string;
  lines: JinQianGuaLine[]; // index 0..5 = 初爻..上爻
  movingLines: number[]; // 1-based positions
  benGua: HexagramSummary;
  huGua: HexagramSummary;
  bianGua: HexagramSummary | null;
  asciiDiagram: string[]; // 上爻 -> 初爻
  summary: string;
}

const XIAOLIUREN_PALACES: readonly XiaoLiuRenPalaceInfo[] = [
  {
    index: 0,
    name: '大安',
    element: '木',
    polarity: '大吉',
    direction: '正东',
    numbers: '1、5、7',
    verse: '大安事事昌，求财在坤方；失物去不远，宅舍保安康；行人身未动，病者主无妨。',
    summary: '根基稳固、静守自安，利常规推进、求稳不折腾；不宜冒进强求快变。',
    domains: {
      wealth: '正财稳进，求财往西南坤方或守既有渠道较顺，忌高风险短炒。',
      love: '安稳平顺、少波折，适合踏实沟通与维持现状。',
      lost: '未走远，多在家里、办公室近处或西南/原处，耐心翻找可回。',
      travel: '行人尚未动身或已在安稳处，出行平安。',
      career: '按既定规则推进即可成事，最怕自己瞎折腾改主意。',
    },
  },
  {
    index: 1,
    name: '留连',
    element: '土',
    polarity: '偏滞',
    direction: '西南 / 中央',
    numbers: '2、8、10',
    verse: '留连事难成，求谋日未明；官事凡宜缓，去者未回程；失物南方见，急讨方称心。',
    summary: '事情卡住、拖延纠缠、一时难明朗；宜慢不宜急，切忌越急越乱下决定。',
    domains: {
      wealth: '回款、审批或交易容易卡壳延迟，暂勿加码投入。',
      love: '容易陷入冷战拉锯或暧昧不明，先停火别逼着立刻表态。',
      lost: '难立刻找到但未必全损，留意正南方向或被他人/杂物遮压处。',
      travel: '行程易延误改期，行人一时未归。',
      career: '合作谈判、签单易反复拉扯，守住底线等时机成熟再拍板。',
    },
  },
  {
    index: 2,
    name: '速喜',
    element: '火',
    polarity: '大吉',
    direction: '正南',
    numbers: '3、6、9',
    verse: '速喜喜来临，求财向南行；失物申未午，逢人路上寻；官事有福德，病者无祸侵。',
    summary: '喜讯快到、事态明朗、趁热打铁可成；宜果断抓住当下窗口快速落地。',
    domains: {
      wealth: '见效快、有好消息或短期收益机会，求财往正南方向尤利。',
      love: '沟通升温、误会易解，主动推进有惊喜回音。',
      lost: '有线索、很快有音讯，重点往正南或向熟人问询寻回。',
      travel: '消息将至或顺利抵达，行程轻快。',
      career: '面试、立项、谈成合作推进迅速，别拖延错失窗口。',
    },
  },
  {
    index: 3,
    name: '赤口',
    element: '金',
    polarity: '凶',
    direction: '正西',
    numbers: '4、7、10',
    verse: '赤口主口舌，官非切宜防；失物急去寻，行人有惊慌；鸡犬多作怪，病者出西方。',
    summary: '口舌是非、正面冲突、合约漏洞或突发破耗；务必管住嘴、防急躁硬顶。',
    domains: {
      wealth: '防合同文字陷阱、违约罚款或因争执破财，大事暂缓签约。',
      love: '极易一言不合翻旧账吵架，宁可沉默冷静也别争输赢。',
      lost: '再不立刻找就容易散失或已被人取走，需马上去寻。',
      travel: '路上防口角、违章或意外惊扰，注意交通安全与言行克制。',
      career: '防同事/上司/甲方正面摩擦、背锅或文书纰漏，留存书面凭证。',
    },
  },
  {
    index: 4,
    name: '小吉',
    element: '水',
    polarity: '吉',
    direction: '正北',
    numbers: '1、5、7',
    verse: '小吉最吉昌，路上好商量；阴人来报喜，失物在坤方；行人即便至，交关甚是强。',
    summary: '贵人相助、小步稳成、合作好商量；不主暴利大横财，但顺水推舟很踏实。',
    domains: {
      wealth: '正财兼小偏财顺遂，靠人脉介绍、协商分润能成事。',
      love: '和合顺畅、有人撮合或温和破冰，利于约会商议正事。',
      lost: '未损毁，多在西南方或由女性/亲友处得线索找回。',
      travel: '出行顺利且常遇顺路方便或熟人帮衬，行人快到。',
      career: '团队配合、客户沟通顺畅，借助人脉中间人协调最易落地。',
    },
  },
  {
    index: 5,
    name: '空亡',
    element: '土',
    polarity: '凶',
    direction: '中央',
    numbers: '3、6、9',
    verse: '空亡事不祥，阴人多乖张；求财无利益，行人有灾殃；失物寻不见，官事有刑伤。',
    summary: '落空、画饼、信息不实或白费力气；切忌轻信口头承诺、忌重资下注。',
    domains: {
      wealth: '看着热闹实则无利或被放鸽子，严禁此时投钱、借钱或担保。',
      love: '易因猜忌、失联或期望落空冷掉，先止损观察现实行动。',
      lost: '多半已找不到或流落远处难回，做好替代止损准备。',
      travel: '行程易临时取消或白跑一趟，提前核实确认再动身。',
      career: '小心领导/客户画大饼或方案流产，关键节点一定要落纸面合同。',
    },
  },
] as const;

const WUXING_GENERATES: Record<XiaoLiuRenElement, XiaoLiuRenElement> = {
  木: '火',
  火: '土',
  土: '金',
  金: '水',
  水: '木',
};

const WUXING_CONTROLS: Record<XiaoLiuRenElement, XiaoLiuRenElement> = {
  木: '土',
  土: '水',
  水: '火',
  火: '金',
  金: '木',
};

function describeWuxingRelation(prev: XiaoLiuRenPalaceInfo, next: XiaoLiuRenPalaceInfo): string {
  const a = prev.element;
  const b = next.element;
  if (a === b) {
    return `${prev.name}(${a}) 与 ${next.name}(${b}) 五行比和：过程与结果基调一致，成败随末宫定局。`;
  }
  if (WUXING_GENERATES[a] === b) {
    return `${prev.name}(${a}) 生 ${next.name}(${b})：过程推着结果走，费点力气能推动落地。`;
  }
  if (WUXING_GENERATES[b] === a) {
    return `${next.name}(${b}) 回生 ${prev.name}(${a})：外在有托底或回头助益，但需防消耗精力。`;
  }
  if (WUXING_CONTROLS[a] === b) {
    return `${prev.name}(${a}) 克 ${next.name}(${b})：我方或过程压制结果，能成但费周折、容易闹心。`;
  }
  if (WUXING_CONTROLS[b] === a) {
    return `${next.name}(${b}) 反克 ${prev.name}(${a})：结局压力大、容易受掣肘，宜守规矩减冲突。`;
  }
  return `${prev.name}(${a}) → ${next.name}(${b})`;
}

function resolveClockHourBranch(hour24: number): number {
  if (hour24 >= 23 || hour24 < 1) return 0;
  return Math.floor((hour24 + 1) / 2) % 12;
}

function parseSolarDateParts(raw: string): [number, number, number] {
  const m = raw.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) {
    throw new Error(`无效日期 "${raw}"，请使用 YYYY-MM-DD 格式`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    throw new Error(`不存在的公历日期 "${raw}"`);
  }
  return [year, month, day];
}

/** 小六壬确定性起课（按农历月日时或三个正整数） */
export function castXiaoLiuRen(input: XiaoLiuRenInput = {}): XiaoLiuRenResult {
  const question = input.question?.trim() || undefined;
  const mode: 'time' | 'numbers' =
    input.mode === 'numbers' || Array.isArray(input.numbers) ? 'numbers' : 'time';

  let n1: number;
  let n2: number;
  let n3: number;
  let inputLabels: [string, string, string];
  let lunarDateLabel: string | undefined;
  let hourLabel: string | undefined;

  if (mode === 'numbers') {
    const nums = input.numbers;
    if (!Array.isArray(nums) || nums.length !== 3) {
      throw new Error('小六壬数字起课需要恰好 3 个正整数，例如 [3, 8, 12]');
    }
    const clean = nums.map(n => Math.trunc(Number(n)));
    if (clean.some(n => !Number.isFinite(n) || n < 1)) {
      throw new Error('小六壬起课数字必须全部为 >= 1 的整数');
    }
    [n1, n2, n3] = clean;
    inputLabels = [`第一数 ${n1}`, `第二数 ${n2}`, `第三数 ${n3}`];
  } else {
    const now = new Date();
    const [year, month, day] = input.solarDate
      ? parseSolarDateParts(input.solarDate)
      : [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    const hourBranch =
      typeof input.hourBranch === 'number'
        ? Math.trunc(input.hourBranch)
        : resolveClockHourBranch(now.getHours());
    if (!Number.isInteger(hourBranch) || hourBranch < 0 || hourBranch > 11) {
      throw new Error(`无效时辰地支索引 "${input.hourBranch}"，须为 0(子)..11(亥)`);
    }

    const lunar = Solar.fromYmd(year, month, day).getLunar();
    n1 = Math.abs(lunar.getMonth());
    n2 = lunar.getDay();
    n3 = hourBranch + 1;

    lunarDateLabel = `农历${lunar.getYear()}年${lunar.getMonth() < 0 ? '闰' : ''}${n1}月${n2}日`;
    hourLabel = `${BRANCHES[hourBranch]}时(${n3})`;
    inputLabels = [`月数 ${n1}`, `日数 ${n2}`, `${BRANCHES[hourBranch]}时 ${n3}`];
  }

  const p1Idx = (n1 - 1) % 6;
  const p2Idx = (p1Idx + n2 - 1) % 6;
  const p3Idx = (p2Idx + n3 - 1) % 6;

  const p1 = XIAOLIUREN_PALACES[p1Idx];
  const p2 = XIAOLIUREN_PALACES[p2Idx];
  const p3 = XIAOLIUREN_PALACES[p3Idx];
  const wuxingRelation = describeWuxingRelation(p2, p3);

  const summary = `小六壬：${p1.name}(初) → ${p2.name}(中) → 【${p3.name}·${p3.polarity}(终)】｜${p3.summary}`;

  return {
    method: 'xiaoliuren',
    mode,
    ...(question ? { question } : {}),
    inputs: [n1, n2, n3],
    inputLabels,
    ...(lunarDateLabel ? { lunarDateLabel } : {}),
    ...(hourLabel ? { hourLabel } : {}),
    steps: [p1, p2, p3],
    finalPalace: p3,
    wuxingRelation,
    summary,
  };
}

export function formatXiaoLiuRenText(res: XiaoLiuRenResult): string {
  const [p1, p2, p3] = res.steps;
  const lines = [
    `【小六壬快占】${res.question ? `所问：${res.question}` : '即时起课'}`,
    res.mode === 'time'
      ? `起课依据：${res.lunarDateLabel} ${res.hourLabel}（${res.inputLabels.join(' / ')}）`
      : `起课依据：数字起课（${res.inputs.join(' · ')}）`,
    `三传落宫：${p1.name}(${p1.element}) → ${p2.name}(${p2.element}) → 【${p3.name} · ${p3.element} · ${p3.polarity}】`,
    `五行生克：${res.wuxingRelation}`,
    `方位与数字：${p3.direction} ｜ 应数参考：${p3.numbers}`,
    `口诀断辞：「${p3.verse}」`,
    `主断要点：${p3.summary}`,
    `分项速断：`,
    `- 事业决策：${p3.domains.career}`,
    `- 求财交易：${p3.domains.wealth}`,
    `- 感情沟通：${p3.domains.love}`,
    `- 出行行人：${p3.domains.travel}`,
    `- 寻物失物：${p3.domains.lost}`,
  ];
  return lines.join('\n');
}

// ─── 《天纪·易经》金钱卦与六十四卦确定性引擎 ──────────────────────

// 位权约定：[初爻, 中爻, 上爻] 按 bit0 + bit1*2 + bit2*4 编码（0..7）
const TRIGRAMS_BY_CODE: readonly TrigramInfo[] = [
  { code: 0, xiantianNumber: 8, name: '坤', nature: '地', symbol: '☷', element: '土' },
  { code: 1, xiantianNumber: 4, name: '震', nature: '雷', symbol: '☳', element: '木' },
  { code: 2, xiantianNumber: 6, name: '坎', nature: '水', symbol: '☵', element: '水' },
  { code: 3, xiantianNumber: 2, name: '兑', nature: '泽', symbol: '☱', element: '金' },
  { code: 4, xiantianNumber: 7, name: '艮', nature: '山', symbol: '☶', element: '土' },
  { code: 5, xiantianNumber: 3, name: '离', nature: '火', symbol: '☲', element: '火' },
  { code: 6, xiantianNumber: 5, name: '巽', nature: '风', symbol: '☴', element: '木' },
  { code: 7, xiantianNumber: 1, name: '乾', nature: '天', symbol: '☰', element: '金' },
] as const;

const XIANTIAN_TO_CODE: Record<number, number> = {
  1: 7, // 乾
  2: 3, // 兑
  3: 5, // 离
  4: 1, // 震
  5: 6, // 巽
  6: 2, // 坎
  7: 4, // 艮
  8: 0, // 坤
};

interface RenjianEntryRaw {
  id: string;
  number: number;
  hexagram: string;
  symbol: string;
  section: string;
  content: string;
  topics: string[];
}

const RENJIAN_ENTRIES = (renjianJson as { renjianEntries: RenjianEntryRaw[] }).renjianEntries;

function trimRenjianExcerpt(content: string, maxChars = 300): string {
  const clean = content.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

const HEXAGRAM_LOOKUP: Map<string, HexagramSummary> = (() => {
  const map = new Map<string, HexagramSummary>();
  for (let upperCode = 0; upperCode < 8; upperCode += 1) {
    const upper = TRIGRAMS_BY_CODE[upperCode];
    for (let lowerCode = 0; lowerCode < 8; lowerCode += 1) {
      const lower = TRIGRAMS_BY_CODE[lowerCode];
      const match =
        upperCode === lowerCode
          ? RENJIAN_ENTRIES.find(e => e.hexagram === `${upper.name}为${upper.nature}`)
          : RENJIAN_ENTRIES.find(
              e => e.hexagram.startsWith(`${upper.nature}${lower.nature}`) && !e.hexagram.includes('为'),
            );
      if (!match) {
        throw new Error(`无法在 renjian-index.json 定位卦象：上${upper.nature}下${lower.nature}`);
      }
      map.set(`${upperCode}:${lowerCode}`, {
        number: match.number,
        name: match.hexagram,
        symbol: match.symbol,
        upperTrigram: upper,
        lowerTrigram: lower,
        renjianExcerpt: trimRenjianExcerpt(match.content),
      });
    }
  }
  return map;
})();

export function resolveHexagramByCodes(upperCode: number, lowerCode: number): HexagramSummary {
  const key = `${upperCode}:${lowerCode}`;
  const found = HEXAGRAM_LOOKUP.get(key);
  if (!found) {
    throw new Error(`无效卦象编码 (${upperCode}, ${lowerCode})`);
  }
  return found;
}

function trigramCodeFromBits(b0: 0 | 1, b1: 0 | 1, b2: 0 | 1): number {
  return b0 + b1 * 2 + b2 * 4;
}

const POS_LABELS = ['初', '二', '三', '四', '五', '上'] as const;

function buildLineEntry(pos: number, coinSum: 6 | 7 | 8 | 9): JinQianGuaLine {
  const isYang: 0 | 1 = coinSum === 7 || coinSum === 9 ? 1 : 0;
  const isMoving = coinSum === 6 || coinSum === 9;
  const changedYinYang: 0 | 1 = isMoving ? ((1 - isYang) as 0 | 1) : isYang;
  const prefix = POS_LABELS[pos - 1];
  const positionLabel = `${prefix}爻`;
  const digitName = isYang === 1 ? '九' : '六';
  const yaoName = pos === 1 || pos === 6 ? `${prefix}${digitName}` : `${digitName}${prefix}`;
  const bar = isYang === 1 ? '━━━━━' : '━━ ━━';
  const mark = coinSum === 9 ? ' ○' : coinSum === 6 ? ' ×' : '';
  const label =
    coinSum === 9 ? '老阳(动)' : coinSum === 6 ? '老阴(动)' : coinSum === 7 ? '少阳' : '少阴';

  return {
    position: pos,
    positionLabel,
    yaoName,
    coinSum,
    yinYang: isYang,
    changedYinYang,
    isMoving,
    label,
    ascii: `${positionLabel}(${yaoName}) ${bar}${mark}`,
  };
}

/** 《天纪·易经》金钱卦（支持一键三钱六摇 / 倪师六枚铜板 / 手录6/7/8/9 / 先天数起卦） */
export function castJinQianGua(input: JinQianGuaInput = {}): JinQianGuaResult {
  const question = input.question?.trim() || undefined;
  let mode: JinQianGuaResult['mode'] = input.mode ?? 'auto';
  if (!input.mode) {
    if (Array.isArray(input.coins)) mode = 'coins';
    else if (Array.isArray(input.sixCoins)) mode = 'six_coins';
    else if (Array.isArray(input.numbers)) mode = 'numbers';
  }

  let coinSums: Array<6 | 7 | 8 | 9>;
  let modeLabel: string;

  if (mode === 'coins') {
    const coins = input.coins;
    if (!Array.isArray(coins) || coins.length !== 6) {
      throw new Error('coins 模式必须传入 6 个初爻到上爻数字（每爻取值为 6/7/8/9）');
    }
    const clean = coins.map(n => Math.trunc(Number(n)));
    if (clean.some(n => n !== 6 && n !== 7 && n !== 8 && n !== 9)) {
      throw new Error('每爻取值仅限 6(老阴) / 7(少阳) / 8(少阴) / 9(老阳)');
    }
    coinSums = clean as Array<6 | 7 | 8 | 9>;
    modeLabel = '三钱六摇（6/7/8/9 手录）';
  } else if (mode === 'six_coins') {
    const sc = input.sixCoins;
    if (!Array.isArray(sc) || sc.length !== 6) {
      throw new Error('six_coins（倪师六枚铜板）模式必须传入 6 个 0(背面阴)/1(人头阳)（初爻到上爻）');
    }
    const bits = sc.map(n => Math.trunc(Number(n)));
    if (bits.some(b => b !== 0 && b !== 1)) {
      throw new Error('六枚铜板每爻仅限 0(阴背) 或 1(阳面)');
    }
    let movingLine: number | undefined;
    if (input.movingLine !== undefined) {
      const ml = Math.trunc(Number(input.movingLine));
      if (!Number.isInteger(ml) || ml < 1 || ml > 6) {
        throw new Error('动爻索引 movingLine 必须为 1..6');
      }
      movingLine = ml;
    }
    coinSums = bits.map((b, idx) => {
      const isMov = movingLine === idx + 1;
      if (b === 1) return isMov ? 9 : 7;
      return isMov ? 6 : 8;
    });
    modeLabel = movingLine ? `倪师六枚铜板（第${movingLine}爻动）` : '倪师六枚铜板（六爻静卦）';
  } else if (mode === 'numbers') {
    const nums = input.numbers;
    if (!Array.isArray(nums) || nums.length < 2 || nums.length > 3) {
      throw new Error('数字起卦需要 2 或 3 个正整数：[上卦数, 下卦数, 可选动爻数]');
    }
    const clean = nums.map(n => Math.trunc(Number(n)));
    if (clean.some(n => !Number.isFinite(n) || n < 1)) {
      throw new Error('数字起卦参数必须全部为 >= 1 的整数');
    }
    const upperXiantian = ((clean[0] - 1) % 8) + 1;
    const lowerXiantian = ((clean[1] - 1) % 8) + 1;
    const movingRaw = clean[2] ?? clean[0] + clean[1];
    const movingPos = ((movingRaw - 1) % 6) + 1;

    const upperCode = XIANTIAN_TO_CODE[upperXiantian];
    const lowerCode = XIANTIAN_TO_CODE[lowerXiantian];
    const bits: Array<0 | 1> = [
      (lowerCode & 1) as 0 | 1,
      ((lowerCode >> 1) & 1) as 0 | 1,
      ((lowerCode >> 2) & 1) as 0 | 1,
      (upperCode & 1) as 0 | 1,
      ((upperCode >> 1) & 1) as 0 | 1,
      ((upperCode >> 2) & 1) as 0 | 1,
    ];
    coinSums = bits.map((b, idx) => {
      const isMov = idx + 1 === movingPos;
      if (b === 1) return isMov ? 9 : 7;
      return isMov ? 6 : 8;
    });
    modeLabel = `先天数起卦（上${clean[0]}·下${clean[1]}·第${movingPos}爻动）`;
  } else {
    // 传统三枚铜钱连掷六次：背(阴)=2，字/人头(阳)=3，三币求和得 6/7/8/9
    coinSums = Array.from({ length: 6 }, () => {
      let sum = 0;
      for (let c = 0; c < 3; c += 1) {
        sum += crypto.randomInt(0, 2) === 1 ? 3 : 2;
      }
      return sum as 6 | 7 | 8 | 9;
    });
    modeLabel = '系统三枚铜钱六摇（CSPRNG）';
  }

  const lines = coinSums.map((sum, idx) => buildLineEntry(idx + 1, sum));
  const movingLines = lines.filter(l => l.isMoving).map(l => l.position);

  const benLower = trigramCodeFromBits(lines[0].yinYang, lines[1].yinYang, lines[2].yinYang);
  const benUpper = trigramCodeFromBits(lines[3].yinYang, lines[4].yinYang, lines[5].yinYang);
  const benGua = resolveHexagramByCodes(benUpper, benLower);

  const huLower = trigramCodeFromBits(lines[1].yinYang, lines[2].yinYang, lines[3].yinYang);
  const huUpper = trigramCodeFromBits(lines[2].yinYang, lines[3].yinYang, lines[4].yinYang);
  const huGua = resolveHexagramByCodes(huUpper, huLower);

  let bianGua: HexagramSummary | null = null;
  if (movingLines.length > 0) {
    const bianLower = trigramCodeFromBits(
      lines[0].changedYinYang,
      lines[1].changedYinYang,
      lines[2].changedYinYang,
    );
    const bianUpper = trigramCodeFromBits(
      lines[3].changedYinYang,
      lines[4].changedYinYang,
      lines[5].changedYinYang,
    );
    bianGua = resolveHexagramByCodes(bianUpper, bianLower);
  }

  const asciiDiagram = lines.slice().reverse().map(l => l.ascii);
  const movingTag =
    movingLines.length > 0
      ? `动爻：第${movingLines.join('、')}爻 → 变【第${bianGua!.number}卦 ${bianGua!.name}${bianGua!.symbol}】`
      : '六爻安静（无动爻，专看本卦与互卦）';

  const summary = `金钱卦：本【第${benGua.number}卦 ${benGua.name}${benGua.symbol}】｜互【${huGua.name}${huGua.symbol}】｜${movingTag}`;

  return {
    method: 'iching',
    mode,
    modeLabel,
    ...(question ? { question } : {}),
    lines,
    movingLines,
    benGua,
    huGua,
    bianGua,
    asciiDiagram,
    summary,
  };
}

export function formatJinQianGuaText(res: JinQianGuaResult): string {
  const movingText =
    res.movingLines.length > 0
      ? `第 ${res.movingLines.join('、')} 爻发动（${res.lines
          .filter(l => l.isMoving)
          .map(l => `${l.yaoName}·${l.label}`)
          .join('，')}）`
      : '六爻静卦（无变爻）';

  const lines = [
    `【《天纪·易经》金钱卦】${res.question ? `所问：${res.question}` : '即事起卦'}`,
    `起卦方式：${res.modeLabel} ｜ ${movingText}`,
    '',
    '卦象（由上爻至初爻）：',
    ...res.asciiDiagram.map(row => `  ${row}`),
    '',
    `本卦：第${res.benGua.number}卦 ${res.benGua.name} ${res.benGua.symbol}（上${res.benGua.upperTrigram.name}${res.benGua.upperTrigram.nature}${res.benGua.upperTrigram.symbol} / 下${res.benGua.lowerTrigram.name}${res.benGua.lowerTrigram.nature}${res.benGua.lowerTrigram.symbol}）`,
    `《人间道》本卦精要：${res.benGua.renjianExcerpt}`,
    `互卦（事情中程隐藏变化）：第${res.huGua.number}卦 ${res.huGua.name} ${res.huGua.symbol}`,
    `《人间道》互卦参考：${res.huGua.renjianExcerpt}`,
  ];

  if (res.bianGua) {
    lines.push(
      `变卦（最终结果走势）：第${res.bianGua.number}卦 ${res.bianGua.name} ${res.bianGua.symbol}（上${res.bianGua.upperTrigram.name}${res.bianGua.upperTrigram.nature} / 下${res.bianGua.lowerTrigram.name}${res.bianGua.lowerTrigram.nature}）`,
      `《人间道》变卦精要：${res.bianGua.renjianExcerpt}`,
    );
  }

  return lines.join('\n');
}
