#!/usr/bin/env python3
"""
统一转译 docs/命理资料/ 下的可读 .pdf / .doc / .docx / 老编码 .txt 为标准 UTF-8 Markdown，
输出至 docs/命理资料/09_统一转译资料库/，同时保留所有原始文件不动。

规则：
1. 跳过 01_你提供的教材/ 中已有手工整理 .md 的重复 PDF/DOC/DOCX。
2. 对 .doc / .docx 调用 libreoffice --headless 转 txt，做段落与控制字符清洗。
3. 对 .pdf 调用 pdftotext 抽字，并用中文有效字质检拦截纯扫描图片版 PDF（绝不注入乱码）。
4. 自动标注来源与权重层级（天纪旧笔记 / 地脉风水 / 古籍补充），并跳过含医疗处方风险的人纪医学文档入检。
5. 生成 docs/命理资料/09_统一转译资料库/转译清单.md 记录全部转译与跳过明细。
"""
import hashlib
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path.cwd()
DOCS_DIR = ROOT / "docs" / "命理资料"
OUT_DIR = DOCS_DIR / "09_统一转译资料库"

SKIP_REL_PREFIXES = (
    "docs/命理资料/01_你提供的教材/",
    "docs/命理资料/04_倪海厦天纪视频精读/",
    "docs/命理资料/06_天纪逐讲原话/",
    "docs/命理资料/07_三家合并精读终版/",
    "docs/命理资料/08_古籍原文与三纪精要/",
    "docs/命理资料/09_统一转译资料库/",
)

NOISE_DIR_PARTS = {"node_modules", ".git", "__pycache__", "data"}


def classify_tier(rel_path: str) -> tuple[str, str]:
    """返回 (子目录名, 来源层级标签)"""
    if "天机道" in rel_path or "天纪" in rel_path or "六神" in rel_path:
        return ("天纪笔记", "天纪旧笔记")
    if "地脉" in rel_path or "地纪" in rel_path or "罗经" in rel_path or "罗盘" in rel_path or "阳宅" in rel_path or "风水" in rel_path or "二十四山" in rel_path or "天门地户" in rel_path or "撼龙" in rel_path:
        return ("地脉风水", "地脉风水补充")
    return ("古籍补充", "旧库古籍参考")


def clean_extracted_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\r", "\n").replace("\x0c", "\n\n")
    # 去掉不可见控制字符（保留 \n 和 \t）
    text = re.sub(r"[\x00-\x08\x0b\x0e-\x1f\x7f]", "", text)
    lines: list[str] = []
    for line in text.split("\n"):
        s = line.strip()
        # 跳过纯页码行，如 "- 12 -"、"第 3 页"、纯数字短行
        if re.fullmatch(r"[-—·\s]*\d{1,4}[-—·\s]*", s):
            continue
        if re.fullmatch(r"第\s*\d{1,4}\s*页(?:\s*/\s*共\s*\d+\s*页)?", s):
            continue
        lines.append(line.rstrip())
    cleaned = "\n".join(lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def inspect_cjk_quality(text: str) -> tuple[bool, int, float, str]:
    """检查抽取文本是否包含有效汉字层，避免把纯扫描 PDF 或乱码塞进知识库"""
    if not text:
        return (False, 0, 0.0, "未抽取到任何文本（纯扫描图片版 PDF 或空文件）")
    non_ws = re.sub(r"\s+", "", text)
    if not non_ws:
        return (False, 0, 0.0, "仅含空白字符")
    cjk_chars = len(re.findall(r"[\u4e00-\u9fff]", non_ws))
    valid_chars = len(
        re.findall(r"[\u4e00-\u9fff0-9A-Za-z，。；：！？、“”‘’（）()《》【】「」·、—\-]", non_ws)
    )
    valid_ratio = valid_chars / max(1, len(non_ws))
    if cjk_chars < 200:
        return (False, cjk_chars, valid_ratio, f"有效汉字仅 {cjk_chars} 字（低于 200 字阈值，疑似扫描版/图集）")
    if valid_ratio < 0.65:
        return (False, cjk_chars, valid_ratio, f"有效字符占比仅 {valid_ratio:.1%}（疑似乱码或编码损坏）")
    return (True, cjk_chars, valid_ratio, "OK")


def extract_pdf_text(abs_path: Path) -> str:
    res = subprocess.run(
        ["pdftotext", "-enc", "UTF-8", "-nopgbrk", str(abs_path), "-"],
        capture_output=True,
        timeout=60,
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.decode("utf-8", errors="replace").strip() or "pdftotext failed")
    return res.stdout.decode("utf-8", errors="replace")


def extract_office_docs_batch(doc_paths: list[Path], tmp_dir: Path) -> dict[Path, Path]:
    """分批调用 libreoffice --headless 转换 .doc/.docx -> .txt，避免单次命令行过长或互相竞争用户配置目录"""
    mapping: dict[Path, Path] = {}
    if not doc_paths:
        return mapping
    profile_dir = tmp_dir / "lo_profile"
    profile_dir.mkdir(parents=True, exist_ok=True)
    out_tmp = tmp_dir / "lo_out"
    out_tmp.mkdir(parents=True, exist_ok=True)

    # 逐个转到独立子目录，防止同名不同路径的文件输出覆盖
    for idx, src in enumerate(doc_paths):
        sub_out = out_tmp / str(idx)
        sub_out.mkdir(parents=True, exist_ok=True)
        cmd = [
            "libreoffice",
            "--headless",
            "--norestore",
            f"-env:UserInstallation=file://{profile_dir}",
            "--convert-to",
            "txt:Text (encoded):UTF8",
            "--outdir",
            str(sub_out),
            str(src),
        ]
        res = subprocess.run(cmd, capture_output=True, timeout=60)
        if res.returncode == 0:
            txts = list(sub_out.glob("*.txt"))
            if txts:
                mapping[src] = txts[0]
    return mapping


def sanitize_stem(stem: str) -> str:
    s = re.sub(r"[\\/:*?\"<>|\s]+", "_", stem).strip("_.")
    return s[:60] or "doc"


def main() -> None:
    if not DOCS_DIR.exists():
        raise SystemExit(f"目录不存在: {DOCS_DIR}")

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    candidates: list[Path] = []
    for root, dirs, files in os.walk(DOCS_DIR):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in NOISE_DIR_PARTS)
        for fname in sorted(files):
            if fname.startswith("."):
                continue
            abs_p = Path(root) / fname
            rel = abs_p.relative_to(ROOT).as_posix()
            if any(rel.startswith(pref) for pref in SKIP_REL_PREFIXES):
                continue
            ext = abs_p.suffix.lower()
            if ext in {".pdf", ".doc", ".docx"}:
                candidates.append(abs_p)

    # 先按同目录去重：已有 .docx/.doc 时跳过同名 .pdf（及“内容相同格式不同”副本）
    docx_stems = {(p.parent, p.stem) for p in candidates if p.suffix.lower() in {".docx", ".doc"}}
    filtered: list[Path] = []
    for abs_p in candidates:
        rel = abs_p.relative_to(ROOT).as_posix()
        stem = abs_p.stem
        # 跳过与 01_你提供的教材 重复的天机道终稿/天机道听课笔记副本
        if "天机道终稿" in stem or "天机道听课笔记" in stem:
            skipped_rows_pre = (rel, abs_p.suffix.lower(), "与 01_你提供的教材 已有 Markdown 重复，跳过")
            filtered.append(("SKIP", abs_p, skipped_rows_pre))  # type: ignore[arg-type]
            continue
        if abs_p.suffix.lower() == ".pdf" and (abs_p.parent, stem) in docx_stems:
            skipped_rows_pre = (rel, ".pdf", "同目录已有 .doc/.docx 版本，保留更干净的文本版")
            filtered.append(("SKIP", abs_p, skipped_rows_pre))  # type: ignore[arg-type]
            continue
        filtered.append(("OK", abs_p, None))  # type: ignore[arg-type]

    active_candidates = [item[1] for item in filtered if item[0] == "OK"]
    office_paths = [p for p in active_candidates if p.suffix.lower() in {".doc", ".docx"}]

    converted_rows: list[dict] = []
    skipped_rows: list[dict] = [
        {"rel": item[2][0], "ext": item[2][1], "reason": item[2][2]}
        for item in filtered
        if item[0] == "SKIP" and item[2] is not None
    ]

    with tempfile.TemporaryDirectory(prefix="ziwei_unify_") as td:
        tmp_dir = Path(td)
        office_map = extract_office_docs_batch(office_paths, tmp_dir)

        for src in active_candidates:
            rel = src.relative_to(ROOT).as_posix()
            ext = src.suffix.lower()
            sub_dir_name, tier_label = classify_tier(rel)

            # 跳过纯医学/针灸/经方风险文档
            if any(bad in rel for bad in ("人纪", "针灸", "经方", "伤寒", "金匮")):
                skipped_rows.append({"rel": rel, "ext": ext, "reason": "涉医疗处方/针灸风险，按红线跳过"})
                continue

            try:
                if ext == ".pdf":
                    raw = extract_pdf_text(src)
                else:
                    txt_path = office_map.get(src)
                    if not txt_path or not txt_path.exists():
                        skipped_rows.append({"rel": rel, "ext": ext, "reason": "LibreOffice 未生成文本输出"})
                        continue
                    raw = txt_path.read_text(encoding="utf-8", errors="replace")

                cleaned = clean_extracted_text(raw)
                ok, cjk_count, ratio, reason = inspect_cjk_quality(cleaned)
                if not ok:
                    skipped_rows.append({"rel": rel, "ext": ext, "reason": reason})
                    continue

                short_hash = hashlib.sha256(rel.encode("utf-8")).hexdigest()[:6]
                out_name = f"{sanitize_stem(src.stem)}_{short_hash}.md"
                out_path = OUT_DIR / sub_dir_name / out_name
                out_path.parent.mkdir(parents=True, exist_ok=True)

                title = src.stem.strip()
                header = (
                    f"# {title}\n\n"
                    f"> 统一转译档｜来源：`{rel}`｜层级：{tier_label}｜有效汉字：{cjk_count}\n\n"
                    "---\n\n"
                )
                out_path.write_text(header + cleaned + "\n", encoding="utf-8")
                converted_rows.append(
                    {
                        "rel": rel,
                        "out": out_path.relative_to(ROOT).as_posix(),
                        "tier": tier_label,
                        "cjk": cjk_count,
                        "bytes": out_path.stat().st_size,
                    }
                )
            except Exception as exc:
                msg = " ".join(str(exc).splitlines())[:220]
                skipped_rows.append({"rel": rel, "ext": ext, "reason": f"转译异常: {msg}"})

    # 写入转译清单
    total_kb = sum(r["bytes"] for r in converted_rows) / 1024
    manifest_lines = [
        "# 统一转译资料库清单",
        "",
        f"- 扫描原件数（`02_旧命理资料库` 等 `.pdf/.doc/.docx`）：**{len(candidates)}** 份",
        f"- 成功转译为标准 UTF-8 Markdown：**{len(converted_rows)}** 份（合计 **{total_kb:.1f} KB**）",
        f"- 安全跳过（扫描版无文字层 / 乱码 / 涉医）：**{len(skipped_rows)}** 份（原件仍保留于附件供人眼查看）",
        "",
        "## 已转译入库",
        "",
        "| 层级 | 源文件 | 输出 Markdown | 汉字数 |",
        "|---|---|---|---:|",
    ]
    for r in converted_rows:
        manifest_lines.append(f"| {r['tier']} | `{r['rel']}` | `{r['out']}` | {r['cjk']} |")

    manifest_lines.extend(
        [
            "",
            "## 已跳过（不污染知识库）",
            "",
            "| 原文件 | 格式 | 跳过原因 |",
            "|---|---|---|",
        ]
    )
    for r in skipped_rows:
        manifest_lines.append(f"| `{r['rel']}` | `{r['ext']}` | {r['reason']} |")

    manifest_path = OUT_DIR / "转译清单.md"
    manifest_path.write_text("\n".join(manifest_lines) + "\n", encoding="utf-8")

    print(
        f"[unify-library] 完成：扫描 {len(candidates)} 份，成功转译 {len(converted_rows)} 份 "
        f"({total_kb / 1024:.2f} MB)，安全跳过 {len(skipped_rows)} 份。"
    )


if __name__ == "__main__":
    main()
