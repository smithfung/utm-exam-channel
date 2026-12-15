#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""book_export.py — 把選定的法例匯成一本「無標註列印版」：統一總目錄、條文頁碼索引、全書連續頁碼。

輸入：content/laws.json（由 tools/build_laws.py 產生）。公報的編者註、頁面目錄和星號在那一步已標出，這裡一律不輸出。
輸出：PDF（Chrome 列印）和 DOCX（pandoc）。

PDF 的頁碼分兩次排：第一次用佔位數字排出全書，用 pdftotext 找出每個標題落在第幾頁；
第二次把真實頁碼填進總目錄和條文索引再排一次，然後重新核對頁碼是否一致，不一致就再排一次（最多三次）。

DOCX 一樣有總目錄和條文頁碼索引，寫成固定的表格：先用 LibreOffice 把佔位版本轉成 PDF、找出頁碼，再填回重做一次。
頁碼是按這部電腦的 LibreOffice 排版算的；在 Word 裡開，字距和斷行略有不同，頁碼可能差一兩頁，要準確請用 PDF。
找不到 LibreOffice 時改用 Word 的目錄欄位（開檔時要按「更新欄位」才有頁碼），結果裡的 docx_toc 會註明。

外部工具：Chrome、pdftotext（poppler）、pandoc、LibreOffice（可選）。可用環境變數 UTM_TOOL_BIN（工具目錄）、CHROME、
UTM_LIBREOFFICE（soffice 執行檔）指定；找不到必要工具時 raise ToolMissing，由呼叫方顯示訊息。
"""
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_print as mp  # noqa: E402  （沿用 verify：逐行對位和字數收支）

TOOL_BIN = Path(os.environ.get("UTM_TOOL_BIN", "/Users/watson/.zcode/preinstalled-tools/production/bin"))
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
BOOK_VERSION = "5"          # 改動排版或內容處理時遞增，讓快取失效
PAIRS_PER_ROW = 4           # 條文索引每行幾組「條號 頁碼」
REV_MARK = {"R": "［廢止］", "N": "［不生效］"}   # build_laws.py 記下的 fl：公報只用星號加註表示廢止的條文，照官方重新公布本《通則》的寫法標示
TITLE_AFTER_RE = re.compile(r"^第\S{1,12}號(?:法律|行政法規|行政長官批示)$")   # 法規標題的上一行（「第10/2017號法律」）
MASTHEAD = "澳門特別行政區"
LABEL_RE = re.compile(r"^[（(]?[一二三四五六七八九十百]+[）)]?[、．，]?$")   # 只有款、項編號的段落（「二、」「（十五）」）：標記接在同一行


class ToolMissing(RuntimeError):
    pass


def tool(name):
    p = TOOL_BIN / name
    if p.is_file() and os.access(str(p), os.X_OK):
        return str(p)
    found = shutil.which(name)
    if not found:
        raise ToolMissing("找不到外部工具 %s；可設定環境變數 UTM_TOOL_BIN 指向工具目錄" % name)
    return found


def esc(s):
    return html.escape(str(s or ""), quote=False)


def flat(s):
    """比較用：去掉所有空白（含全形空格）。"""
    return re.sub(r"[\s\u3000]+", "", s or "")


# ───────────────────────── 排版 ─────────────────────────
CSS_TEXT = """
html, body { font-family: "LiSong Pro", "Songti SC", "Songti TC", "STFangsong", "PingFang TC", "PingFang SC", "Heiti TC", serif;
             font-size: 10.5pt; line-height: 1.55; color: #000; }
body { margin: 0; }
h1 { font-size: 17pt; text-align: center; margin: 0 0 12pt; font-weight: 700; }
h2 { font-size: 13pt; text-align: center; margin: 12pt 0 6pt; font-weight: 700; }
h3 { font-size: 11pt; text-align: center; margin: 9pt 0 3pt; font-weight: 700; }
p { margin: 0 0 3pt; text-align: justify; }
.hd { text-align: center; font-weight: 700; margin: 2pt 0; }
.hd.h1 { font-size: 14pt; margin: 6pt 0 2pt; }
.hd.h2 { font-size: 12pt; margin: 4pt 0 2pt; }
section.law { break-before: page; }
h1, h2, h3, .hd { break-after: avoid; }
table { border-collapse: collapse; font-size: 9pt; margin: 5pt 0 8pt; }
td, th { border: 1px solid #000; padding: 1.5pt 3pt; vertical-align: top; }
table.wide { width: 100%; table-layout: auto; font-size: 8pt; }
table.wide td, table.wide th { width: auto !important; padding: 1pt 2pt; }
img { display: block; margin: 3pt auto; max-height: 24pt; }
p.hd.title { font-size: 16pt; margin: 4pt 0 8pt; }   /* 只有原文：法規自己的標題放大 */
/* 總目錄 */
h1.book { margin-bottom: 10pt; }
table.toc { font-size: 10pt; line-height: 1.4; margin: 0 0 10pt; }
table.toc td { border: 0; padding: 0.6pt 0; }
table.toc td.t { flex: 1; }
table.toc td.p { width: 34pt; text-align: right; font-variant-numeric: tabular-nums; }
table.toc tr.l1 td.t { font-weight: 700; padding-top: 5pt; }
table.toc tr.l2 td.t { padding-left: 14pt; }
table.toc tr.lv1 td.t { padding-left: 14pt; }
table.toc tr.lv2 td.t { padding-left: 28pt; }
h2.idxh { break-before: page; }
p.idxlaw { font-weight: 700; margin: 8pt 0 3pt; break-after: avoid; }
p.idxsec { margin: 3pt 0 1pt; font-size: 9pt; color: #000; break-after: avoid; }
table.idx { font-size: 9pt; line-height: 1.35; margin: 0; table-layout: fixed; width: 100%; }
table.idx td { border: 0; padding: 0.8pt 10pt 0.8pt 0; white-space: nowrap; font-variant-numeric: tabular-nums; }
table.idx td div { display: flex; justify-content: space-between; }
table.idx td div b { font-weight: 400; }
"""
PAGE = "@page { size: A4; margin: 16mm 15mm 18mm; }\n"
FOOTER = "@page { @bottom-center { content: counter(page); font-size: 9pt; color: #000; } }\n"
CSS = PAGE + FOOTER + CSS_TEXT
PLAIN_CSS = PAGE + CSS_TEXT          # 只有原文（考場版）：頁底沒有頁碼


def art_label(a):
    """條文索引用的短標籤：「第12條」；兩條合併的寫成「第21–22條」；附加條寫成「第79-E條」。"""
    if a.get("n2"):
        return "第%d–%d條" % (a["n"], a["n2"])
    return "第%d-%s條" % (a["n"], a["suf"]) if a.get("suf") else "第%d條" % a["n"]


def sec_label(law, sec):
    if sec == 0:
        return ""
    title = (law["secs"][sec - 1]["title"] if sec - 1 < len(law["secs"]) else "")
    m = re.search(r"((?:19|20)\d\d)年", title)
    if m and "修正案" in title:
        return "%s 年修正案" % m.group(1)
    return title[:26] or "第 %d 部分" % (sec + 1)


H = ("h1", "h2", "h3", "h4", "h5", "h6")


def _skipped(law, bi, plain):
    """law_body 不輸出的區塊：編者註、頁面目錄、橫線；只有原文時，頁面頂端跟下一行重複的標題只印一次。"""
    b = law["blocks"][bi]
    if b["t"] in ("note", "nav", "hr"):
        return True
    nx = law["blocks"][bi + 1:bi + 2]
    return bool(plain and bi == 0 and b["t"] == "h1" and nx and nx[0]["t"] in H and flat(nx[0].get("x")) == flat(b.get("x")))


def _title_block(law):
    """只有原文時放大的那一行：頁面頂端第一個不是「澳 門 特 別 行 政 區」的標題，或緊接「第X號法律」之後的標題。回傳區塊索引。"""
    shown = [(bi, b) for bi, b in enumerate(law["blocks"]) if not _skipped(law, bi, True)]
    for k, (bi, b) in enumerate(shown[:6]):
        fx = flat(b.get("x"))
        if b["t"] not in ("h1", "h2") or fx == MASTHEAD:
            continue
        if TITLE_AFTER_RE.match(fx):                      # 「第X號法律」之後那一行才是標題
            return shown[k + 1][0] if k + 1 < len(shown) and shown[k + 1][1]["t"] in H else None
        return bi if k == 0 else None                     # 頁面第一行就是標題；其他的（如「行政長官辦公室」）不是
    return None


def law_body(law, markers, img_uri=True, plain=False):
    """一部法例的正文 HTML；同時記下要定位頁碼的標題（法規名稱、編章、條號）。
    img_uri：圖片用 file:// 網址（Chrome 用）；False 時用普通路徑（pandoc 不會解讀網址裡的 %20）。
    plain（只有原文）：不另加法規名稱這一行，用頁面自己的標題。
    公報只用星號加註表示已廢止的條文（fl 為 R、N），在條號或標題之後印「［廢止］」「［不生效］」。"""
    out = ['<section class="law">']
    if not plain:
        out.append("<h1>%s</h1>" % esc(law["title"]))
        markers.append(("law", law["id"], law["title"]))
    cols = max((sum(c["cs"] for c in row) for b in law["blocks"] if b["t"] == "table" for row in b["rows"]), default=0)
    title_bi = _title_block(law) if plain else None
    for bi, b in enumerate(law["blocks"]):
        t = b["t"]
        if _skipped(law, bi, plain):
            continue
        mark = REV_MARK.get(b.get("fl"), "")
        if t == "art":
            txt = b["x"] + ("　" + b["tp"] if b.get("tp") else "")
            out.append("<h3>%s</h3>" % esc(txt))
            if mark:
                out.append('<p class="rev">%s</p>' % mark)
            markers.append(("art", (law["id"], b["sec"], b["n"], b.get("suf", "")), txt))
        elif t == "chap":
            txt = b["x"] + ("　" + b["tp"] if b.get("tp") else "")
            tag = "h2" if b["lv"] <= 2 else "h3"
            out.append("<%s>%s</%s>" % (tag, esc(txt), tag))
            if mark:
                out.append('<p class="rev">%s</p>' % mark)
            if b["lv"] <= 2:
                markers.append(("chap", (law["id"], bi), txt))
        elif t in H:
            lv = int(t[1])
            cls = ("hd" if lv > 2 else "hd %s" % t) + (" title" if bi == title_bi else "")
            out.append('<p class="%s">%s</p>' % (cls, esc(b["x"])))
            if mark:
                out.append('<p class="rev">%s</p>' % mark)
        elif t == "table":
            cls = "lawtab" + (" wide" if cols >= 16 else "")
            rows = []
            for row in b["rows"]:
                cells = []
                for c in row:
                    extra = ""
                    if c.get("cs", 1) > 1:
                        extra += ' colspan="%d"' % c["cs"]
                    if c.get("rs", 1) > 1:
                        extra += ' rowspan="%d"' % c["rs"]
                    cells.append("<%s%s>%s</%s>" % ("th" if c.get("h") else "td", extra, esc(c["x"] + REV_MARK.get(c.get("fl"), "")), "th" if c.get("h") else "td"))
                rows.append("<tr>%s</tr>" % "".join(cells))
            out.append('<table class="%s">%s</table>' % (cls, "".join(rows)))
        elif t == "img":
            p = ROOT / "static" / b["x"].lstrip("/static/")
            if p.is_file():
                out.append('<img src="%s">' % (p.resolve().as_uri() if img_uri else esc(str(p.resolve()))))
        elif mark and LABEL_RE.match(b["x"].strip()):
            out.append("<p>%s%s</p>" % (esc(b["x"]), mark))      # 「二、」「（十五）」這樣只有編號的段落：標記接在同一行
        else:
            out.append("<p>%s</p>" % esc(b["x"]))
            if mark:
                out.append('<p class="rev">%s</p>' % mark)
    out.append("</section>")
    return "".join(out)


def page_cell(pages, kind, key, ph):
    return str(pages.get((kind, key), 0) or ph)


def front_matter(laws, pages):
    """總目錄（法規名稱及編章）＋條文頁碼索引。pages 為 None 時用佔位數字。"""
    ph = "000"
    toc = ['<h1 class="book">考試範圍法例文本　總目錄</h1>', '<table class="toc">']
    for law in laws:
        num = page_cell(pages, "law", law["id"], ph) if pages else ph
        toc.append('<tr class="l1"><td class="t">%s　%s（%s）</td><td class="p">%s</td></tr>' % (esc(law["no"]), esc(law["title"]), esc(law["cite"]), num))
        for ch in law["chaps"]:
            if ch["lv"] <= 2:
                txt = ch["x"] + ("　" + ch["tp"] if ch["tp"] else "")
                toc.append('<tr class="lv%d"><td class="t">%s</td><td class="p">%s</td></tr>' % (ch["lv"], esc(txt), page_cell(pages, "chap", (law["id"], ch["b"]), ph) if pages else ph))
    toc.append("</table>")
    idx = ['<h2 class="idxh">條文頁碼索引</h2>']
    for law in laws:
        if not law["arts"]:
            continue
        idx.append('<p class="idxlaw">%s</p>' % esc(law["title"]))
        by_sec = {}
        for a in law["arts"]:
            by_sec.setdefault(a["sec"], []).append(a)
        for sec, arts in sorted(by_sec.items()):
            label = sec_label(law, sec)
            if label:
                idx.append('<p class="idxsec">%s</p>' % esc(label))
            cells = []
            for a in arts:
                num = page_cell(pages, "art", (law["id"], a["sec"], a["n"], a.get("suf", "")), ph) if pages else ph
                cells.append('<td><div><span>%s</span><b>%s</b></div></td>' % (esc(art_label(a)), num))
            for k in range(0, len(cells), PAIRS_PER_ROW):
                idx.append('<table class="idx"><tr>%s</tr></table>' % "".join(cells[k:k + PAIRS_PER_ROW]))
    return '<section class="front">%s%s</section>' % ("".join(toc), "".join(idx))


def document_html(laws, pages, plain=False, page_numbers=False):
    """plain=True（只有原文）：沒有總目錄和條文索引，只有逐部原文；page_numbers=True 時頁底有頁碼，否則沒有。"""
    body, markers = [], []
    for law in laws:
        body.append(law_body(law, markers, plain=plain))
    if plain:
        css = CSS if page_numbers else PLAIN_CSS      # 有頁碼時用帶頁腳頁碼的樣式
        return ('<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>考試範圍法例文本</title>'
                "<style>%s</style></head><body>%s</body></html>" % (css, "".join(body))), markers
    return ('<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>考試範圍法例文本</title>'
            "<style>%s</style></head><body>%s%s</body></html>" % (CSS, front_matter(laws, pages), "".join(body))), markers


def docx_front_matter(laws, pages):
    """DOCX 版的總目錄和條文頁碼索引：一般的 HTML 表格，pandoc 轉成 Word 表格。pages 為 None 時用 000 佔位（欄寬固定，版面不變）。"""
    ph = "000"
    out = ['<h1 class="book">考試範圍法例文本　總目錄</h1>',
           '<table class="toc"><colgroup><col style="width:86%"><col style="width:14%"></colgroup>']
    for law in laws:
        out.append('<tr class="l1"><td>%s　%s（%s）</td><td>%s</td></tr>' % (
            esc(law["no"]), esc(law["title"]), esc(law["cite"]), page_cell(pages, "law", law["id"], ph) if pages else ph))
        for ch in law["chaps"]:
            if ch["lv"] <= 2:
                out.append('<tr class="lv%d"><td>%s%s</td><td>%s</td></tr>' % (
                    ch["lv"], "　" * ch["lv"], esc(ch["x"] + ("　" + ch["tp"] if ch["tp"] else "")),
                    page_cell(pages, "chap", (law["id"], ch["b"]), ph) if pages else ph))
    out.append("</table>")
    out.append('<h2 class="idxh">條文頁碼索引</h2>')
    cols = "<colgroup>" + "".join('<col style="width:%d%%">' % w for w in (16, 9) * PAIRS_PER_ROW) + "</colgroup>"
    for law in laws:
        if not law["arts"]:
            continue
        out.append('<p class="idxlaw"><strong>%s</strong></p>' % esc(law["title"]))
        by_sec = {}
        for a in law["arts"]:
            by_sec.setdefault(a["sec"], []).append(a)
        for sec, arts in sorted(by_sec.items()):
            if sec_label(law, sec):
                out.append('<p class="idxsec">%s</p>' % esc(sec_label(law, sec)))
            rows = []
            for k in range(0, len(arts), PAIRS_PER_ROW):
                chunk = arts[k:k + PAIRS_PER_ROW]
                cells = ["<td>%s</td><td>%s</td>" % (esc(art_label(a)), page_cell(pages, "art", (law["id"], a["sec"], a["n"], a.get("suf", "")), ph) if pages else ph)
                         for a in chunk]
                cells.extend(["<td></td><td></td>"] * (PAIRS_PER_ROW - len(chunk)))
                rows.append("<tr>%s</tr>" % "".join(cells))
            out.append('<table class="idx">%s%s</table>' % (cols, "".join(rows)))
    return "".join(out)


def docx_html(laws, pages=None, front=True):
    """給 pandoc 的版本。front=True：先放總目錄和條文索引（pages 為 None 時頁碼用 000 佔位）；front=False：只有正文。"""
    parts = [docx_front_matter(laws, pages)] if front else []
    for law in laws:
        parts.append(law_body(law, [], img_uri=False)[len('<section class="law">'):-len("</section>")])
    title = "" if front else "<title>考試範圍法例文本</title>"
    return ('<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">%s</head><body>%s</body></html>' % (title, "".join(parts)))


def clean_lines(laws, plain=False):
    """PDF 裡應該有的每一行（mp.verify 用），要跟 law_body 輸出的一致。"""
    lines = []
    for law in laws:
        if not plain:
            lines.append(law["title"])
        for bi, b in enumerate(law["blocks"]):
            if b["t"] == "img" or _skipped(law, bi, plain):
                continue
            mark = REV_MARK.get(b.get("fl"), "")
            if b["t"] == "table":
                lines.extend(c["x"] + REV_MARK.get(c.get("fl"), "") for row in b["rows"] for c in row)
            elif mark and b["t"] == "p" and LABEL_RE.match(b["x"].strip()):
                lines.append(b["x"] + mark)
            else:
                if b["t"] in ("art", "chap"):
                    lines.append(b["x"] + (b.get("tp") or ""))
                else:
                    lines.append(b["x"])
                if mark:
                    lines.append(mark)
    return lines


# ───────────────────────── 工具步驟 ─────────────────────────
def chrome_pdf(html_path, pdf_path, profile):
    if pdf_path.exists():
        pdf_path.unlink()
    cmd = [CHROME, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
           "--user-data-dir=%s" % profile, "--no-pdf-header-footer", "--host-resolver-rules=MAP * ~NOTFOUND",
           "--virtual-time-budget=15000", "--print-to-pdf=%s" % pdf_path, Path(html_path).resolve().as_uri()]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    if not pdf_path.exists():
        raise RuntimeError("Chrome 沒有產生 PDF：%s" % (r.stderr[-600:] or "（沒有錯誤訊息）"))


def pdf_page_lines(pdf_path):
    txt = subprocess.run([tool("pdftotext"), "-layout", str(pdf_path), "-"], capture_output=True, text=True).stdout
    pages = txt.split("\f")
    if pages and not pages[-1].strip():
        pages.pop()
    return [[flat(l) for l in p.splitlines() if l.strip()] for p in pages]


def locate(markers, pages):
    """依文件順序找出每個標題在第幾頁（1 起算）。法規名稱一定在該部分首頁的第一行。回傳 (頁碼表, 找不到的數目)。"""
    res, low, missing = {}, 0, 0
    for i, (kind, key, text) in enumerate(markers):
        nt = flat(text)
        page = None
        if kind == "law":
            for pi in range(low, len(pages)):
                if pages[pi] and pages[pi][0] == nt:
                    page = pi
                    break
        else:
            for pi in range(low, len(pages)):
                if nt in pages[pi]:
                    page = pi
                    break
            if page is None:                           # 標題太長被折成兩行：比對開頭十個字
                head = nt[:10]
                for pi in range(low, len(pages)):
                    if any(l.startswith(head) for l in pages[pi]):
                        page = pi
                        break
        if page is None:
            missing += 1
            page = low
        res[(kind, key)] = page + 1
        low = page
    return res, missing


# ───────────────────────── DOCX ─────────────────────────
FOOTER_XML = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
              '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
              'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
              '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/></w:rPr>'
              '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:r></w:p></w:ftr>')
SECT_XML = ('<w:sectPr><w:footerReference w:type="default" r:id="rIdUtmFooter"/>'
            '<w:pgSz w:w="11906" w:h="16838"/>'
            '<w:pgMar w:top="907" w:right="851" w:bottom="992" w:left="851" w:header="567" w:footer="397" w:gutter="0"/></w:sectPr>')
FONTS = '<w:rFonts w:ascii="Times New Roman" w:eastAsia="Songti TC" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>'


def _patch_reference(ref_dir):
    """pandoc 的預設參考範本：A4、頁腳頁碼、中文字體、黑色置中標題、每個一級標題另起一頁。"""
    w = ref_dir / "word"
    st = (w / "styles.xml").read_text(encoding="utf-8")
    st = re.sub(r"<w:rFonts w:asciiTheme=\"minorHAnsi\"[^>]*/>", FONTS, st, count=1)
    st = st.replace('<w:sz w:val="24" />\n        <w:szCs w:val="24" />', '<w:sz w:val="21" />\n        <w:szCs w:val="21" />', 1)
    st = st.replace('<w:spacing w:after="200" />', '<w:spacing w:after="40" w:line="290" w:lineRule="auto" />', 1)
    st = st.replace('<w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA" />', '<w:lang w:val="en-US" w:eastAsia="zh-Hant" w:bidi="ar-SA" />', 1)
    for sid, size in (("Heading1", 30), ("Heading2", 25), ("Heading3", 22)):
        m = re.search(r'<w:style w:type="paragraph" w:styleId="%s">.*?</w:style>' % sid, st, re.S)
        if not m:
            continue
        blk = m.group(0)
        new = re.sub(r"<w:rFonts [^>]*/>", FONTS, blk, count=1)
        new = re.sub(r'<w:color [^>]*/>', "", new, count=1)
        new = re.sub(r'<w:sz w:val="\d+" />', '<w:sz w:val="%d" />' % size, new, count=1)
        new = re.sub(r'<w:szCs w:val="\d+" />', '<w:szCs w:val="%d" />' % size, new, count=1)
        new = new.replace("<w:pPr>", '<w:pPr><w:jc w:val="center"/>', 1)
        if sid == "Heading1":
            new = new.replace("<w:pPr>", "<w:pPr><w:pageBreakBefore/>", 1)
            new = new.replace('<w:spacing w:before="480" w:after="0" />', '<w:spacing w:before="0" w:after="120" />', 1)
        st = st.replace(blk, new, 1)
    (w / "styles.xml").write_text(st, encoding="utf-8")
    doc = (w / "document.xml").read_text(encoding="utf-8")
    doc = doc.replace("<w:sectPr />", SECT_XML, 1)
    if "rIdUtmFooter" not in doc:
        doc = re.sub(r"<w:sectPr.*?</w:sectPr>|<w:sectPr\s*/>", lambda m: SECT_XML, doc, count=1, flags=re.S)
    (w / "document.xml").write_text(doc, encoding="utf-8")
    rels = (w / "_rels/document.xml.rels").read_text(encoding="utf-8")
    if "rIdUtmFooter" not in rels:
        rels = rels.replace("</Relationships>", '<Relationship Id="rIdUtmFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml" /></Relationships>', 1)
        (w / "_rels/document.xml.rels").write_text(rels, encoding="utf-8")
    ct = (ref_dir / "[Content_Types].xml").read_text(encoding="utf-8")
    if "footer1.xml" not in ct:
        ct = ct.replace("</Types>", '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml" /></Types>', 1)
        (ref_dir / "[Content_Types].xml").write_text(ct, encoding="utf-8")
    (w / "footer1.xml").write_text(FOOTER_XML, encoding="utf-8")


def make_reference_docx(path):
    """產生參考範本（pandoc 預設範本＋修正）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([tool("pandoc"), "-o", str(path), "--print-default-data-file", "reference.docx"], check=True, capture_output=True)
    with tempfile.TemporaryDirectory() as td:
        d = Path(td)
        with zipfile.ZipFile(str(path)) as z:
            z.extractall(str(d))
        _patch_reference(d)
        tmp = path.with_suffix(".tmp")
        with zipfile.ZipFile(str(tmp), "w", zipfile.ZIP_DEFLATED) as z:
            for f in sorted(d.rglob("*")):
                if f.is_file():
                    z.write(str(f), str(f.relative_to(d)).replace(os.sep, "/"))
        tmp.replace(path)


def make_docx(html_path, out_path, workdir, toc=False):
    """pandoc HTML → DOCX。toc=True 時用 Word 的目錄欄位（沒有 LibreOffice 才用）；平常目錄已經是 docx_front_matter 的固定表格。"""
    pandoc = tool("pandoc")
    ref = Path(workdir) / "utm-reference.docx"
    if not ref.exists():
        make_reference_docx(ref)
    tmp = out_path.with_name(out_path.stem + ".raw.docx")
    opts = ["--toc", "--toc-depth=2"] if toc else []
    r = subprocess.run([pandoc, str(html_path), "-f", "html", "-t", "docx"] + opts + ["-M", "lang=zh-Hant",
                        "--reference-doc=%s" % ref, "-o", str(tmp)], capture_output=True, text=True, timeout=600)
    if r.returncode != 0:
        raise RuntimeError("pandoc 轉換 DOCX 失敗：%s" % (r.stderr.strip()[-700:] or "（沒有錯誤訊息）"))
    # 開啟時提示更新目錄；並確保本文的節屬性帶有頁腳頁碼和 A4 設定
    with tempfile.TemporaryDirectory() as td:
        d = Path(td)
        with zipfile.ZipFile(str(tmp)) as z:
            z.extractall(str(d))
        s = d / "word/settings.xml"
        st = s.read_text(encoding="utf-8")
        if toc and "updateFields" not in st:
            st = st.replace("</w:settings>", '<w:updateFields w:val="true"/></w:settings>', 1)
            s.write_text(st, encoding="utf-8")
        doc = d / "word/document.xml"
        x = doc.read_text(encoding="utf-8")
        sects = re.findall(r"<w:sectPr.*?</w:sectPr>|<w:sectPr\s*/>", x, flags=re.S)
        if sects and "footerReference" not in sects[-1]:
            x = x.replace(sects[-1], SECT_XML, 1) if sects[-1] != "<w:sectPr />" else x.replace("<w:sectPr />", SECT_XML, 1)
            rels_p = d / "word/_rels/document.xml.rels"
            rels = rels_p.read_text(encoding="utf-8")
            if "rIdUtmFooter" not in rels:
                rels = rels.replace("</Relationships>", '<Relationship Id="rIdUtmFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml" /></Relationships>', 1)
                rels_p.write_text(rels, encoding="utf-8")
            ct_p = d / "[Content_Types].xml"
            ct = ct_p.read_text(encoding="utf-8")
            if "footer1.xml" not in ct:
                ct = ct.replace("</Types>", '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml" /></Types>', 1)
                ct_p.write_text(ct, encoding="utf-8")
            (d / "word/footer1.xml").write_text(FOOTER_XML, encoding="utf-8")
            doc.write_text(x, encoding="utf-8")
        if out_path.exists():
            out_path.unlink()
        with zipfile.ZipFile(str(out_path), "w", zipfile.ZIP_DEFLATED) as z:
            for f in sorted(d.rglob("*")):
                if f.is_file():
                    z.write(str(f), str(f.relative_to(d)).replace(os.sep, "/"))
    tmp.unlink()


# ───────────────────────── LibreOffice ─────────────────────────
def find_libreoffice():
    """回傳 (啟動方式, 路徑, 說明)。依次找：環境變數 UTM_LIBREOFFICE → 應用程式裡的 LibreOffice → ZCode 內附的啟動器。"""
    env = os.environ.get("UTM_LIBREOFFICE")
    if env and Path(env).is_file():
        return "bin", Path(env), "LibreOffice（%s）" % env
    app = Path("/Applications/LibreOffice.app/Contents/MacOS/soffice")
    if app.is_file():
        return "bin", app, "LibreOffice"
    hits = sorted(Path.home().glob(".zcode/cli/plugins/cache/zcode-plugins-official/documents/*/scripts/zcode_libreoffice.py"))
    if hits:
        return "launcher", hits[-1], "LibreOffice（ZCode 內附）"
    return None, None, "找不到 LibreOffice（可用環境變數 UTM_LIBREOFFICE 指向 soffice）"


LIBREOFFICE = find_libreoffice()


def lo_pdf(docx_path, work):
    """用 LibreOffice 把 DOCX 轉成 PDF（只為了算頁碼）。"""
    kind, lo, _ = LIBREOFFICE
    out = Path(work) / "lo-out"
    out.mkdir(parents=True, exist_ok=True)
    if kind == "bin":
        cmd = [str(lo), "-env:UserInstallation=%s" % (Path(work) / "lo-profile").resolve().as_uri(), "--headless", "--convert-to", "pdf",
               "--outdir", str(out), str(docx_path)]
    else:
        py = TOOL_BIN / "zcode-python"
        cmd = [str(py if py.is_file() else sys.executable), str(lo), "run", "--", "--headless", "--convert-to", "pdf", "--outdir", str(out), str(docx_path)]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=1500, cwd=str(work))
    pdf = out / (Path(docx_path).stem + ".pdf")
    if not pdf.is_file():
        raise RuntimeError("LibreOffice 沒有轉出 PDF：%s" % ((r.stderr or r.stdout).strip()[-500:] or "（沒有錯誤訊息）"))
    return pdf


# ───────────────────────── 主流程 ─────────────────────────
def load():
    return json.loads((ROOT / "content/laws.json").read_text(encoding="utf-8"))["laws"]


def file_stem(key, plain=False, page_numbers=False):
    """匯出檔的主檔名（不含副檔名）。伺服器找回已有的檔案時要用同一個名字。"""
    if not plain:
        return "法例文本-%s" % key
    return "法例文本-純原文-%s%s" % ("頁碼-" if page_numbers else "", key)


def cache_key(law_ids, laws, plain=False, page_numbers=False):
    h = hashlib.sha256()
    h.update(BOOK_VERSION.encode())
    h.update(((CSS if page_numbers else PLAIN_CSS) if plain else CSS).encode())
    for law in laws:
        h.update(json.dumps([law["id"], law["blocks"], law["arts"], law["chaps"], law["secs"], law["title"], law["cite"]], ensure_ascii=False, sort_keys=True).encode())
    h.update(("|".join(law_ids)).encode())
    h.update(("docx:" + ("static" if LIBREOFFICE[0] else "field")).encode())     # DOCX 目錄的做法不同，檔案也不同
    h.update((("|plain" if plain else "") + ("|pages" if plain and page_numbers else "")).encode())
    return h.hexdigest()[:12]


def build(law_ids, fmts, out_dir, progress=None, plain=False, page_numbers=False):
    """產生選定法例的列印版。回傳 {pdf, docx, pages, stats}。progress(stage, done, total) 回報進度。
    plain=True（只有原文，考場用）：只產生 PDF——沒有總目錄和條文索引，排一次即可；
    page_numbers=True 時頁底有頁碼（只在 plain 之下有效），預設沒有。"""
    def say(stage, done, total):
        if progress:
            progress(stage, done, total)
    if plain:
        fmts = ["pdf"]
    page_numbers = bool(plain and page_numbers)
    all_laws = load()
    order = {l["id"]: i for i, l in enumerate(all_laws)}
    laws = sorted([l for l in all_laws if l["id"] in law_ids], key=lambda l: order[l["id"]])
    if not laws:
        raise ValueError("沒有選任何法例")
    tool("pdftotext")
    if "docx" in fmts:
        tool("pandoc")
    if "pdf" in fmts and not Path(CHROME).is_file():
        raise ToolMissing("找不到 Chrome：%s；可設定環境變數 CHROME 指定" % CHROME)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    key = cache_key(law_ids, laws, plain, page_numbers)
    pdf = out_dir / (file_stem(key, plain, page_numbers) + ".pdf")
    docx = out_dir / ("法例文本-%s.docx" % key)
    static_toc = LIBREOFFICE[0] is not None
    total = 2 if plain else (3 if "pdf" in fmts else 0) + (3 if static_toc else 1) * (1 if "docx" in fmts else 0)
    done = 0
    res = {"key": key, "plain": plain, "page_numbers": page_numbers, "laws": [l["id"] for l in laws], "articles": sum(len(l["arts"]) for l in laws)}
    with tempfile.TemporaryDirectory(prefix="utm-book-") as td:
        work = Path(td)
        html1, markers = document_html(laws, None, plain, page_numbers)
        (work / "pass1.html").write_text(html1, encoding="utf-8")
        if plain:
            say("pdf-pass", done, total)
            raw = work / "plain.pdf"
            chrome_pdf(work / "pass1.html", raw, work / "profile")
            done += 1
            say("pdf-verify", done, total)
            shutil.copy2(str(raw), str(pdf))
            chars, chk = mp.verify(clean_lines(laws, True), pdf)
            res["pdf"] = str(pdf)
            res["pages_total"] = len(pdf_page_lines(pdf))
            res["pdf_check"] = {"missing_blocks": chk["有段落缺失"], "lines_not_found": chk["整行找不到"],
                                "chars_lost": len(chk["PDF 少了的字"]), "chars_extra": chk["PDF 多出的字"],
                                "revoked_marks": sum(1 for l in laws for b in l["blocks"] if b.get("fl") in REV_MARK),
                                "law_start_pages": _law_start_pages(laws, pdf_page_lines(pdf))}
            return res
        if "pdf" in fmts:
            printed, found = None, None          # printed：排進最後一份 PDF 的頁碼；found：在該 PDF 裡實際找到的頁碼
            for attempt in (1, 2, 3):
                say("pdf-pass", done, total)
                hp = work / ("pass%d.html" % attempt)
                if attempt > 1:
                    hp.write_text(document_html(laws, printed)[0], encoding="utf-8")
                raw = work / ("pass%d.pdf" % attempt)
                chrome_pdf(hp, raw, work / "profile")
                found, missing = locate(markers, pdf_page_lines(raw))
                done += 1
                if printed is not None and found == printed:
                    break
                printed = found
            say("pdf-verify", done, total)
            shutil.copy2(str(raw), str(pdf))
            chars, chk = mp.verify(clean_lines(laws), pdf)
            res["pdf"] = str(pdf)
            res["pages_total"] = len(pdf_page_lines(pdf))
            wanted = list(dict.fromkeys((k, key) for k, key, _ in markers))      # 每個目錄項都要有頁碼，不能留下佔位數字
            res["pdf_check"] = {"toc_entries_without_page": sum(1 for k in wanted if k not in printed),
                                "missing_blocks": chk["有段落缺失"], "lines_not_found": chk["整行找不到"], "chars_lost": len(chk["PDF 少了的字"]),
                                "markers": len(markers), "markers_unlocated": missing, "toc_stable": found == printed,
                                "law_start_pages": {l["id"]: printed[("law", l["id"])] for l in laws}}
        if "docx" in fmts:
            say("docx", done, total)
            (work / "docx.html").write_text(docx_html(laws, None, front=static_toc), encoding="utf-8")
            make_docx(work / "docx.html", work / "docx-pass.docx", work, toc=not static_toc)
            done += 1
            if static_toc:
                say("docx-layout", done, total)
                lo = lo_pdf(work / "docx-pass.docx", work)
                dpages, dmissing = locate(markers, pdf_page_lines(lo))
                done += 1
                say("docx", done, total)
                (work / "docx.html").write_text(docx_html(laws, dpages), encoding="utf-8")
            make_docx(work / "docx.html", docx, work)
            res["docx"] = str(docx)
            res["docx_bytes"] = docx.stat().st_size
            res["docx_toc"] = LIBREOFFICE[2] if static_toc else "field"
            if static_toc:
                wanted = list(dict.fromkeys((k, key) for k, key, _ in markers))
                res["docx_check"] = {"pages_total": len(pdf_page_lines(lo)), "markers": len(markers), "markers_unlocated": dmissing,
                                     "toc_entries_without_page": sum(1 for k in wanted if k not in dpages),
                                     "law_start_pages": {l["id"]: dpages[("law", l["id"])] for l in laws}}
    return res


def _law_start_pages(laws, pages):
    """每部法例從第幾頁開始（1 起算）：依次找該部最初兩行所在的最早一頁。只有原文的版本用。"""
    res, low = {}, 0
    for law in laws:
        shown = [flat(b.get("x")) for bi, b in enumerate(law["blocks"]) if b["t"] != "img" and not _skipped(law, bi, True)]
        first, second = (shown + ["", ""])[:2]
        head = second[:12]                   # 第二行可能很長被折行，也可能跟後面的標題排在同一行：比對開頭 12 個字
        page = next((pi for pi in range(low, len(pages)) if pages[pi] and pages[pi][0] == first and any(line.startswith(head) for line in pages[pi])), low)
        res[law["id"]] = page + 1
        low = page
    return res


if __name__ == "__main__":
    # 只有原文的 PDF（考場用）：python3 -I tools/book_export.py --plain [--pages] [--out 另存的檔名.pdf] [法例id,id]
    #   不填法例即全部 14 部；--pages 頁底加頁碼；--out 把結果另存一份（例如按顏色分夾命名）
    argv = sys.argv[1:]
    plain, pages = "--plain" in argv, "--pages" in argv
    out_path = argv[argv.index("--out") + 1] if "--out" in argv else None
    ids = [a for i, a in enumerate(argv) if not a.startswith("--") and not (i and argv[i - 1] == "--out")]
    law_ids = ids[0].split(",") if ids else [l["id"] for l in load()]
    r = build(law_ids, ["pdf"], ROOT / "exports", progress=lambda s, d, n: print("  %s %d/%d" % (s, d, n)),
              plain=plain, page_numbers=pages)
    if out_path:
        dest = Path(out_path) if Path(out_path).is_absolute() else ROOT / out_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(r["pdf"], str(dest))
        r["out"] = str(dest)
    print(json.dumps(r, ensure_ascii=False, indent=1))
