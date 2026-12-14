#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""make_print.py — 把官方頁面的正文（公報「列印模式」頁或指定標記之間）轉成列印用 PDF，並逐行核對。

用法（在專案根目錄）：python3 -I tools/make_print.py tools/print-jobs.json sources/pdf-from-web [--html-only | --verify-only]
      --verify-only  不重新產生 PDF，只核對 out_dir 內已有的 PDF
jobs.json：[{id, title, src, mode, start, end, strip_tail}, ...]；src 可用專案相對路徑
  mode "printer"  公報「列印模式」頁：取 <body> 內容，去掉「葡文版本」連結
  mode "markers"  取 start 正則到 end 正則（選填）之間的內容
  images {"<圖片網址>": "<本地檔>"}  這些圖片保留並內嵌（公式等正文內容）；其餘圖片一律移除

原則：只輸出官方頁面上的文字，不加任何自撰內容；移除 script、樣式連結、圖片及事件屬性。
每份輸出兩個 PDF：<id>.pdf（無頁碼）及 <id>-頁碼.pdf（頁腳只有頁碼）。
核對見 verify()：「被隔開的行」不是缺失，但要抽頁目視覆核。
"""
import base64
import html
import json
import os
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent            # 專案根目錄（tools/ 的上一層）
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
BIN = Path(os.environ.get("PDFTOOLS_BIN", "/Users/watson/.zcode/preinstalled-tools/production/bin"))   # pdftotext、pdfinfo
PROFILE = Path(tempfile.gettempdir()) / "utm-prep-chrome-profile"

CSS = """
@page { size: A4; margin: 16mm 15mm; }
@page { @bottom-center { content: counter(page); font-size: 9pt; color: #777; } }
html, body { font-family: "LiSong Pro", "Songti SC", "Songti TC", "STFangsong", "Hiragino Mincho ProN", "PingFang TC", "PingFang SC", "Heiti TC", serif;
             font-size: 10.5pt; line-height: 1.55; color: #000; }
body { margin: 0; }
font { font-size: inherit; }
h1 { font-size: 17pt; text-align: center; margin: 0 0 8pt; }
h2 { font-size: 14pt; text-align: center; margin: 14pt 0 6pt; }
h3, h4 { font-size: 12pt; text-align: center; margin: 10pt 0 4pt; }
p { margin: 0 0 3pt; text-align: justify; }
li { margin: 0; }
dl, dd, dt { margin: 0 0 2pt; }
table { border-collapse: collapse; font-size: 9pt; margin: 6pt 0; }
td, th { border: 1px solid #999; padding: 2pt 4pt; vertical-align: top; }
/* 欄數多的表格：原頁面的百分比欄寬加起來超出 A4，長文字欄會被壓成一行一字。改為自動欄寬。 */
table.wide { width: 100% !important; table-layout: auto; font-size: 8pt; }
table.wide td, table.wide th { width: auto !important; padding: 1pt 2pt; }
a { color: inherit; text-decoration: none; }
h1, h2, h3, h4 { break-after: avoid; }
img.keep { display: block; margin: 3pt auto; max-height: 24pt; }
"""
CSS_NOPAGE = CSS.replace("@page { @bottom-center { content: counter(page); font-size: 9pt; color: #777; } }", "")


def to_lines(fragment):
    t = re.sub(r"<!--.*?-->", " ", fragment, flags=re.S)
    t = re.sub(r"<script.*?</script>|<style.*?</style>", " ", t, flags=re.S | re.I)
    t = re.sub(r"<[^>]+>", "\n", html.unescape(t))
    t = t.replace("\xa0", " ")
    return [x.strip() for x in t.splitlines() if x.strip()]


def extract(t, job):
    """抽出正文：printer＝公報列印模式的 <body>；markers＝start 到 end 之間。再用 start／end 正則收窄。"""
    mode = job.get("mode")
    if mode == "printer":
        m = re.search(r"<body[^>]*>(.*)</body>", t, re.S | re.I)
        frag = m.group(1) if m else t
        frag = re.sub(r"<button\b.*?</button>", " ", frag, flags=re.S | re.I)                     # 返回頂部按鈕
        frag = re.sub(r"<p[^>]*>\s*<a[^>]*>\s*\[?葡文版本\]?\s*</a>\s*</p>", "", frag, flags=re.S | re.I)
    elif mode == "markers":
        frag = t
    else:
        raise SystemExit(f"[{job['id']}] 不認識 mode={mode}")
    if job.get("start"):
        sm = re.search(job["start"], frag, re.S)
        if not sm:
            raise SystemExit(f"[{job['id']}] 找不到 start")
        frag = frag[sm.start():]
    if job.get("end"):
        em = re.search(job["end"], frag, re.S)
        if not em:
            raise SystemExit(f"[{job['id']}] 找不到 end")
        frag = frag[:em.start()]
    return frag


def sanitize(frag, strip_style=False, keep=()):
    """移除 script、樣式、樣式連結、圖片、事件屬性。keep 內的圖片網址例外（之後由 embed_images 內嵌）。"""
    n = {}
    frag, n["script"] = re.subn(r"<script\b.*?</script>", " ", frag, flags=re.S | re.I)
    frag, n["style"] = re.subn(r"<style\b.*?</style>", " ", frag, flags=re.S | re.I)
    frag, n["link/meta/iframe/object/embed"] = re.subn(r"<(iframe|object|embed)\b[^>]*>.*?</\1>|<(link|meta|iframe|object|embed)\b[^>]*/?>", " ", frag, flags=re.S | re.I)
    def strip_img(m):
        src = re.search(r'src=["\']([^"\']+)', m.group(0), re.I)
        return m.group(0) if src and html.unescape(src.group(1)) in keep else ""
    n["img（移除）"] = sum(1 for m in re.finditer(r"<img\b[^>]*>", frag, re.I) if not strip_img(m))
    frag = re.sub(r"<img\b[^>]*>", strip_img, frag, flags=re.I)
    frag, n["on* 屬性"] = re.subn(r"\s+on[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", frag, flags=re.I)
    frag = re.sub(r"javascript:\s*", "", frag, flags=re.I)
    frag = re.sub(r"<!--.*?-->", " ", frag, flags=re.S)
    if strip_style:
        frag, n["行內 style"] = re.subn(r"\s+style\s*=\s*(\"[^\"]*\"|'[^']*')", "", frag, flags=re.I)
    return frag, n


def embed_images(frag, mapping):
    """把保留下來的圖片換成 data: URL 內嵌，列印時不依賴網路或本機檔案。"""
    cnt = [0]

    def repl(m):
        src = html.unescape(re.search(r'src=["\']([^"\']+)', m.group(0), re.I).group(1))
        if src not in mapping:
            return m.group(0)
        p = Path(mapping[src])
        p = p if p.is_absolute() else ROOT / p
        mime = "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
        cnt[0] += 1
        return f'<img class="keep" src="data:{mime};base64,{base64.b64encode(p.read_bytes()).decode("ascii")}">'
    out = re.sub(r"<img\b[^>]*>", repl, frag, flags=re.I)
    return out, cnt[0]


def mark_wide_tables(frag, min_cols=16):
    """給欄數多的表格加上 class="wide"（只加版面標記，不改文字）。"""
    def cols_of(row):   # 每一列的欄數（計入 colspan）
        return sum(int(c) if c else 1 for c in re.findall(r'<t[dh]\b[^>]*?colspan=["\']?(\d+)|<t[dh]\b', row, re.I))

    def repl(m):
        tb = m.group(0)
        if max((cols_of(r) for r in re.findall(r"<tr\b.*?</tr>", tb, re.S | re.I)), default=0) < min_cols:
            return tb
        return re.sub(r"<table\b([^>]*)>", lambda k: f'<table{k.group(1)} class="wide">' if "wide" not in k.group(1) else k.group(0), tb, count=1, flags=re.I)
    out = re.sub(r"<table\b.*?</table>", repl, frag, flags=re.S | re.I)
    return out, out.count('class="wide"')


def run_chrome(html_path, pdf_path):
    if pdf_path.exists():
        pdf_path.unlink()
    cmd = [CHROME, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           f"--user-data-dir={PROFILE}", "--no-pdf-header-footer",
           "--host-resolver-rules=MAP * ~NOTFOUND", "--virtual-time-budget=8000",
           f"--print-to-pdf={pdf_path}", html_path.resolve().as_uri()]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if not pdf_path.exists():
        raise SystemExit("Chrome 沒有產生 PDF：\n" + r.stderr[-800:])


def _runs(n, norm_pdf, k=4):
    """把一行字拆成在 PDF 文字中「先後出現」的連續片段。回傳 (片段數, 對不上的位置)；開頭就找不到回傳 None。"""
    pos = norm_pdf.find(n[:k])
    if pos < 0:
        return None
    i, runs = 0, 1
    while i < len(n):
        j = i
        while j < len(n) and norm_pdf[pos + (j - i):pos + (j - i) + 1] == n[j]:
            j += 1
        i = j
        if i >= len(n):
            break
        nxt = norm_pdf.find(n[i:i + k], pos + 1)
        if nxt < 0:
            return runs, i
        runs, pos = runs + 1, nxt
    return runs, None


def verify(slice_lines, pdf_path):
    """逐行核對，分開「被隔開」和「真的缺字」。
    ① 字數收支：正文每個字在 PDF 出現的次數不少於來源（少了就是漏字）。
    ② 依序對位：每一行都要能拆成在 PDF 文字中先後出現的連續片段，對不上就是缺失。
    片段數多於 1 的行，多數是表格儲存格被同列其他儲存格隔開，或跨頁；列出來供目視覆核。"""
    txt = subprocess.run([str(BIN / "pdftotext"), "-raw", str(pdf_path), "-"], capture_output=True, text=True).stdout
    norm_all = re.sub(r"\s+", "", txt)
    norm_pdf = re.sub(r"\s+", "", re.sub(r"(?m)^\s*\d{1,4}\s*$", "", txt))   # 去掉頁腳頁碼
    digits_only = lambda s: bool(re.fullmatch(r"\d{1,4}", s))   # noqa: E731
    src = Counter(re.sub(r"\s+", "", "".join(x for x in slice_lines if not digits_only(re.sub(r"\s+", "", x)))))
    pdf = Counter(norm_pdf)
    deficit = {c: v - pdf[c] for c, v in src.items() if v > pdf[c]}
    surplus = {c: v - src[c] for c, v in pdf.items() if v > src[c]}
    lost, split, unmatched = [], [], []
    for x in slice_lines:
        n = re.sub(r"\s+", "", x)
        if not n:
            continue
        r = _runs(n, norm_all if digits_only(n) else norm_pdf)
        if r is None:
            unmatched.append(x)
        elif r[1] is not None:
            lost.append((x, n[max(0, r[1] - 8):r[1] + 10]))
        elif r[0] > 1:
            split.append((r[0], x))
    split.sort(key=lambda t: -t[0])
    return len(txt), {"有段落缺失": len(lost), "缺失段落（前 5）": lost[:5], "整行找不到": len(unmatched), "找不到的行（前 5）": unmatched[:5],
                      "PDF 少了的字": deficit, "PDF 多出的字": dict(sorted(surplus.items(), key=lambda t: -t[1])[:12]),
                      "被隔開的行數": len(split), "被隔開的行（前 5）": split[:5]}


def pages_of(pdf_path):
    info = subprocess.run([str(BIN / "pdfinfo"), str(pdf_path)], capture_output=True, text=True).stdout
    m = re.search(r"Pages:\s+(\d+)", info)
    return int(m.group(1)) if m else None


def main():
    jobs = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    html_only = "--html-only" in sys.argv
    verify_only = "--verify-only" in sys.argv
    report = []
    for job in jobs:
        src = Path(job["src"])
        t = (src if src.is_absolute() else ROOT / src).read_text(encoding="utf-8", errors="replace")
        full_lines = to_lines(t)
        frag, removed = sanitize(extract(t, job), job.get("strip_style", False), tuple(job.get("images", {})))
        frag, n_img = embed_images(frag, job.get("images", {}))
        frag, n_wide = mark_wide_tables(frag)
        lines = to_lines(frag)
        art_re = r"^第[一二三四五六七八九十百零〇]+[條条]$"
        a_full = sum(1 for x in full_lines if re.match(art_re, x))
        a_slice = sum(1 for x in lines if re.match(art_re, x))
        page = out / f"{job['id']}.html"
        item = {"id": job["id"], "來源行數": len(full_lines), "正文行數": len(lines),
                "條數（來源頁／正文）": f"{a_full}／{a_slice}", "移除": removed,
                "正文首行": lines[:4], "正文末行": lines[-3:],
                "表格": len(re.findall(r"<table\b", frag, re.I)), "寬表格（自動欄寬）": n_wide, "內嵌圖片": n_img}
        if not html_only:
            for suffix, css in (("", CSS_NOPAGE), ("-頁碼", CSS)):
                page.write_text("<!DOCTYPE html><html lang=\"zh-Hant\"><head><meta charset=\"utf-8\">"
                                f"<title>{html.escape(job['title'])}</title><style>{css}</style></head><body>"
                                + frag + "</body></html>", encoding="utf-8")
                pdf = out / f"{job['id']}{suffix}.pdf"
                if not verify_only:
                    run_chrome(page, pdf)
                n, missing = verify(lines, pdf)
                item[f"PDF{suffix or ''}"] = {"頁數": pages_of(pdf), "位元組": pdf.stat().st_size, "可抽出字數": n, **missing}
        report.append(item)
        print(json.dumps(item, ensure_ascii=False, indent=1))
    (out / "_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
