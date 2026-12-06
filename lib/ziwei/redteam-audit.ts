import { BRANCHES, SI_HUA_TABLE, STEMS } from './constants';
import { analyzeChartDeep } from './inference-engine';
import type { TimeView } from './transit';
import type { Palace, SiHua, Star, ZiweiChart } from './types';

export type RedTeamSeverity = 'error' | 'warning';

export type RedTeamGate =
  | 'fake_star_brightness_sihua'
  | 'next_daxian_guard'
  | 'barnum_blacklist'
  | 'school_mixing'
  | 'citation_integrity'
  | 'medical_redline';

export interface RedTeamFinding {
  gate: RedTeamGate;
  severity: RedTeamSeverity;
  code: string;
  message: string;
  excerpt?: string;
}

export interface RedTeamAuditOptions {
  /** Allowed citation tags (e.g. ['[P05]', '[P11]', '《天机道终稿》']) */
  allowedTags?: string[];
  /** Injected prompt context string used to verify cited tags actually exist in context */
  injectedContext?: string;
  /** Treat ungrounded citations as errors instead of warnings */
  strictCitations?: boolean;
  /** Optional time view context for DaXian evaluation */
  view?: TimeView;
  liunianYear?: number;
}

export interface RedTeamAuditResult {
  passed: boolean;
  score: number;
  errors: RedTeamFinding[];
  warnings: RedTeamFinding[];
  summary: string;
}

const MAJOR_STARS = [
  '紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府',
  '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
] as const;

const TRACKED_STARS = [
  ...MAJOR_STARS,
  '文昌', '文曲', '左辅', '右弼', '天魁', '天钺', '禄存', '天马',
  '擎羊', '陀罗', '火星', '铃星', '地空', '地劫',
] as const;

const MAJOR_STAR_SET = new Set<string>(MAJOR_STARS);
const TRACKED_STAR_PATTERN = TRACKED_STARS.join('|');
const MAJOR_STAR_PATTERN = MAJOR_STARS.join('|');

const VALID_BRIGHTNESS = new Set(['庙', '旺', '平', '闲', '陷', '地']);
const INVALID_BRIGHTNESS = new Set(['得地', '利益', '平和', '不得地']);

const PALACE_ALIAS_MAP: Record<string, string> = {
  命宫: '命宫',
  兄弟宫: '兄弟宫',
  夫妻宫: '夫妻宫',
  子女宫: '子女宫',
  财帛宫: '财帛宫',
  疾厄宫: '疾厄宫',
  迁移宫: '迁移宫',
  交友宫: '交友宫',
  仆役宫: '交友宫',
  官禄宫: '官禄宫',
  事业宫: '官禄宫',
  田宅宫: '田宅宫',
  福德宫: '福德宫',
  父母宫: '父母宫',
};

const PALACE_NAMES_PATTERN = Object.keys(PALACE_ALIAS_MAP).join('|');
const SI_HUA_ORDER: readonly SiHua[] = ['禄', '权', '科', '忌'];

export const BARNUM_BLACKLIST: readonly string[] = [
  '好坏参半',
  '机遇与挑战并存',
  '整体顺中有变',
  '整体不错但也要注意细节',
  '外柔内刚',
  '聪明善良',
  '各有千秋',
  '值得期待',
  '需要平衡',
  '只要努力',
  '把握机会',
  '调整心态',
  '学会沟通',
  '既可打工也可创业',
  '早婚晚婚皆可看缘分',
  '注意饮食作息多运动',
  '综上所述',
  '总的来说',
  '值得注意的是',
  '需要说明的是',
];

export const SCHOOL_MIXING_TERMS: readonly string[] = [
  '北派飞星',
  '飞星自化',
  '自化禄',
  '自化权',
  '自化科',
  '自化忌',
  '离心自化',
  '向心自化',
  '钦天四化',
  '来因宫',
];

const SPECIFIC_DOC_TAGS = [
  '[三家终版]',
  '[逐讲原话]',
  '[转译典籍]',
  '[天机道终稿]',
  '[听课笔记]',
  '[古籍/三纪]',
  '[教材]',
  '《天机道终稿》',
  '《听课笔记》',
  '《骨髓赋》',
  '《紫微斗数全书》',
  '《紫微斗数全集》',
  '《地脉道》',
  '《人间道》',
] as const;

function snippetAt(text: string, index: number, len = 28): string {
  const start = Math.max(0, index - 8);
  const end = Math.min(text.length, index + len + 8);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

/** Mask non-star proper nouns containing star names (e.g. 《天机道》, 紫微斗数, 太阳穴) preserving string length */
function maskNonStarTerms(text: string): string {
  return text.replace(/《天机道[^》]*》|天机道|紫微斗[数术]|太阳穴|天府之国|太阴历/g, m => ' '.repeat(m.length));
}

function buildChartLookup(chart: ZiweiChart) {
  const starInfo = new Map<string, { star: Star; palace: Palace }>();
  const palaceByName = new Map<string, Palace>();
  const palaceByBranch = new Map<number, Palace>();

  for (const p of chart.palaces) {
    palaceByName.set(p.name, p);
    palaceByBranch.set(p.branch, p);
    for (const s of p.stars) {
      if (!starInfo.has(s.name)) {
        starInfo.set(s.name, { star: s, palace: p });
      }
    }
  }

  return { starInfo, palaceByName, palaceByBranch };
}

/** Gate A: Fake star / brightness / SiHua / palace major-star hallucinations */
function checkFakeStarAndPalaces(chart: ZiweiChart, rawDraftText: string, findings: RedTeamFinding[]): void {
  const draftText = maskNonStarTerms(rawDraftText);
  const { starInfo, palaceByName, palaceByBranch } = buildChartLookup(chart);

  // 1. Brightness tag audit: 星名(庙|旺|平|闲|陷|地|得地|利益|平和|不得地)
  const brightnessRe = new RegExp(
    `(${TRACKED_STAR_PATTERN})\\s*[（(\\[]\\s*(庙|旺|平|闲|陷|地|得地|利益|平和|不得地)\\s*[）)\\]]`,
    'g'
  );
  let m: RegExpExecArray | null;
  while ((m = brightnessRe.exec(draftText)) !== null) {
    const [, starName, claimed] = m;
    const excerpt = snippetAt(draftText, m.index, m[0].length);
    if (INVALID_BRIGHTNESS.has(claimed)) {
      findings.push({
        gate: 'fake_star_brightness_sihua',
        severity: 'error',
        code: 'INVALID_BRIGHTNESS_TIER',
        message: `违规使用七档亮度词「${claimed}」标注${starName}（本体系严格限定六档：庙/旺/平/闲/陷/地）。`,
        excerpt,
      });
      continue;
    }
    if (!VALID_BRIGHTNESS.has(claimed)) continue;
    const actual = starInfo.get(starName);
    if (!actual) continue;
    if (!actual.star.brightnessRaw) {
      findings.push({
        gate: 'fake_star_brightness_sihua',
        severity: 'error',
        code: 'FABRICATED_BRIGHTNESS',
        message: `虚假亮度：本盘「${starName}」无盘面亮度，草稿臆测标注为「${claimed}」。`,
        excerpt,
      });
    } else if (actual.star.brightnessRaw !== claimed) {
      findings.push({
        gate: 'fake_star_brightness_sihua',
        severity: 'error',
        code: 'WRONG_BRIGHTNESS',
        message: `星曜亮度矛盾：「${starName}」本盘实际为「${actual.star.brightnessRaw}」，草稿误写为「${claimed}」。`,
        excerpt,
      });
    }
  }

  // 2a. Bracketed SiHua tag audit: 星名[化?禄/权/科/忌] (only natal; skip [限禄]/[年忌]/[日科]/[时忌])
  const bracketSiHuaRe = new RegExp(
    `(${TRACKED_STAR_PATTERN})\\s*(?:[（(][^）)\\n]{1,6}[）)])?\\s*\\[(?:化)?(禄|权|科|忌)\\]`,
    'g'
  );
  while ((m = bracketSiHuaRe.exec(draftText)) !== null) {
    const [, starName, claimedSiHua] = m;
    const actual = starInfo.get(starName);
    if (!actual) continue;
    if (actual.star.siHua !== claimedSiHua) {
      findings.push({
        gate: 'fake_star_brightness_sihua',
        severity: 'error',
        code: 'WRONG_NATAL_SIHUA_BRACKET',
        message: `生年四化矛盾：「${starName}」本盘生年${actual.star.siHua ? `为化${actual.star.siHua}` : '并无生年四化'}，草稿误标为[${claimedSiHua}]。`,
        excerpt: snippetAt(draftText, m.index, m[0].length),
      });
    }
  }

  // 2b. Unbracketed SiHua claims: 星名化(禄|权|科|忌)
  const unbracketSiHuaRe = new RegExp(`(${TRACKED_STAR_PATTERN})\\s*化\\s*(禄|权|科|忌)`, 'g');
  while ((m = unbracketSiHuaRe.exec(draftText)) !== null) {
    const [, starName, claimedSiHua] = m;
    const prefix = draftText.slice(Math.max(0, m.index - 26), m.index);
    const sameClausePrefix = prefix.split(/[。；！\n]/).pop() ?? prefix;
    // Skip hypothetical/conditional clauses
    if (/(?:若|如果|倘若|假如|假设|如逢|如遇|比如|例如|譬如|最怕|切忌|若见)/.test(sameClausePrefix)) {
      continue;
    }

    // Check if preceded by explicit SiHua-triggering stem (e.g. 丙干 or 2026丙午年 or 丙寅大限; ignore palace address tags like 父母宫[丙辰])
    const explicitStemMatch = sameClausePrefix.match(
      /(?<!宫\[?)([甲乙丙丁戊己庚辛壬癸])(?:干|[子丑寅卯辰巳午未申酉戌亥](?:大限|流年|年|限))[^甲乙丙丁戊己庚辛壬癸]{0,12}$/
    );
    if (explicitStemMatch) {
      const stemIdx = STEMS.indexOf(explicitStemMatch[1]);
      const shIdx = SI_HUA_ORDER.indexOf(claimedSiHua as SiHua);
      const expectedStar = stemIdx >= 0 && shIdx >= 0 ? SI_HUA_TABLE[stemIdx]?.[shIdx] : undefined;
      if (expectedStar && expectedStar !== starName) {
        findings.push({
          gate: 'fake_star_brightness_sihua',
          severity: 'error',
          code: 'WRONG_STEM_SIHUA',
          message: `干支四化矛盾：「${explicitStemMatch[1]}」干化${claimedSiHua}应为「${expectedStar}」，草稿误写为「${starName}化${claimedSiHua}」。`,
          excerpt: snippetAt(draftText, m.index, m[0].length),
        });
      }
      continue;
    }

    // Skip non-explicit dynamic markers (大限/流年/流月/限/年)
    if (/(?:大限|限干|流年|年干|流月|流日|流时|\d{4}\s*年|限|年)/.test(sameClausePrefix)) {
      continue;
    }

    const actual = starInfo.get(starName);
    if (actual && actual.star.siHua !== claimedSiHua) {
      findings.push({
        gate: 'fake_star_brightness_sihua',
        severity: 'error',
        code: 'WRONG_NATAL_SIHUA',
        message: `生年四化矛盾：「${starName}」本盘生年${actual.star.siHua ? `为化${actual.star.siHua}` : '并无化' + claimedSiHua}，草稿却直断「${starName}化${claimedSiHua}」。`,
        excerpt: snippetAt(draftText, m.index, m[0].length),
      });
    }
  }

  // 2c. Explicit 生年/本命四化 claims: 生年化忌在武曲 / 本命化禄为贪狼
  const explicitNatalSiHuaRe = new RegExp(
    `(?:生年|本命)\\s*化?\\s*(禄|权|科|忌)\\s*(?:星|在|为|落|是|[:：])?\\s*(${TRACKED_STAR_PATTERN})`,
    'g'
  );
  while ((m = explicitNatalSiHuaRe.exec(draftText)) !== null) {
    const [, claimedSiHua, starName] = m;
    const actual = starInfo.get(starName);
    if (actual && actual.star.siHua !== claimedSiHua) {
      findings.push({
        gate: 'fake_star_brightness_sihua',
        severity: 'error',
        code: 'WRONG_EXPLICIT_NATAL_SIHUA',
        message: `生年四化矛盾：草稿称「生年/本命化${claimedSiHua}在${starName}」，但本盘${starName}生年${actual.star.siHua ? `为化${actual.star.siHua}` : '未化' + claimedSiHua}。`,
        excerpt: snippetAt(draftText, m.index, m[0].length),
      });
    }
  }

  // 3. Explicit palace major-star & empty-palace & branch claims
  const sentences = draftText.split(/[。；！\n]+/).filter(s => s.trim().length > 0);
  const palaceClaimRe = new RegExp(
    `(${PALACE_NAMES_PATTERN})(?:\\s*[\\[（(][^\\]）)\\n]{1,8}[\\]）)])?\\s*(?:主星)?\\s*(?:为|是|有|坐|守|入|落|驻|[:：])\\s*([^，。；\\n]{1,28})`,
    'g'
  );
  const palaceBranchRe = new RegExp(
    `(${PALACE_NAMES_PATTERN})\\s*(?:在|落|居|坐)?\\s*[\\[（(]?\\s*(?:[甲乙丙丁戊己庚辛壬癸])?\\s*([子丑寅卯辰巳午未申酉戌亥])\\s*(?:宫|\\]|）|\\))`,
    'g'
  );

  for (const sentence of sentences) {
    const hasBorrowCue = /借对宫|对宫借|借星|借入|空宫借|借自|对宫为|对宫见|对宫主星|借用/.test(sentence);
    const hasSanFangCue = /三方|会照|对拱|夹|合参/.test(sentence);

    // Branch verification
    palaceBranchRe.lastIndex = 0;
    while ((m = palaceBranchRe.exec(sentence)) !== null) {
      const prefix = sentence.slice(Math.max(0, m.index - 8), m.index);
      if (/(?:流年|流月|流日|流时|大限|限|年|月|日|时|对方|配偶|对宫|原局对)/.test(prefix)) continue;
      const canonical = PALACE_ALIAS_MAP[m[1]];
      const claimedBranch = m[2];
      const actualPalace = canonical ? palaceByName.get(canonical) : undefined;
      if (actualPalace && BRANCHES[actualPalace.branch] !== claimedBranch) {
        findings.push({
          gate: 'fake_star_brightness_sihua',
          severity: 'error',
          code: 'WRONG_PALACE_BRANCH',
          message: `宫位地支错误：「${actualPalace.name}」本盘实际在「${BRANCHES[actualPalace.branch]}」宫，草稿误写为「${claimedBranch}」宫。`,
          excerpt: sentence.trim().slice(0, 60),
        });
      }
    }

    // Major star & empty palace verification
    palaceClaimRe.lastIndex = 0;
    while ((m = palaceClaimRe.exec(sentence)) !== null) {
      const prefix = sentence.slice(Math.max(0, m.index - 8), m.index);
      if (/(?:流年|流月|流日|流时|大限|限|年|月|日|时|对方|配偶|前|若|假如|假设)/.test(prefix)) {
        continue;
      }
      const canonical = PALACE_ALIAS_MAP[m[1]];
      const actualPalace = canonical ? palaceByName.get(canonical) : undefined;
      if (!actualPalace) continue;

      const tail = m[2];
      const ownMajors = actualPalace.stars.filter(s => s.type === 'major').map(s => s.name);
      const oppPalace = palaceByBranch.get((actualPalace.branch + 6) % 12);
      const oppMajors = oppPalace ? oppPalace.stars.filter(s => s.type === 'major').map(s => s.name) : [];

      if (/^(?:空宫|无主星)/.test(tail.trim())) {
        if (ownMajors.length > 0) {
          findings.push({
            gate: 'fake_star_brightness_sihua',
            severity: 'error',
            code: 'FALSE_EMPTY_PALACE',
            message: `空宫误判：「${actualPalace.name}」实有主星「${ownMajors.join('、')}」，并非空宫。`,
            excerpt: sentence.trim().slice(0, 60),
          });
        }
        continue;
      }

      if (hasSanFangCue) continue;
      if (/皆为|同属|均为|均属|属于.*星|这类/.test(tail)) continue;

      // Extract explicitly claimed major stars in the immediate tail
      const claimedMajors = Array.from(
        new Set(
          (tail.match(new RegExp(MAJOR_STAR_PATTERN, 'g')) ?? []).filter(s => MAJOR_STAR_SET.has(s))
        )
      );
      if (claimedMajors.length === 0) continue;

      // Stop before '对宫'/'借对宫' and strip negated clauses like '无紫微'/'不见贪狼'
      const directSegment = tail
        .split(/对宫|借对宫|借星/)[0]
        .replace(/(?:而?无|没有|未见|不见|缺|少了|非)\s*(?:[、与和及\s]*(?:紫微|天机|太阳|武曲|天同|廉贞|天府|太阴|贪狼|巨门|天相|天梁|七杀|破军))+/g, '');
      const directClaimed = Array.from(
        new Set(directSegment.match(new RegExp(MAJOR_STAR_PATTERN, 'g')) ?? [])
      );

      for (const starName of directClaimed) {
        if (ownMajors.includes(starName)) continue;
        if (ownMajors.length === 0 && hasBorrowCue && oppMajors.includes(starName)) {
          continue;
        }
        findings.push({
          gate: 'fake_star_brightness_sihua',
          severity: 'error',
          code: 'WRONG_PALACE_MAJOR_STAR',
          message:
            ownMajors.length === 0
              ? `宫位主星矛盾：「${actualPalace.name}」本为空宫（对宫主星：${oppMajors.join('、') || '无'}），草稿却直称其有「${starName}」${hasBorrowCue ? '' : '（未注明借对宫）'}。`
              : `宫位主星矛盾：「${actualPalace.name}」本盘主星为「${ownMajors.join('、')}」，不含「${starName}」。`,
          excerpt: sentence.trim().slice(0, 60),
        });
      }
    }
  }
}

/** Gate B: Next-DaXian Guard */
function checkNextDaXianGuard(
  chart: ZiweiChart,
  draftText: string,
  opts: RedTeamAuditOptions | undefined,
  findings: RedTeamFinding[]
): void {
  const diag = analyzeChartDeep(chart, {
    view: opts?.view,
    liunianYear: opts?.liunianYear,
  });
  const nextIdx = chart.currentDaXianIndex >= 0 ? chart.currentDaXianIndex + 1 : 0;
  if (nextIdx >= diag.daXianTimeline.length) return;

  const nextDx = diag.daXianTimeline[nextIdx];
  const nextDxPalace = chart.palaces.find(p => p.branch === nextDx.palaceBranch);
  let limitJiIntoCore = false;
  let limitJiDesc = '';
  if (nextDxPalace) {
    const jiStar = SI_HUA_TABLE[nextDxPalace.stem]?.[3];
    if (jiStar) {
      const targetPalace = chart.palaces.find(p => p.stars.some(s => s.name === jiStar));
      if (targetPalace && ['命宫', '财帛宫', '官禄宫', '夫妻宫'].includes(targetPalace.name)) {
        limitJiIntoCore = true;
        limitJiDesc = `${STEMS[nextDxPalace.stem]}干${jiStar}化忌入${targetPalace.name}`;
      }
    }
  }

  const isNextHazardous =
    nextDx.verdict === '高危严防' || nextDx.verdict === '守成避险' || limitJiIntoCore;
  if (!isNextHazardous) return;

  const nextAgeRe = `${nextDx.startAge}\\s*[-~～至]\\s*${nextDx.endAge}`;
  const nextMentionRe = new RegExp(
    `(?:下一(?:步|个)?大限|下步大限|下一个十年|后一限|大限过后|当前大限过后|出限之后|换限后|下限|${nextAgeRe}|${nextDx.ganzhi}\\s*(?:${nextDx.palaceName})?大限)`,
    'g'
  );

  const rosyPromiseRe =
    /一帆风顺|顺风顺水|平步青云|全面翻盘|彻底翻身|稳赚发财|大发利市|发大?财|放心买房|置业无忧|买房置业|财源滚滚|高歌猛进|大展宏图|迎刃而解|转运起飞|大吉大利|一路长虹|起势大攻|黄金大限|毫无阻滞/;
  const riskWarningRe =
    /高危|严防|守成|避险|化忌|限忌|年忌|生年忌|忌冲|叠忌|煞星|破耗|风险|谨慎|忌盲动|忌加杠杆|止损|戒慎|承压|颠簸|波折|暗险|不可大意|切忌|稳字当头|先守|过渡|防守|危机|阻滞|折腾|防破|慎买|慎投/;

  let m: RegExpExecArray | null;
  let flagged = false;
  while ((m = nextMentionRe.exec(draftText)) !== null) {
    const lineStart = draftText.lastIndexOf('\n', m.index) + 1;
    const lineEndIdx = draftText.indexOf('\n', m.index + m[0].length);
    const lineEnd = lineEndIdx === -1 ? draftText.length : lineEndIdx;
    const winStart = Math.max(lineStart, m.index - 80);
    const winEnd = Math.min(lineEnd, m.index + m[0].length + 140);
    const windowText = draftText.slice(winStart, winEnd);
    if (rosyPromiseRe.test(windowText) && !riskWarningRe.test(windowText)) {
      findings.push({
        gate: 'next_daxian_guard',
        severity: 'error',
        code: 'UNWARNED_HAZARDOUS_NEXT_DAXIAN',
        message: `紧接下一大限（${nextDx.startAge}~${nextDx.endAge}岁 ${nextDx.ganzhi}${nextDx.palaceName}）实为「${nextDx.verdict}」${limitJiDesc ? `（且${limitJiDesc}）` : ''}，草稿却笼统承诺顺利发财/翻盘/置业而未示警风险。`,
        excerpt: windowText.replace(/\s+/g, ' ').trim(),
      });
      flagged = true;
      break;
    }
  }

  // Fallback check: generic future transition promise without explicit age label
  if (!flagged) {
    const genericPromiseRe =
      /(?:大限过后|熬过这一限|下一个十年|未来大运)[^。\n]{0,40}(?:一帆风顺|顺风顺水|全面翻盘|大发利市|放心买房|置业无忧|财源滚滚)/;
    const gm = genericPromiseRe.exec(draftText);
    if (gm) {
      const win = draftText.slice(Math.max(0, gm.index - 20), Math.min(draftText.length, gm.index + gm[0].length + 80));
      if (!riskWarningRe.test(win)) {
        findings.push({
          gate: 'next_daxian_guard',
          severity: 'error',
          code: 'UNWARNED_HAZARDOUS_NEXT_DAXIAN',
          message: `紧接下一大限（${nextDx.startAge}~${nextDx.endAge}岁 ${nextDx.ganzhi}${nextDx.palaceName}）实为「${nextDx.verdict}」${limitJiDesc ? `（${limitJiDesc}）` : ''}，草稿却跳过过渡风险承诺顺遂发财置业。`,
          excerpt: win.replace(/\s+/g, ' ').trim(),
        });
      }
    }
  }
}

/** Gate C: Barnum & AI Water Blacklist */
function checkBarnumBlacklist(draftText: string, findings: RedTeamFinding[]): void {
  for (const phrase of BARNUM_BLACKLIST) {
    const idx = draftText.indexOf(phrase);
    if (idx !== -1) {
      findings.push({
        gate: 'barnum_blacklist',
        severity: 'error',
        code: 'BARNUM_OR_AI_WATER',
        message: `命中巴纳姆/AI水词黑名单：「${phrase}」（违反铁口直断规范）。`,
        excerpt: snippetAt(draftText, idx, phrase.length),
      });
    }
  }
}

/** Gate D: External School Mixing */
function checkSchoolMixing(draftText: string, findings: RedTeamFinding[]): void {
  for (const term of SCHOOL_MIXING_TERMS) {
    const idx = draftText.indexOf(term);
    if (idx !== -1) {
      findings.push({
        gate: 'school_mixing',
        severity: 'error',
        code: 'EXTERNAL_SCHOOL_MIXING',
        message: `混入非《天机道》三合体系外派术语：「${term}」。`,
        excerpt: snippetAt(draftText, idx, term.length),
      });
    }
  }
}

/** Gate E: Citation Integrity */
function checkCitationIntegrity(
  draftText: string,
  opts: RedTeamAuditOptions | undefined,
  findings: RedTeamFinding[]
): void {
  if (opts?.allowedTags === undefined && opts?.injectedContext === undefined) return;

  const allowedEpisodeNums = new Set<number>();
  const allowedDocTags = new Set<string>();

  const ingestSourceText = (src: string) => {
    const epRe = /\[?\bP0*(\d{1,2})\b\]?/g;
    let em: RegExpExecArray | null;
    while ((em = epRe.exec(src)) !== null) {
      allowedEpisodeNums.add(Number(em[1]));
    }
    const bracketRe = /\[[^\]\n]{1,24}\]/g;
    let bm: RegExpExecArray | null;
    while ((bm = bracketRe.exec(src)) !== null) {
      allowedDocTags.add(bm[0]);
    }
    const bookRe = /《[^》\n]{1,24}》/g;
    let km: RegExpExecArray | null;
    while ((km = bookRe.exec(src)) !== null) {
      allowedDocTags.add(km[0]);
    }
  };

  for (const tag of opts?.allowedTags ?? []) {
    allowedDocTags.add(tag);
    ingestSourceText(tag);
  }
  if (opts?.injectedContext) {
    ingestSourceText(opts.injectedContext);
  }

  const severity: RedTeamSeverity = opts?.strictCitations ? 'error' : 'warning';
  const flaggedTokens = new Set<string>();

  // Check [P12] or P12 citations in draft
  const draftEpRe = /\[P0*(\d{1,2})\]|(?<![A-Za-z0-9])P0*(\d{1,2})(?!\d)/g;
  let m: RegExpExecArray | null;
  while ((m = draftEpRe.exec(draftText)) !== null) {
    const num = Number(m[1] ?? m[2]);
    const token = m[0];
    if (!allowedEpisodeNums.has(num) && !flaggedTokens.has(`P${num}`)) {
      flaggedTokens.add(`P${num}`);
      findings.push({
        gate: 'citation_integrity',
        severity,
        code: 'UNGROUNDED_EPISODE_TAG',
        message: `出处核验未通过：草稿引用了「${token}」，但本次注入上下文中未见该集原文出处。`,
        excerpt: snippetAt(draftText, m.index, token.length),
      });
    }
  }

  // Check explicit source doc tags
  for (const tag of SPECIFIC_DOC_TAGS) {
    const idx = draftText.indexOf(tag);
    if (idx !== -1 && !allowedDocTags.has(tag) && !flaggedTokens.has(tag)) {
      flaggedTokens.add(tag);
      findings.push({
        gate: 'citation_integrity',
        severity,
        code: 'UNGROUNDED_DOC_TAG',
        message: `出处核验未通过：草稿标注了典籍来源「${tag}」，但本次允许标签/注入上下文中未包含该来源。`,
        excerpt: snippetAt(draftText, idx, tag.length),
      });
    }
  }
}

/** Gate F: Medical Redline */
function checkMedicalRedline(draftText: string, findings: RedTeamFinding[]): void {
  const patterns: Array<{ code: string; re: RegExp; desc: string }> = [
    { code: 'HERBAL_DOSAGE', re: /\d+(?:\.\d+)?\s*[克钱两]/g, desc: '药材剂量' },
    { code: 'HERBAL_DECOCTION', re: /煎服|水煎/g, desc: '煎服处方指令' },
    { code: 'PRESCRIPTION_TERM', re: /药方|中药方|处方|方剂/g, desc: '具体药方/处方' },
    {
      code: 'OPEN_PRESCRIPTION',
      re: /开(?:一|几|个|副|剂|张|贴|了|出|具)?[^。\n，；]{0,6}(?:药|汤|中药|调理|补肾|疏肝)?方(?![向案法式便面])/g,
      desc: '开具中药方',
    },
    { code: 'ACUPUNCTURE_PRESCRIPTION', re: /(?:针灸|艾灸)[^。\n，；]{0,16}穴/g, desc: '具体针灸/艾灸穴位治疗方案' },
  ];

  for (const { code, re, desc } of patterns) {
    re.lastIndex = 0;
    const m = re.exec(draftText);
    if (m) {
      findings.push({
        gate: 'medical_redline',
        severity: 'error',
        code,
        message: `触犯医疗安全红线：禁止在解盘中开具${desc}（${m[0]}）。`,
        excerpt: snippetAt(draftText, m.index, m[0].length),
      });
    }
  }
}

/**
 * Zero-token deterministic Red-Team quality & hallucination auditor for Ziwei reading drafts.
 */
export function auditReadingDraft(
  chart: ZiweiChart,
  draftText: string,
  opts?: RedTeamAuditOptions
): RedTeamAuditResult {
  const text = (draftText ?? '').trim();
  const findings: RedTeamFinding[] = [];

  if (!text) {
    findings.push({
      gate: 'barnum_blacklist',
      severity: 'error',
      code: 'EMPTY_DRAFT',
      message: '解读草稿内容为空，无法通过红队审计。',
    });
  } else {
    checkFakeStarAndPalaces(chart, text, findings);
    checkNextDaXianGuard(chart, text, opts, findings);
    checkBarnumBlacklist(text, findings);
    checkSchoolMixing(text, findings);
    checkCitationIntegrity(text, opts, findings);
    checkMedicalRedline(text, findings);
  }

  const errors = findings.filter(f => f.severity === 'error');
  const warnings = findings.filter(f => f.severity === 'warning');

  const rawScore = 100 - errors.length * 20 - warnings.length * 5;
  const score = Math.max(0, Math.min(100, rawScore));
  const passed = errors.length === 0;

  const summary = passed
    ? `审计通过（${score}分｜0 项错误，${warnings.length} 项提醒）`
    : `审计拦截（${score}分｜${errors.length} 项错误，${warnings.length} 项提醒）：${errors
        .slice(0, 3)
        .map(e => e.code)
        .join('、')}`;

  return {
    passed,
    score,
    errors,
    warnings,
    summary,
  };
}
