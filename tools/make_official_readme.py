#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""make_official_readme.py — 為「exports/考場文本-官方網站版/」產生 說明.md：逐項列出 14 個考試範圍用哪一份、頁數、有沒有編者註。

用法：python3 -I make_official_readme.py <資料夾> <poppler 工具目錄>
只讀取 PDF 的頁數和文字（pdfinfo、pdftotext），不改動任何 PDF。
"""
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(sys.argv[1])
BIN = Path(sys.argv[2])
A = "A-官方PDF（公報原始PDF）"
B = "B-官方網頁列印（公報列印模式，內容未改動）"
C = "C-官方PDF（原文及其修改法律；官方PDF不是現行文本的幾部）"
# (範圍, 法規, 官方PDF是否現行, 建議, 備註)
ITEMS = [
    ("14.1", "中華人民共和國憲法", "公報頁不提供 PDF", "B", "公報頁是 1982 年原文加 1988、1993、1999、2004、2018 年五次修正案，沒有整合；頁面沒有編者註"),
    ("14.2", "中華人民共和國澳門特別行政區基本法", "公報頁不提供 PDF", "B", "頁面有公報的星號註（附件一、二的修正案、附件三的法律），見下表的數目"),
    ("14.3", "行政程序法典（第 57/99/M 號法令核准）", "否：1999 年文本", "B 或 C", "公報的整合頁已加入其後的修改和第 27/2024 號法律的適應化處理"),
    ("14.4", "高等教育制度（現行第 10/2017 號法律）", "否：經第 2/2022 號法律修改", "B 或 C", "通告寫明「現行」，所以要用加入修改後的文本"),
    ("14.5", "高等教育規章（第 18/2018 號行政法規）", "是", "A", ""),
    ("14.6", "澳門旅遊大學法律制度（第 4/2024 號法律）", "是", "A", ""),
    ("14.7", "澳門旅遊大學章程（第 11/2024 號行政法規）", "是", "A", ""),
    ("14.8", "澳門旅遊大學人員通則（第 207/2026 號行政長官批示核准）", "是", "A", "表一至表九在官方 PDF 裡（公報網頁的表格是圖片）"),
    ("14.9", "公共採購法（第 10/2025 號法律）", "是", "A", ""),
    ("14.10", "公共採購法施行細則（第 19/2026 號行政法規）", "是", "A", ""),
    ("14.11", "現行《澳門公共行政工作人員通則》", "重新公布本差第 92 條", "A（a＋b 兩份）", "重新公布本的第 92 條是舊文本，其後經第 9/2026 號法律修改；兩份要一起帶"),
    ("14.12", "現行《公務人員職程制度》（第 14/2009 號法律）", "否：經四次修改", "B 或 C", "通告寫明「現行」"),
    ("14.13", "公共行政工作人員的工作表現評核一般制度（第 31/2004 號行政法規）", "是", "A", ""),
    ("14.14", "公共行政工作人員工作表現評核原則（第 8/2004 號法律）", "是", "A", ""),
]


def run(tool, args):
    return subprocess.run([str(BIN / tool)] + args, capture_output=True, text=True, errors="replace").stdout


def pages(pdf):
    m = re.search(r"^Pages:\s+(\d+)", run("pdfinfo", [str(pdf)]), re.M)
    return int(m.group(1)) if m else 0


def notes(pdf):
    t = run("pdftotext", [str(pdf), "-"])
    return {"已更改": t.count("已更改"), "已廢止": t.count("已廢止"), "不生效": t.count("不生效"), "［廢止］": t.count("［廢止］"), "星號": t.count("*")}


def files(folder):
    d = ROOT / folder
    return sorted(p for p in d.glob("*.pdf")) if d.is_dir() else []


def num(name):
    """檔名開頭的範圍編號 → (14, 項)：14.05、14.11a、14.4-修改法律 都可以。"""
    m = re.match(r"(\d+)\.(\d+)", name)
    return (int(m.group(1)), int(m.group(2))) if m else None


def suffix(name):
    m = re.match(r"\d+\.\d+([a-z]?)", name)
    return m.group(1) if m else ""


def main():
    out = []
    w = out.append
    w("# 考場文本（官方網站版）")
    w("")
    w("整理日 %s。三個資料夾的檔案都來自澳門特別行政區公報網站（bo.dsaj.gov.mo），內容沒有改動：" % date.today().isoformat())
    w("")
    w("| 資料夾 | 是甚麼 | 特點 |")
    w("|---|---|---|")
    w("| **A** | 公報的「《公報》原始 PDF 版本」，直接下載（md5 跟 `sources/MANIFEST.md5` 相同） | 官方發佈的檔案，沒有任何編者註；中葡對照、排在同一頁，紙張多用一倍 |")
    w("| **B** | 公報網頁的「列印模式」頁面，用瀏覽器原樣列印成 PDF（沒有改動內容或樣式） | 只有中文，頁數約是 A 的一半；法規其後有修改的，頁面帶公報的編者註（「* 已更改——請查閱：……」「已廢止」「不生效」等） |")
    w("| **C** | 官方 PDF：原文＋其後的修改法律 | 沒有編者註，但一條現行條文要對照幾份文件才看得到，翻查慢 |")
    w("")
    w("## 逐項：用哪一份")
    w("")
    w("| 範圍 | 法規 | 官方 PDF 是否現行 | 建議 | A 的頁數 | B 的頁數 | B 裏的編者註 |")
    w("|---|---|---|---|---|---|---|")
    a_files, b_files = files(A), files(B)
    for no, title, cur, rec, _ in ITEMS:
        key = tuple(int(x) for x in no.split("."))
        a = [p for p in a_files if num(p.name) == key]
        b = [p for p in b_files if num(p.name) == key]
        a_pages = "、".join("%s（%d 頁）" % (suffix(p.name) or "本文", pages(p)) for p in a) or "—"
        b_pages = "、".join("%d 頁" % pages(p) for p in b) or "—"
        b_notes = ""
        if b:
            n = notes(b[0])
            n = {k: v for k, v in n.items() if v}
            b_notes = "、".join("%s %d" % (k, v) for k, v in n.items()) or "沒有"
        w("| %s | %s | %s | **%s** | %s | %s | %s |" % (no, title, cur, rec, a_pages, b_pages, b_notes))
    w("")
    w("## 怎樣印")
    w("")
    w("- A4、雙面列印。A 的每一頁左邊中文、右邊葡文，不能只印中文的那一半；想省紙，在列印對話框選「每張 2 頁」。")
    w("- B 是 A4 直向、只有中文；頂部有公報網頁自己的連結文字（「目錄」「條文目錄」等），是網頁原本的樣子。")
    w("- B 的頁數是 %d 頁，A 連同通則的兩份共 %d 頁。" % (sum(pages(p) for p in b_files), sum(pages(p) for p in a_files)))
    w("")
    w("## 要先確認的事")
    w("")
    w("開考通告和《准考人應考須知》的規定：只可查閱考試範圍內、紙本的法例文本；除原文外，不得有另外的文字或非文字的標註，或附有任何註釋。")
    w("")
    w("- **A 最穩妥**：官方 PDF 沒有任何標註。")
    w("- **B 的編者註**是印務局加在整合網頁上的，不是法律條文本身。監考人員會不會把它當作「註釋」，通告和須知都沒有寫明——**請先向大學行政及財政輔助處確認**（電話 2856 1252）。不接受的話，這幾部改用 C。")
    w("- **憲法**：公報頁是未整合的文本；中國人大網的整合文本是簡體字。用哪一種也一併確認。")
    w("- **通則**：用 A 的話，14.11a 和 14.11b 兩份要一起帶。")
    w("")
    w("## 檔案清單")
    w("")
    for folder, desc in ((A, "A：公報原始 PDF"), (B, "B：公報網頁列印"), (C, "C：原文及修改法律的官方 PDF")):
        fs = files(folder)
        if not fs:
            continue
        w("### %s" % desc)
        w("")
        for p in fs:
            w("- `%s`（%d 頁）" % (p.name, pages(p)))
        w("")
        if folder == C and len(fs) < 7:
            w("**C 還未齊全**：第 12/2015、4/2017、2/2021、1/2023 號法律，第 27/2024 號法律和第 110/99/M 號法令的官方 PDF 還沒有下載（整理時公報的檔案伺服器不穩定）。齊全之前，14.3 和 14.12 只能用 B。")
            w("")
    (ROOT / "說明.md").write_text("\n".join(out), encoding="utf-8")
    print("寫了", ROOT / "說明.md", "（%d 行）" % len(out))


if __name__ == "__main__":
    main()
