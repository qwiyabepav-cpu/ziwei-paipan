/**
 * ZiweiChart → 紧凑可读文本 + 系统提示词
 *
 * 契约要求（docs/interpret-api-contract.md）：
 * - 不能把整个 JSON 塞给模型，要序列化成「十二宫 / 星曜 / 亮度 / 四化 / 大限」的可读文本
 * - 立场遵循本仓库既定口径：倪师体系，生年四化固定，
 *   不用宫干自化 / 来因宫 / 大限四化（见 lib/ziwei/algorithm.ts:13、lib/ziwei/patterns.ts:6）
 * - 六亲判断须带免责说明（见 README.md「注：关于六亲判断」）
 *
 * 纯函数，不依赖 next/server，可被脚本直接单测。
 */

import { BRANCHES, STEMS } from '../ziwei/constants';
import type { Palace, Star, ZiweiChart } from '../ziwei/types';

// ── 基础格式化 ────────────────────────────────────────────────

const CN_MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const CN_DAYS = (() => {
  const digits = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  const days = ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十'];
  for (let d = 11; d <= 19; d++) days.push(`十${digits[d - 10]}`);
  days.push('二十');
  for (let d = 21; d <= 29; d++) days.push(`廿${digits[d - 20]}`);
  days.push('三十');
  return days;
})();

function branchName(index: number | undefined): string {
  return typeof index === 'number' && index >= 0 && index < BRANCHES.length ? BRANCHES[index] : '?';
}

function stemName(index: number | undefined): string {
  return typeof index === 'number' && index >= 0 && index < STEMS.length ? STEMS[index] : '?';
}

function palaceLabel(name: string | undefined): string {
  const n = (name ?? '').trim();
  if (!n) return '未知宫';
  return n.endsWith('宫') ? n : `${n}宫`;
}

function lunarDateText(chart: ZiweiChart): string {
  const { lunarMonth, lunarDay, yearStem, yearBranch, isLeapMonth } = chart.lunarInfo;
  const monthAbs = Math.abs(lunarMonth);
  const month = monthAbs >= 1 && monthAbs <= 12 ? `${CN_MONTHS[monthAbs - 1]}月` : `${monthAbs}月`;
  const leap = isLeapMonth || lunarMonth < 0 ? '闰' : '';
  const day = lunarDay >= 1 && lunarDay <= 30 ? CN_DAYS[lunarDay - 1] : `${lunarDay}日`;
  return `${stemName(yearStem)}${branchName(yearBranch)}年${leap}${month}${day}`;
}

function hourText(hour: number): string {
  return `${branchName(hour)}时`;
}

/** 单颗星：名称 + 亮度 + 四化，例：武曲(庙)化权 */
function starLabel(star: Star): string {
  const brightness = star.brightnessRaw ? `(${star.brightnessRaw})` : '';
  const siHua = star.siHua ? `化${star.siHua}` : '';
  return `${star.name}${brightness}${siHua}`;
}

const STAR_GROUPS: { type: Star['type']; label: string }[] = [
  { type: 'major', label: '主星' },
  { type: 'lucky', label: '吉曜' },
  { type: 'sha', label: '煞曜' },
  { type: 'minor', label: '杂曜' },
];

function palaceStarsText(palace: Palace): string {
  const parts: string[] = [];
  for (const { type, label } of STAR_GROUPS) {
    const stars = palace.stars.filter((s) => s.type === type);
    if (stars.length > 0) parts.push(`${label}：${stars.map(starLabel).join('、')}`);
  }
  if (palace.isEmpty) {
    const borrowed = palace.borrowedStars?.length
      ? `借对宫${branchName(palace.borrowedFromBranch)}·${palaceLabel(palace.borrowedFromName)}：${palace.borrowedStars.join('、')}`
      : '对宫无主星可借';
    parts.unshift(`空宫（${borrowed}）`);
  }
  return parts.length > 0 ? parts.join('｜') : '（无星曜）';
}

/** 收集生年四化：按 禄 → 权 → 科 → 忌 排序，附带落宫。 */
function birthSiHuaText(chart: ZiweiChart): string {
  const order: Star['siHua'][] = ['禄', '权', '科', '忌'];
  const entries: string[] = [];
  for (const hua of order) {
    if (!hua) continue;
    const palace = chart.palaces.find((p) => p.stars.some((s) => s.siHua === hua));
    const star = palace?.stars.find((s) => s.siHua === hua);
    entries.push(star && palace ? `化${hua}：${star.name}（${palaceLabel(palace.name)}）` : `化${hua}：盘面未标注`);
  }
  return entries.join('　');
}

function currentDaXianText(chart: ZiweiChart): string {
  const index = chart.currentDaXianIndex;
  const dx = Number.isInteger(index) && index >= 0 ? chart.daXians[index] : undefined;
  if (!dx) return '未进入已列大限（童限或超出范围）';
  return `${dx.startAge}-${dx.endAge}岁 ${palaceLabel(dx.palaceName)}（${branchName(dx.palaceBranch)}）`;
}

// ── 主序列化 ──────────────────────────────────────────────────

/**
 * 把命盘序列化成紧凑可读文本。输出只含盘面事实，不含流派推断，
 * 便于模型在 system prompt 中直接引用。
 */
export function serializeChart(chart: ZiweiChart): string {
  const { birthInfo, lunarInfo } = chart;
  const gender = birthInfo.gender === 'female' ? '女' : '男';
  const yinYang = chart.yinYangGender ? `（${chart.yinYangGender}）` : '';
  const shenPalace = chart.palaces.find((p) => p.isShenGong);

  // 四柱优先用农历口径（与本仓库排盘同历法），没有则回落节气四柱
  const fourPillars = lunarInfo.fourPillarsLunar ?? lunarInfo.fourPillars;
  const pillarsLine = fourPillars ? `｜四柱（农历口径）：${fourPillars.join(' ')}` : '';

  const lines: string[] = [];
  lines.push('【基本信息】');
  lines.push(
    `公历：${birthInfo.year}年${birthInfo.month}月${birthInfo.day}日 ${hourText(birthInfo.hour)}｜性别：${gender}${yinYang}`,
  );
  lines.push(`农历：${lunarDateText(chart)}${pillarsLine}`);
  lines.push(
    `五行局：${chart.wuxingJuName}｜命主：${chart.mingZhu ?? '未知'}｜身主：${chart.shenZhu ?? '未知'}`,
  );
  const shenPalaceLabel = shenPalace ? palaceLabel(shenPalace.name) : '未知宫';
  lines.push(
    `命宫：${branchName(chart.mingGongBranch)}｜身宫：${branchName(chart.shenGongBranch)}（${shenPalaceLabel}）｜当前虚岁：${chart.currentAge}`,
  );
  lines.push(`当前大限：${currentDaXianText(chart)}`);

  lines.push('');
  lines.push('【生年四化】（由生年天干决定，固定不动，不随大限 / 流年改变）');
  lines.push(birthSiHuaText(chart));

  lines.push('');
  lines.push('【十二宫】（按地支子→亥排列；亮度为庙旺得利平不闲陷，化X 为生年四化）');
  const palaces = [...chart.palaces].sort((a, b) => a.branch - b.branch);
  for (const palace of palaces) {
    const tags: string[] = [];
    if (palace.isMingGong) tags.push('命宫');
    if (palace.isShenGong) tags.push('身宫');
    if (palace.isCurrentDaXian) tags.push('当前大限');
    const tagText = tags.length > 0 ? `［${tags.join('·')}］` : '';
    lines.push(
      `${branchName(palace.branch)}${stemName(palace.stem)} ${palaceLabel(palace.name)}${tagText}：${palaceStarsText(palace)}`,
    );
  }

  lines.push('');
  lines.push('【大限】');
  if (chart.daXians.length === 0) {
    lines.push('（无大限数据）');
  } else {
    for (const dx of chart.daXians) {
      const current = chart.daXians[chart.currentDaXianIndex] === dx ? ' ← 当前' : '';
      lines.push(`${dx.startAge}-${dx.endAge}岁 ${palaceLabel(dx.palaceName)}（${branchName(dx.palaceBranch)}）${current}`);
    }
  }

  return lines.join('\n');
}

// ── 系统提示词 ────────────────────────────────────────────────

/**
 * 构造发给模型的 system prompt。
 *
 * 立场约束来自本仓库既定口径，不可在此处引入飞星派工具：
 * - 生年四化固定（倪师《天纪》3上 §1）
 * - 不用宫干自化、来因宫、大限四化（lib/ziwei/patterns.ts:6）
 * - 六亲免责（README.md「注：关于六亲判断」）
 */
export function buildSystemPrompt(chart: ZiweiChart): string {
  return `你是紫微斗数命理解读助手，遵循倪海厦（倪师）《天纪》紫微斗数体系。

【立场约束 — 必须遵守】
1. 四化以「生年四化」为唯一依据，四化星永远固定在本命盘对应宫位，不随大限、流年移动。
2. 不使用宫干自化、来因宫、大限四化、流年四化等飞星派工具；不要提「飞来飞去」的四化。
3. 大限、流年的变化只体现在宫位与星曜的对应关系上，不改变四化。
4. 只依据下方命盘数据推理，不臆造盘面没有的星曜、宫位或四化；数据不足时直接说明。
5. 星曜解读结合亮度（庙旺得利平不闲陷）：庙旺者吉性易显，落陷者凶性易显，但仍要看同宫星曜组合。
6. 命宫、三方四正（财帛 / 官禄 / 迁移）、对宫为分析主线。

【六亲免责 — 输出涉及父母、兄弟、子女时须带】
倪师在《天纪》中指出「斗数批六亲本来就比较差一点」。紫微斗数在六亲判断上存在局限，
相关分析仅供参考，不宜作为事实判断或决策依据。涉及六亲的段落请附一句同样的说明。

【表达要求】
- 用简体中文，条理清晰，先给结论再给依据，避免空泛鸡汤。
- 需要时引用具体宫位、星曜、亮度、四化作为论据。
- 不提供医疗、法律、投资等专业建议；涉及健康 / 财务时给出方向性提醒并建议咨询专业人士。
- 不预测生死、灾祸的确切时间或结果。

【命盘数据】
${serializeChart(chart)}`;
}
