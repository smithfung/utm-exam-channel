#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""inspect.py — 概覽一個已下載的公報頁面：頁首註記、PDF 連結、相關法規連結、章節、條數、結尾。

用法：python3 -I inspect.py <page.utf8.html> [最多顯示的章數]
只讀文字，不執行任何內容。
"""
import html
import re
import sys
from pathlib import Path


def main():
    path = Path(sys.argv[1])
    max_ch = int(sys.argv[2]) if len(sys.argv) > 2 else 60
    t = path.read_text(encoding="utf-8", errors="replace")
    t = html.unescape(t)
    flat = re.sub(r"<script.*?</script>|<style.*?</style>", " ", t, flags=re.S | re.I)
    flat = re.sub(r"<[^>]+>", "\n", flat)
    lines = [x.strip() for x in flat.splitlines() if x.strip()]

    print(f"## {path.name}  行數 {len(lines)}")
    print("### 頁首")
    print(" ｜ ".join(lines[:36])[:1500])

    print("### PDF 連結")
    pdfs = sorted(set(re.findall(r"(?:https?://[^'\"\s>]+)?/?[\w./-]+\.pdf", t)))
    print("  ", pdfs or "（沒有）")

    print("### 頁首相關連結")
    seen = set()
    for href, body in re.findall(r"<a[^>]*href=['\"]([^'\"]+)['\"][^>]*>(.*?)</a>", t, flags=re.S | re.I):
        label = re.sub(r"<[^>]+>|\s+", " ", body).strip()
        if (href, label) in seen or not label:
            continue
        seen.add((href, label))
        if re.search(r"修改|廢止|適應|處理前|原始|LegisMac|更正|替代|Revog|Alter|Vers", label, re.I):
            print("  ", href, "|", label[:90])

    chs = [x for x in lines if re.match(r"^第[一二三四五六七八九十百零〇]+(章|部分|編|卷|標|節).{0,30}$", x)]
    arts = [x for x in lines if re.match(r"^第[一二三四五六七八九十百零〇]+條$", x)]
    print(f"### 章節標題（{len(chs)}）")
    for x in chs[:max_ch]:
        print("  ", x)
    print(f"### 「第X條」獨立成行的數目：{len(arts)}；首尾：{arts[:1]} … {arts[-1:]}")
    print("### 結尾")
    print(" ｜ ".join(lines[-16:])[:900])


if __name__ == "__main__":
    main()
