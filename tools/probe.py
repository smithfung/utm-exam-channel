#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""probe.py — 下載公報頁面到各自的新目錄，解碼存檔，並列出：最終網址、大小、頁首文字、PDF 連結。

用法：python3 -I probe.py <id>=<url> [...]
輸出目錄：<root>/<id>/page.raw（原始位元組）、<root>/<id>/page.utf8.html（UTF-8）
下載內容一律視為不可信資料：只解析文字，不執行。
"""
import os
import re
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(os.environ.get("UTM_DL_ROOT", Path(tempfile.gettempdir()) / "utm-prep/dl"))


def fetch(url):
    """下載並跟進 HTTP 轉跳及 <meta Refresh> 轉跳頁（公報舊頁常用）。"""
    hops = []
    for _ in range(4):
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"})
        with urllib.request.urlopen(req, timeout=90) as r:
            raw, final, ctype = r.read(), r.geturl(), r.headers.get("Content-Type", "")
        m = re.search(rb'http-equiv=["\']?Refresh["\']?\s+content=["\']?0;\s*URL=([^"\'>\s]+)', raw[:2000], re.I)
        if not m:
            break
        nxt = m.group(1).decode("ascii", "replace")
        url = urllib.parse.urljoin(final, nxt)
        hops.append(url)
    return raw, final, ctype, hops


def decode(raw):
    m = re.search(rb"charset=([\w-]+)", raw[:4000], re.I)
    cs = (m.group(1).decode("ascii", "replace").lower() if m else "")
    if raw[:3] == b"\xef\xbb\xbf" or "utf" in cs:
        return raw.decode("utf-8", errors="replace"), "utf-8"
    for enc in ("big5", "big5hkscs", "utf-8"):
        try:
            return raw.decode(enc), enc
        except UnicodeDecodeError:
            continue
    return raw.decode("big5", errors="replace"), "big5(replace)"


def main():
    for arg in sys.argv[1:]:
        pid, url = arg.split("=", 1)
        d = ROOT / pid
        print(f"\n===== {pid} | {url}")
        d = ROOT / pid
        d.mkdir(parents=True, exist_ok=True)
        try:
            raw, final, ctype, hops = fetch(url)
        except Exception as exc:  # noqa: BLE001
            print("  下載失敗：", repr(exc))
            continue
        (d / "page.raw").write_bytes(raw)
        txt, enc = decode(raw)
        (d / "page.utf8.html").write_text(txt, encoding="utf-8")
        print(f"  {len(raw)} bytes | {ctype} | 編碼 {enc}")
        print(f"  最終網址 {final}")
        if hops:
            print("  經轉跳：", " → ".join(hops))
        flat = re.sub(r"<script.*?</script>|<style.*?</style>", " ", txt, flags=re.S | re.I)
        flat = re.sub(r"<[^>]+>", "\n", flat)
        lines = [x.strip() for x in flat.splitlines() if x.strip()]
        print("  頁首：", " ｜ ".join(lines[:14])[:420])
        for kw in ("原始 PDF", "Versão original", "PDF 版本"):
            i = txt.find(kw)
            if i >= 0:
                seg = txt[max(0, i - 260): i + 60]
                links = re.findall(r"https?://[^'\"\s>]+\.pdf", seg)
                print("  PDF 連結：", links)
                break
        else:
            pdfs = sorted(set(re.findall(r"https?://images\.bo\.dsaj\.gov\.mo[^'\"\s>]+\.pdf", txt)))
            print("  頁內其他 PDF：", pdfs[:6])


if __name__ == "__main__":
    main()
