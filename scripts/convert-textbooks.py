#!/usr/bin/env python3
"""
将 docs/命理资料/01_你提供的教材/ 中的《天机道终稿》.docx 与《天机道听课笔记》.pdf
提取并整理为结构清晰的 Markdown 参考文件（仅供查阅，不直接混入紫微 AI 检索库）。
"""

from __future__ import annotations

import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXTBOOK_DIR = ROOT / "docs" / "命理资料" / "01_你提供的教材"

DOCX_PATH = TEXTBOOK_DIR / "倪海厦-天纪-天机道终稿(20100907非打印第一版）简体.docx"
DOCX_OUT = TEXTBOOK_DIR / "倪海厦-天纪-天机道终稿-简体.md"

PDF_PATH = TEXTBOOK_DIR / "倪海厦-天纪-天机道-听课笔记，精彩绝伦.pdf"
PDF_OUT = TEXTBOOK_DIR / "倪海厦-天纪-天机道-听课笔记.md"

W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

CN_NUM_MAJOR = "壹贰叁肆伍陆柒捌玖拾"
CN_NUM_MINOR = "一二三四五六七八九十百"


def extract_para_text(elem: ET.Element) -> str:
    parts: list[str] = []
    for node in elem.iter():
        if node.tag == f"{W_NS}t" and node.text:
            parts.append(node.text)
        elif node.tag in (f"{W_NS}tab", f"{W_NS}br"):
            parts.append(" ")
    return re.sub(r"[ \t\u3000]+", " ", "".join(parts)).strip()


def format_docx_heading(text: str) -> str:
    # 跳过纯目录页码行（如 "壹、天 机 道1"）
    if re.match(rf"^[{CN_NUM_MAJOR}]、.+\d+$", text) or re.match(r"^[一二三四五六七八九十]+、.+\d+$", text):
        return f"- {text}"
    if re.match(rf"^[{CN_NUM_MAJOR}]、", text) and len(text) <= 40:
        return f"## {text}"
    if re.match(rf"^[{CN_NUM_MINOR}]+、", text) and len(text) <= 40 and "：" not in text[-1:]:
        return f"### {text}"
    if re.match(rf"^\([{CN_NUM_MINOR}]+\)", text) and len(text) <= 36:
        return f"#### {text}"
    if text in ("徐序", "郭序", "自序", "目录"):
        return f"## {text}"
    return text


def table_to_markdown(tbl: ET.Element) -> list[str]:
    rows: list[list[str]] = []
    for tr in tbl.findall(f"./{W_NS}tr"):
        cells: list[str] = []
        for tc in tr.findall(f"./{W_NS}tc"):
            cell_paras = [extract_para_text(p) for p in tc.findall(f".//{W_NS}p")]
            cell_text = " / ".join(c for c in cell_paras if c)
            cell_text = cell_text.replace("|", "\\|")
            cells.append(cell_text)
        if any(cells):
            rows.append(cells)

    if not rows:
        return []
    width = max(len(r) for r in rows)
    normalized = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(normalized[0]) + " |", "| " + " | ".join(["---"] * width) + " |"]
    for r in normalized[1:]:
        lines.append("| " + " | ".join(r) + " |")
    return lines


def convert_docx() -> None:
    if not DOCX_PATH.exists():
        raise FileNotFoundError(f"找不到文件: {DOCX_PATH}")

    with zipfile.ZipFile(DOCX_PATH) as zf:
        root = ET.fromstring(zf.read("word/document.xml"))

    body = root.find(f"{W_NS}body")
    if body is None:
        raise RuntimeError("docx 缺少 w:body")

    out_lines: list[str] = [
        "# 倪海厦《天纪·天机道》终稿（简体整理版）",
        "",
        f"> 提取自 `{DOCX_PATH.name}`，仅供个人阅读与核查对照使用。",
        "",
    ]

    for child in body:
        tag = child.tag
        if tag == f"{W_NS}p":
            txt = extract_para_text(child)
            if txt:
                out_lines.append(format_docx_heading(txt))
                out_lines.append("")
        elif tag == f"{W_NS}tbl":
            tbl_lines = table_to_markdown(child)
            if tbl_lines:
                out_lines.extend(tbl_lines)
                out_lines.append("")
        elif tag == f"{W_NS}sdt":
            # 目录等结构化文档块，按条目提炼
            for p in child.findall(f".//{W_NS}p"):
                txt = extract_para_text(p)
                if txt:
                    out_lines.append(format_docx_heading(txt))
                    out_lines.append("")

    content = re.sub(r"\n{3,}", "\n\n", "\n".join(out_lines)).strip() + "\n"
    DOCX_OUT.write_text(content, encoding="utf-8")
    print(f"[DOCX -> MD] {DOCX_OUT.relative_to(ROOT)} ({len(content)} chars)")


def convert_pdf() -> None:
    if not PDF_PATH.exists():
        raise FileNotFoundError(f"找不到文件: {PDF_PATH}")

    raw = subprocess.check_output(["pdftotext", str(PDF_PATH), "-"], text=True, encoding="utf-8")
    raw = raw.replace("\f", "\n\n")

    out_lines: list[str] = [
        "# 倪海厦《天纪·天机道》听课笔记（整理版）",
        "",
        f"> 提取自 `{PDF_PATH.name}`，仅作格式清洗与分段，仅供个人查阅。",
        "",
    ]

    pending_bullet = False
    para_buf: list[str] = []

    def flush_buf() -> None:
        nonlocal pending_bullet
        if not para_buf:
            return
        merged = ""
        for piece in para_buf:
            if not merged:
                merged = piece
            elif re.match(r"^[A-Za-z0-9]", piece) and re.search(r"[A-Za-z0-9]$", merged):
                merged += " " + piece
            else:
                merged += piece
        if pending_bullet:
            out_lines.append(f"- {merged}")
            pending_bullet = False
        else:
            out_lines.append(merged)
        out_lines.append("")
        para_buf.clear()

    for raw_line in raw.splitlines():
        line = re.sub(r"\s+", " ", raw_line).strip()
        if not line:
            flush_buf()
            continue

        if re.match(r"^《天纪》", line):
            flush_buf()
            pending_bullet = False
            out_lines.append(f"## {line}")
            out_lines.append("")
            continue

        if line in ("", "•", ""):
            flush_buf()
            pending_bullet = True
            continue

        if line.startswith(("", "•", "")):
            flush_buf()
            pending_bullet = True
            rest = line.lstrip("• ").strip()
            if rest:
                para_buf.append(rest)
            continue

        para_buf.append(line)

    flush_buf()
    content = re.sub(r"\n{3,}", "\n\n", "\n".join(out_lines)).strip() + "\n"
    PDF_OUT.write_text(content, encoding="utf-8")
    print(f"[PDF  -> MD] {PDF_OUT.relative_to(ROOT)} ({len(content)} chars)")


if __name__ == "__main__":
    convert_docx()
    convert_pdf()
