#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pdfcheck.py — 官方 PDF 與公報網頁的條號對照：網頁有的每一條，PDF 裡找不找得到；PDF 是不是從文件開頭開始。

用法：python3 -I pdfcheck.py <label> <pdf> <page.utf8.html> [<pdf2> <page2> ...]
只讀文字，不執行任何內容。掃描版（抽不出文字）會標示出來。
"""
import html
import os
import re
import unicodedata
import subprocess
import sys
from pathlib import Path

BIN = Path(os.environ.get("PDFTOOLS_BIN", "/Users/watson/.zcode/preinstalled-tools/production/bin"))   # pdftotext、pdfinfo
CN = "一二三四五六七八九十百零〇"


def cn2int(s):
    d = {"零": 0, "〇": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
    total, num = 0, 0
    for ch in s:
        if ch in d:
            num = d[ch]
        elif ch == "十":
            total, num = total + (num or 1) * 10, 0
        elif ch == "百":
            total, num = total + (num or 1) * 100, 0
    return total + num


def page_articles(path):
    t = unicodedata.normalize("NFKC", Path(path).read_text(encoding="utf-8", errors="replace"))
    t = html.unescape(re.sub(r"<script.*?</script>|<style.*?</style>", " ", t, flags=re.S | re.I))
    flat = [x.strip() for x in re.sub(r"<[^>]+>", "\n", t).splitlines() if x.strip()]
    return sorted({cn2int(m.group(1)) for m in (re.match(r"^第([%s]+)條" % CN, x) for x in flat) if m})


def main():
    args = sys.argv[1:]
    for i in range(0, len(args), 3):
        label, pdf, page = args[i], Path(args[i + 1]), Path(args[i + 2])
        # 公報是中文左欄、葡文右欄：只取左半頁，避免葡文夾在中文段落中間
        info = subprocess.run([str(BIN / "pdfinfo"), str(pdf)], capture_output=True, text=True).stdout
        m = re.search(r"Page size:\s+([\d.]+) x ([\d.]+)", info)
        crop = ["-x", "0", "-y", "0", "-W", str(int(float(m.group(1)) // 2 + 6)), "-H", str(int(float(m.group(2))))] if m else []
        txt = subprocess.run([str(BIN / "pdftotext"), "-layout", *crop, str(pdf), "-"], capture_output=True, text=True).stdout
        flat = re.sub(r"\s+", "", txt)
        pa = page_articles(page)
        if len(flat) < 200:
            print(f"== {label}：掃描版，抽不出文字（{len(flat)} 字），需目視核對")
            continue
        missing = [n for n in pa if f"第{int2cn(n)}條" not in flat] if pa else []
        n_pages = txt.count("\f") + (0 if txt.endswith("\f") else 1)
        pages = txt.split("\f")
        at = lambda key: [i for i, pg in enumerate(pages, 1) if key in re.sub(r"\s+", "", pg)]
        first_lines = [l.strip() for l in txt.split("\f")[0].splitlines() if l.strip()][:4]
        print(f"== {label}：PDF {n_pages} 頁｜網頁條號 {len(pa)} 個（最大 {max(pa) if pa else 0}）｜網頁有而 PDF 找不到的條號：{missing or '無'}")
        print("   PDF 第一頁最前 4 行：", " ｜ ".join(x[:46] for x in first_lines))
        if pa:
            a1 = f"第{int2cn(pa[0])}條"
            print(f"   「{a1}」出現的頁：{at(a1)}｜「第{int2cn(pa[-1])}條」出現的頁：{at(f'第{int2cn(pa[-1])}條')}")


def int2cn(n):
    d = "零一二三四五六七八九"
    if n < 10:
        return d[n]
    if n < 20:
        return "十" + (d[n % 10] if n % 10 else "")
    if n < 100:
        return d[n // 10] + "十" + (d[n % 10] if n % 10 else "")
    r, n = d[n // 100] + "百", n % 100
    if n == 0:
        return r
    if n < 10:
        return r + "零" + d[n]
    return r + d[n // 10] + "十" + (d[n % 10] if n % 10 else "")


if __name__ == "__main__":
    main()
