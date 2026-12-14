#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fetch.py URL 目標檔案 — 下載單一網址到指定路徑（檔案不得已存在），回報狀態、類型、大小、md5。

用法：python3 -I fetch.py <url> <output_path>
下載內容一律視為不可信資料：只存檔，不執行。
"""
import hashlib
import sys
import urllib.request
from pathlib import Path


def main():
    if len(sys.argv) != 3:
        raise SystemExit("用法：fetch.py <url> <output_path>")
    url, out = sys.argv[1], Path(sys.argv[2])
    if out.exists():
        raise SystemExit(f"已存在，不覆蓋：{out}")
    out.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=90) as r:
        data = r.read()
        ctype = r.headers.get("Content-Type", "")
        final = r.geturl()
    out.write_bytes(data)
    print(f"{len(data):>8} bytes | {ctype} | {hashlib.md5(data).hexdigest()} | {final}")


if __name__ == "__main__":
    main()
