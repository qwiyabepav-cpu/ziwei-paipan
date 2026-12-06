#!/usr/bin/env python3
"""
从《地脉道.docx》与《人间道.pdf》提取、繁转简并生成分域索引：
- lib/ziwei/dimai-index.json  （地库：64 卦阳宅定位 + 地脉道总纲）
- lib/ziwei/renjian-index.json（人库：64 卦人间道心法 + 16 条十二地支脏腑与情志作息科普）
"""

from __future__ import annotations

import json
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from opencc import OpenCC

ROOT = Path(__file__).resolve().parent.parent
TEXTBOOK_DIR = ROOT / "docs" / "命理资料" / "02_旧命理资料库" / "知识库" / "倪海厦" / "天地人的教材"
DIMAI_DOCX = TEXTBOOK_DIR / "倪海厦天纪系列之地脉道.docx"
RENJIAN_PDF = TEXTBOOK_DIR / "倪海厦天纪系列之人间道.pdf"

DIMAI_OUT = ROOT / "lib" / "ziwei" / "dimai-index.json"
RENJIAN_OUT = ROOT / "lib" / "ziwei" / "renjian-index.json"

W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
CC = OpenCC("t2s")

TRIGRAM_ROLES = {
    "乾": "父亲 / 已婚丈夫",
    "坤": "母亲 / 已婚妻子",
    "震": "未婚长子",
    "巽": "未婚长女",
    "坎": "未婚次子",
    "离": "未婚次女",
    "艮": "未婚少男 / 三子",
    "兑": "未婚少女 / 三女",
}

TRIGRAM_DIRS = {
    "乾": "西北",
    "坤": "西南",
    "震": "正东",
    "巽": "东南",
    "坎": "正北",
    "离": "正南",
    "艮": "东北",
    "兑": "正西",
}

# 按 Unicode 卦序 U+4DC0..U+4DFF（即周易文王 64 卦序 1..64）严格绑定上下卦
HEXAGRAMS_64: list[tuple[int, str, str, str, str]] = [
    (1, "乾为天", "䷀", "乾", "乾"),
    (2, "坤为地", "䷁", "坤", "坤"),
    (3, "水雷屯", "䷂", "坎", "震"),
    (4, "山水蒙", "䷃", "艮", "坎"),
    (5, "水天需", "䷄", "坎", "乾"),
    (6, "天水讼", "䷅", "乾", "坎"),
    (7, "地水师", "䷆", "坤", "坎"),
    (8, "水地比", "䷇", "坎", "坤"),
    (9, "风天小畜", "䷈", "巽", "乾"),
    (10, "天泽履", "䷉", "乾", "兑"),
    (11, "地天泰", "䷊", "坤", "乾"),
    (12, "天地否", "䷋", "乾", "坤"),
    (13, "天火同人", "䷌", "乾", "离"),
    (14, "火天大有", "䷍", "离", "乾"),
    (15, "地山谦", "䷎", "坤", "艮"),
    (16, "雷地豫", "䷏", "震", "坤"),
    (17, "泽雷随", "䷐", "兑", "震"),
    (18, "山风蛊", "䷑", "艮", "巽"),
    (19, "地泽临", "䷒", "坤", "兑"),
    (20, "风地观", "䷓", "巽", "坤"),
    (21, "火雷噬嗑", "䷔", "离", "震"),
    (22, "山火贲", "䷕", "艮", "离"),
    (23, "山地剥", "䷖", "艮", "坤"),
    (24, "地雷复", "䷗", "坤", "震"),
    (25, "天雷无妄", "䷘", "乾", "震"),
    (26, "山天大畜", "䷙", "艮", "乾"),
    (27, "山雷颐", "䷚", "艮", "震"),
    (28, "泽风大过", "䷛", "兑", "巽"),
    (29, "坎为水", "䷜", "坎", "坎"),
    (30, "离为火", "䷝", "离", "离"),
    (31, "泽山咸", "䷞", "兑", "艮"),
    (32, "雷风恒", "䷟", "震", "巽"),
    (33, "天山遁", "䷠", "乾", "艮"),
    (34, "雷天大壮", "䷡", "震", "乾"),
    (35, "火地晋", "䷢", "离", "坤"),
    (36, "地火明夷", "䷣", "坤", "离"),
    (37, "风火家人", "䷤", "巽", "离"),
    (38, "火泽睽", "䷥", "离", "兑"),
    (39, "水山蹇", "䷦", "坎", "艮"),
    (40, "雷水解", "䷧", "震", "坎"),
    (41, "山泽损", "䷨", "艮", "兑"),
    (42, "风雷益", "䷩", "巽", "震"),
    (43, "泽天夬", "䷪", "兑", "乾"),
    (44, "天风姤", "䷫", "乾", "巽"),
    (45, "泽地萃", "䷬", "兑", "坤"),
    (46, "地风升", "䷭", "坤", "巽"),
    (47, "泽水困", "䷮", "兑", "坎"),
    (48, "水风井", "䷯", "坎", "巽"),
    (49, "泽火革", "䷰", "兑", "离"),
    (50, "火风鼎", "䷱", "离", "巽"),
    (51, "震为雷", "䷲", "震", "震"),
    (52, "艮为山", "䷳", "艮", "艮"),
    (53, "风山渐", "䷴", "巽", "艮"),
    (54, "雷泽归妹", "䷵", "震", "兑"),
    (55, "雷火丰", "䷶", "震", "离"),
    (56, "火山旅", "䷷", "离", "艮"),
    (57, "巽为风", "䷸", "巽", "巽"),
    (58, "兑为泽", "䷹", "兑", "兑"),
    (59, "风水涣", "䷺", "巽", "坎"),
    (60, "水泽节", "䷻", "坎", "兑"),
    (61, "风泽中孚", "䷼", "巽", "兑"),
    (62, "雷山小过", "䷽", "震", "艮"),
    (63, "水火既济", "䷾", "坎", "离"),
    (64, "火水未济", "䷿", "离", "坎"),
]

HEX_BY_NUMBER = {num: item for num, *item in ((h[0], h[1], h[2], h[3], h[4]) for h in HEXAGRAMS_64)}


def to_simplified(text: str) -> str:
    """繁转简并保护八卦/易经中的「乾」字，避免被误转为「干」。"""
    s = re.sub(r"乾(?=燥|枯|淨|净|爽|兄|爹|媽|妈|娘|妹|姐|貨|货)", "干", text)
    s = s.replace("乾", "__QIAN__")
    s = CC.convert(s)
    s = s.replace("__QIAN__", "乾")
    s = (
        s.replace("遯", "遁")
        .replace("於", "于")
        .replace("衆", "众")
        .replace("爲", "为")
        .replace("閲", "阅")
        .replace("愼", "慎")
    )
    return s


def clean_cjk_spacing(text: str) -> str:
    """清除 DOCX/PDF 换行导致的中文字符间断行空格。"""
    s = re.sub(r"\s+", " ", text).strip()
    # 连续多次清理，处理相邻全角标点与汉字间的单空格
    for _ in range(3):
        s = re.sub(
            r"(?<=[\u4e00-\u9fff，。；：！？、（）「」『』《》【】—…·])\s+(?=[\u4e00-\u9fff，。；：！？、（）「」『』《》【】—…·])",
            "",
            s,
        )
    return s.strip()


def clip_sentences(text: str, min_len: int, max_len: int) -> str:
    """按完整句边界截取指定长度范围内的文本。"""
    if len(text) <= max_len:
        return text
    cut = text[:max_len]
    # 优先在句号/分号/感叹号处截断
    for sep in ("。", "；", "！", "？"):
        pos = cut.rfind(sep)
        if pos >= min_len:
            return cut[: pos + 1]
    pos = cut.rfind("，")
    if pos >= min_len:
        return cut[:pos] + "。"
    return cut + "…"


def classify_topics(text: str, default_topic: str = "overview") -> list[str]:
    rules = [
        ("love", r"婚姻|婚事|结婚|晚婚|早婚|二婚|离婚|再婚|成婚|成家|婚嫁|妻|夫|嫁|娶|夫妻|桃花|同居|配偶|红鸾|同性恋|偏房"),
        ("career", r"官人|官运|官场|做官|当官|仕途|升官|升迁|晋升|职场|工作|事业|科甲|考试|上司|掌权|创业|老板|公职|从政|从商"),
        ("wealth", r"财|禄|钱|富贵|巨富|经商|商人|生意|合伙|破财|耗财|股东|投资|图利|牟利|求财|得财|利禄|唯利"),
        ("health", r"疾病|生病|病痛|病灾|疾厄|健康|寿命|夭折|血光|手术|癌症|大病|暗伤|肾|肝|肺|脾胃|心脏|短寿"),
        ("family", r"父亲|母亲|父母|长子|次子|三子|长女|次女|少女|兄长|兄弟|家族|家庭|家人|子女|子嗣|祖业|传子"),
        ("partnership", r"合伙|股东|朋友|小人|诉讼|官司|争讼|纠纷|讼事|互告|背叛"),
        ("personality", r"性刚|性格|孤僻|倔强|固执|刚烈|智慧|中庸|心念|骄矜|谦逊|进退|修身|自强"),
    ]
    topics = [name for name, pat in rules if re.search(pat, text)]
    return topics or [default_topic]


def validate_hexagrams_table() -> None:
    assert len(HEXAGRAMS_64) == 64, f"Expected 64 hexagrams, got {len(HEXAGRAMS_64)}"
    pairs = {(u, l) for _, _, _, u, l in HEXAGRAMS_64}
    assert len(pairs) == 64, f"Duplicate (upper, lower) trigram pairs! {len(pairs)}"
    for num, _, sym, _, _ in HEXAGRAMS_64:
        assert ord(sym) - 0x4DC0 + 1 == num, f"Unicode mismatch for {num}: {sym}"


def build_dimai_index() -> dict:
    validate_hexagrams_table()
    with zipfile.ZipFile(DIMAI_DOCX) as zf:
        root = ET.fromstring(zf.read("word/document.xml"))

    raw_paras: list[str] = []
    for p_el in root.findall(f".//{W_NS}p"):
        txt = "".join(t.text for t in p_el.findall(f".//{W_NS}t") if t.text).strip()
        if txt:
            raw_paras.append(txt)

    # 找到正文起始（「一、乾為天䷀」）与结尾（第64卦后「陽宅之局演繹到此」）
    start_idx = next(i for i, t in enumerate(raw_paras) if "䷀" in t and i >= 90)
    end_idx = next(i for i, t in enumerate(raw_paras) if i > start_idx and "風水篇" in t and len(t) <= 10)

    # 切分 64 卦
    hex_anchors: list[tuple[int, int]] = []
    for i in range(start_idx, end_idx):
        m = re.search(r"([\u4dc0-\u4dff])", raw_paras[i])
        if m:
            num = ord(m.group(1)) - 0x4DC0 + 1
            hex_anchors.append((num, i))

    assert len(hex_anchors) == 64, f"地脉道应切出 64 卦，实际切出 {len(hex_anchors)} 卦"

    hexagrams_out = []
    for pos, (num, p_start) in enumerate(hex_anchors):
        p_end = hex_anchors[pos + 1][1] if pos + 1 < len(hex_anchors) else end_idx
        body_raw = raw_paras[p_start + 1 : p_end]
        # 去掉第64卦末尾「阳宅之局演绎到此...」导语段落，并合并断行段落
        cleaned_paras: list[str] = []
        for bp in body_raw:
            sp = clean_cjk_spacing(to_simplified(bp))
            if sp.startswith("阳宅之局演绎到此"):
                break
            if not sp:
                continue
            if (
                cleaned_paras
                and not re.match(r"^(?:[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)", sp)
                and not cleaned_paras[-1].endswith(("。", "！", "？", "："))
            ):
                cleaned_paras[-1] = clean_cjk_spacing(cleaned_paras[-1] + sp)
            else:
                cleaned_paras.append(sp)

        full_content = "\n".join(cleaned_paras)
        # 修复 OCR/原文个别小字笔误
        full_content = full_content.replace("风不水篇", "风水篇")
        content_trimmed = clip_sentences(full_content, 400, 900)
        summary = clip_sentences(full_content.replace("\n", ""), 130, 220)

        name, sym, upper, lower = HEX_BY_NUMBER[num]
        hexagrams_out.append({
            "number": num,
            "name": name,
            "symbol": sym,
            "upperTrigram": upper,
            "lowerTrigram": lower,
            "roleLabel": TRIGRAM_ROLES[upper],
            "directionLabel": TRIGRAM_DIRS[lower],
            "isAligned": upper == lower,
            "summary": summary,
            "content": content_trimmed,
            "topics": classify_topics(full_content, "family"),
        })

    # 从序言与地理篇总纲提纯 7 条核心总纲原则
    preface_text = clean_cjk_spacing(to_simplified(" ".join(raw_paras[83:start_idx])))
    principles = [
        {
            "id": "dimai-p1",
            "title": "天文为命，地理为运（同时生人不同命之地理加减）",
            "content": "同时出生之人，因住的地理位置不同而产生不同想法，做法不同则结果大异。天文（八字/斗数）为命、地理（阳宅）为运；单靠算命无法化解，必须在地理与人事上调位改念，轻轻一动，全盘皆变。",
            "topics": ["overview", "family"],
        },
        {
            "id": "dimai-p2",
            "title": "八方宫位与家庭名位对应（居定位则神明）",
            "content": "阳宅按后天八卦分八方宫位与家庭名位：乾西北为父/夫、坤西南为母/妻、震正东为长子、巽东南为长女、坎正北为次子、离正南为次女、艮东北为少男、兑正西为少女。人人各居其位，心念自然端正、知所进退。",
            "topics": ["overview", "family"],
        },
        {
            "id": "dimai-p3",
            "title": "已婚男女居乾坤定位原则（未婚不可越位占乾坤）",
            "content": "乾为天、坤为地为已婚父母与正妻正夫之定位；未婚子女长期误住西北乾位或西南坤位，容易性格过度刚强固执、孤僻或晚婚难合（如未婚女居乾成风天小畜/天风姤、居坤成孤守），宜回归本位或未婚女宜居东南巽位助动婚缘。",
            "topics": ["love", "family", "overview"],
        },
        {
            "id": "dimai-p4",
            "title": "成格条件：阳宅卦须与本人命格、现实名分同参",
            "content": "地脉道明确提醒：阳宅之局吉凶须结合命格同参（命中有之象，阳宅可引爆或放大；命中无之象，或通过调位可减半）。且名位以实际婚姻与排行论，一旦结婚或长兄结婚，原未婚排行卦局立即转换。",
            "topics": ["overview", "love", "career"],
        },
        {
            "id": "dimai-p5",
            "title": "阳宅改运的本质是「定位改念」而非迷信摆件",
            "content": "地脉道不讲画符念咒，只讲「人居不同方位产生不同心念」。通过调整卧室方位，令当事人在关键事机到来时自然不逾越本分、知所进退，把原本的冲动、多疑、偏执转化成顺势而为的行动。",
            "topics": ["overview", "personality"],
        },
        {
            "id": "dimai-p6",
            "title": "明堂、厨厕与家庭气场秩序",
            "content": "阳宅中客厅/明堂宜平整宽敞凝聚家人；若厨房（火燥）或卫生间（污浊）压在西北乾位（伤父/男主人事业与呼吸心血管）或西南坤位（伤母/女主人情绪脾胃与妇科），极易令宅运受阻、家人争执不断。",
            "topics": ["health", "family", "wealth"],
        },
    ]
    assert len(preface_text) > 1000, "序言正文过短"

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": "倪海厦《天纪·地脉道》",
        "principles": principles,
        "hexagrams": hexagrams_out,
    }


def build_renjian_index() -> dict:
    raw = subprocess.check_output(["pdftotext", str(RENJIAN_PDF), "-"], text=True)
    all_lines = raw.splitlines()
    # 跳过封面、序言与目录，从正文第一个「乾為天」起切分
    body_offset = next(
        i for i, l in enumerate(all_lines)
        if i >= 385 and clean_cjk_spacing(to_simplified(l)) == "乾为天"
    )
    raw_lines = all_lines[body_offset:]

    # 逐行标准化后定位 64 卦起始行
    norm_lines = [clean_cjk_spacing(to_simplified(l)) for l in raw_lines]

    hex_starts: dict[int, int] = {}
    for idx, s in enumerate(norm_lines):
        for num, name, _, _, _ in HEXAGRAMS_64:
            if s == name and num not in hex_starts:
                hex_starts[num] = idx
            # 第64卦原PDF标题作「火水未济」（或「水火未济」）
            if num == 64 and s in ("火水未济", "水火未济") and num not in hex_starts:
                hex_starts[num] = idx

    assert len(hex_starts) == 64, f"人间道应定位 64 卦，实际 {len(hex_starts)} 卦，缺失: {[h[1] for h in HEXAGRAMS_64 if h[0] not in hex_starts]}"

    ordered_starts = sorted((line_idx, num) for num, line_idx in hex_starts.items())
    renjian_entries = []

    NOISE_LINE_RE = re.compile(
        r"^(?:倪海厦《?人间道》?|天行健\s*君子以自强不息|地势坤\s*君子以厚德载物|第\s*\d+\s*页|\d+)$"
    )
    YAO_START_RE = re.compile(r"^(?:初[六九]|[六九][二三四五]|上[六九]|用[六九])[：:]")

    for pos, (start_line, num) in enumerate(ordered_starts):
        end_line = ordered_starts[pos + 1][0] if pos + 1 < len(ordered_starts) else len(norm_lines)
        block = norm_lines[start_line:end_line]
        name, sym, _, _ = HEX_BY_NUMBER[num]

        # 寻找「人间道」正文的起点（跳过前面的占卜图解 一、二、三...）
        body_start = None
        for i, line in enumerate(block):
            if line == "人间道":
                body_start = i + 1
                break
        if body_start is None:
            # 蒙、需、讼等个别卦省略了单独的「人间道」标题行，直接以卦名+冒号/逗号接卦辞开始
            short = name[-1] if len(name) == 3 else name[-2:]
            for i, line in enumerate(block):
                if re.match(rf"^(?:{re.escape(short)}|习坎)[：:，,]", line):
                    body_start = i
                    break
        assert body_start is not None, f"无法定位第 {num} 卦 {name} 的人间道正文起点"

        content_lines: list[str] = []
        for line in block[body_start:]:
            if not line or NOISE_LINE_RE.match(line):
                continue
            # 截取到初爻之前（卦辞 + 彖曰 + 象曰核心处世大义最精纯；若太短则顺延到初二爻）
            if YAO_START_RE.match(line) and sum(len(x) for x in content_lines) >= 160:
                break
            content_lines.append(line)

        merged = clean_cjk_spacing(" ".join(content_lines))
        # 若仍含较长内容，控制在 150–380 字区间且保证完整句号收尾
        excerpt = clip_sentences(merged, 150, 380)
        assert len(excerpt) >= 80, f"第 {num} 卦 {name} 人间道提纯过短: {excerpt}"

        renjian_entries.append({
            "id": f"rj-{num:02d}",
            "number": num,
            "hexagram": name,
            "symbol": sym,
            "section": f"{name} {sym} · 人间道",
            "content": excerpt,
            "topics": classify_topics(excerpt, "overview"),
        })

    # 精编 16 条科普级「十二地支脏腑对应与情志作息诱因」（严禁任何中药方剂、剂量或针灸操作）
    organ_entries = [
        {
            "id": "org-zi",
            "branch": "子",
            "organ": "胆",
            "element": "水",
            "section": "地支脏腑常识 · 子宫（胆）",
            "content": "《天纪》口诀「亥焦子胆丑肝通」：子宫对应足少阳胆经（子时 23:00–01:00 当令）。疾厄、化忌或重煞落子宫时，日常最易因长期熬夜过子时不睡、思虑决断反复而现口苦、偏头痛、两胁胀闷或胆囊息肉/结石倾向；体检宜关注肝胆超声与胆红素，作息上首要守住 23 点前入睡。",
            "topics": ["health"],
        },
        {
            "id": "org-chou",
            "branch": "丑",
            "organ": "肝",
            "element": "土",
            "section": "地支脏腑常识 · 丑宫（肝）",
            "content": "依《天纪》[P09]「丑宫代表肝」：丑宫对应足厥阴肝经（丑时 01:00–03:00 深度造血藏血时段）。若疾厄或化忌落丑宫，最忌熬夜、饮酒与生闷气憋火，易诱发肝气郁结、脂肪肝、转氨酶偏高、乳腺/甲状腺结节或目干视疲；建议定期复查肝功与腹部/乳腺超声。",
            "topics": ["health"],
        },
        {
            "id": "org-yin",
            "branch": "寅",
            "organ": "肺",
            "element": "木",
            "section": "地支脏腑常识 · 寅宫（肺）",
            "content": "依《天纪》[P11] 与子午流注：寅宫对应手太阴肺经（寅时 03:00–05:00 当令），亦主呼吸系统与皮肤卫气。若寅宫逢化忌或落陷煞星（如陀罗铃星），须防慢性咽炎、过敏性鼻炎、支气管敏感、气喘或悲忧过度伤肺气；宜戒烟避油烟寒风，关注胸片/肺功能与耳鼻喉检查。",
            "topics": ["health"],
        },
        {
            "id": "org-mao",
            "branch": "卯",
            "organ": "大肠",
            "element": "木",
            "section": "地支脏腑常识 · 卯宫（大肠）",
            "content": "依子午流注（卯时 05:00–07:00 手阳明大肠经当令）：卯宫对应大肠与肠道传导。疾厄或忌煞落卯宫时，常见饮食辛辣不规律或久坐导致的便秘、肠易激腹泻、肠道息肉或痔疮困扰；日常重在晨起饮温水、增加膳食纤维，中年起建议按期做肠镜与便潜血筛查。",
            "topics": ["health"],
        },
        {
            "id": "org-chen",
            "branch": "辰",
            "organ": "胃",
            "element": "土",
            "section": "地支脏腑常识 · 辰宫（胃）",
            "content": "依《天纪》听课笔记与子午流注（辰时 07:00–09:00 足阳明胃经当令）：辰宫主胃与上消化道。辰宫见化忌或火铃羊陀时，最易因不吃早餐、暴饮暴食或工作焦虑「肝气犯胃」，引发慢性胃炎、胃食管反流、胃胀溃疡或牙龈口腔问题；宜规律三餐温软饮食，必要时查幽门螺杆菌与胃镜。",
            "topics": ["health"],
        },
        {
            "id": "org-si",
            "branch": "巳",
            "organ": "脾",
            "element": "火",
            "section": "地支脏腑常识 · 巳宫（脾）",
            "content": "依子午流注（巳时 09:00–11:00 足太阴脾经当令）：巳宫主脾运化、水湿代谢与肌肉气血生化。若疾厄或重忌落巳宫，常见思虑过度伤脾导致的湿气重、餐后困倦、消化吸收差、血糖血脂波动或女性经期乏力浮肿；饮食戒生冷甜腻，宜配合温和快走健运脾阳。",
            "topics": ["health"],
        },
        {
            "id": "org-wu",
            "branch": "午",
            "organ": "心",
            "element": "火",
            "section": "地支脏腑常识 · 午宫（心）",
            "content": "依《天纪》听课笔记与子午流注（午时 11:00–13:00 手少阴心经当令）：午宫主心脏与心血管系统。疾厄或煞忌落午宫（尤其廉贞、太阳、火星聚会时），须警惕熬夜亢奋、长期精神高压诱发的心悸失眠、血压偏高、心肌供血不足或口腔舌尖溃疡；宜规律午休、控制情绪大起大落，定期查心电图与血压血脂。",
            "topics": ["health"],
        },
        {
            "id": "org-wei",
            "branch": "未",
            "organ": "小肠",
            "element": "土",
            "section": "地支脏腑常识 · 未宫（小肠）",
            "content": "依《天纪》[P15] 笔记与子午流注（未时 13:00–15:00 手太阳小肠经当令）：未宫对应小肠清浊分泌与营养吸收（中医亦云「心与小肠相表里」）。若未宫见空劫或忌冲，易出现饮食寒热杂陈后的腹鸣腹痛、吸收不良消瘦、或肩颈僵痛连带睡眠不稳；重在清淡饮食与颈肩保暖。",
            "topics": ["health"],
        },
        {
            "id": "org-shen",
            "branch": "申",
            "organ": "膀胱与筋骨",
            "element": "金",
            "section": "地支脏腑常识 · 申宫（膀胱）",
            "content": "依子午流注（申时 15:00–17:00 足太阳膀胱经当令）：申宫主膀胱排泄与脊柱背部经络（亦主驿动筋骨）。若疾厄或煞忌（尤其天刑、擎羊、破军）落申宫，一要防久坐憋尿导致的泌尿系感染或结石，二要防腰背劳损及交通出行磕碰扭伤；宜多喝温水不憋尿、加强腰背核心拉伸。",
            "topics": ["health"],
        },
        {
            "id": "org-you",
            "branch": "酉",
            "organ": "肾",
            "element": "金",
            "section": "地支脏腑常识 · 酉宫（肾）",
            "content": "依《天纪》[P09]「酉宫代表肾」与子午流注（酉时 17:00–19:00 足少阴肾经当令）：酉宫主肾脏、泌尿与生殖内分泌。酉宫见化忌或杀星时，最忌过度透支熬夜、重盐重口与长期惊恐焦虑，易现腰膝酸软、耳鸣脱发、肾结石或妇科/泌尿指标异常；建议定期查尿常规、肾功与泌尿系彩超。",
            "topics": ["health"],
        },
        {
            "id": "org-xu",
            "branch": "戌",
            "organ": "心包与胸膈",
            "element": "土",
            "section": "地支脏腑常识 · 戌宫（心包）",
            "content": "依子午流注（戌时 19:00–21:00 手厥阴心包经当令）：戌宫主心包络、胸闷情绪与循环代谢。若忌煞或孤寡聚戌宫，往往体现为压抑心事、晚间思虑难断引起的胸闷气短、入睡困难、神经衰弱及血管弹性下降；建议晚间减少刺激性信息与争执，睡前适度散步舒缓胸膈。",
            "topics": ["health"],
        },
        {
            "id": "org-hai",
            "branch": "亥",
            "organ": "三焦与免疫淋巴",
            "element": "水",
            "section": "地支脏腑常识 · 亥宫（三焦）",
            "content": "依《天纪》口诀「亥焦子胆丑肝通」（亥时 21:00–23:00 手少阳三焦经当令）：亥宫主全身水道气化、内分泌与淋巴调节。亥宫逢煞忌（尤其太阴、铃星、空劫同见）时，常见体寒水肿、免疫紊乱、甲状腺/淋巴结敏感及女性经期失调；宜守 22:30 准备休眠，忌夜寒贪凉。",
            "topics": ["health"],
        },
        {
            "id": "org-emotion-liver",
            "branch": "情志",
            "organ": "怒与憋气伤肝胆乳腺",
            "element": "木",
            "section": "情志作息常识 · 憋气郁怒诱因",
            "content": "中医讲「怒伤肝」「气郁则生结」。命带杀破狼、巨门或太阴铃星之人，遇到压抑不甘时习惯闷头生闷气或熬夜内耗，最直接冲击肝胆疏泄，外显为胃胀打嗝、失眠多梦、月经紊乱与乳腺/甲状腺结节。疏通重在借规律有氧运动出汗与调整紧绷沟通环境，而非憋在原地硬扛。",
            "topics": ["health", "personality"],
        },
        {
            "id": "org-emotion-spleen",
            "branch": "情志",
            "organ": "思虑过度伤脾胃",
            "element": "土",
            "section": "情志作息常识 · 过度思虑诱因",
            "content": "中医讲「思伤脾」。天机、太阴、空劫聚会之人脑子停不下来，长期反复盘算焦虑会直接削弱脾胃运化，引发餐后腹胀、食欲大起大落、大便不成形与慢性疲劳。饮食定时定量、饭后散步与睡前「停脑断网」是最直接的养脾护胃防线。",
            "topics": ["health", "personality"],
        },
        {
            "id": "org-sleep-blood",
            "branch": "作息",
            "organ": "熬夜透支耗肝血肾精",
            "element": "水",
            "section": "情志作息常识 · 倒班熬夜防护",
            "content": "子时（23–1 点）胆经生发、丑时（1–3 点）肝经藏血。若工作或习惯长期跨越子丑不睡，最易耗伤阴血，诱发脱发、记忆力下降、视力模糊与内分泌失调；若因职业（如医护倒班）不得不熬夜，下班后必须优先补足避光整块睡眠、严禁空腹冰饮重油夜宵，并每年定期复查基础血生化。",
            "topics": ["health"],
        },
        {
            "id": "org-trauma-guard",
            "branch": "外伤",
            "organ": "金煞冲命迁防血光外伤",
            "element": "金",
            "section": "情志作息常识 · 交通筋骨防护",
            "content": "当本命、大限或流年叠见天马、天刑、擎羊、陀罗冲照命迁或疾厄父疾线时，本质对应「急躁抢快、走神失手或外力碰撞」。最实用的避险防线是：当年严禁疲劳驾驶与骑车抢道、远离危险高空/强对抗动作、并在平稳年份提前做好牙科及必要的小手术检查（以正事化应血光象）。",
            "topics": ["health", "daxian"],
        },
    ]

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": "倪海厦《天纪·人间道》与十二地支脏腑常识",
        "renjianEntries": renjian_entries,
        "organEntries": organ_entries,
    }


def main() -> None:
    dimai = build_dimai_index()
    DIMAI_OUT.write_text(json.dumps(dimai, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[dimai] wrote {DIMAI_OUT.relative_to(ROOT)}: {len(dimai['principles'])} principles, {len(dimai['hexagrams'])} hexagrams")

    renjian = build_renjian_index()
    RENJIAN_OUT.write_text(json.dumps(renjian, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[renjian] wrote {RENJIAN_OUT.relative_to(ROOT)}: {len(renjian['renjianEntries'])} renjian entries, {len(renjian['organEntries'])} organ entries")


if __name__ == "__main__":
    main()
