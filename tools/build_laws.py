#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build_laws.py — 把 14 部考試法例的公報頁面轉成結構化資料 content/laws.json，供「法例」分頁閱讀、搜尋和無標註匯出。

用法（在專案根目錄）：python3 -I tools/build_laws.py
來源是 sources/html/ 內已下載的公報「列印模式」頁面（不可信的下載內容：只用 HTMLParser 讀文字，不執行任何東西）。

每部法例輸出：
  arts    條：[{n, x, tp, sec, b}]（條號數字、標籤、主題、所屬部分、起始區塊索引）
  blocks  區塊：{t, x, ...}
    t = art（條號標題）| chap（編／章／節）| h（其他標題）| p（段）| li | table | img | hr | note（公報編者註）
    ai      所屬條在 arts 的索引（art 以外的區塊）
    ci      所屬章節路徑的索引
  chaps   章：[{x, tp, lv, sec, path}]
  secs    部分（條號重新起算時分段）：[{title}]
  notes   公報編者註的數目；flags 結尾星號的數目（兩者在匯出時都不輸出）
  fl      帶星號的條文按隨後的註記下：R 已廢止、N 不生效、A 附加、P 重新公布、C 已更改（只有帶星號的區塊才有）
"""
import html
import json
import re
import shutil
import sys
from datetime import date as _date
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import make_print as mp  # noqa: E402  （沿用 extract／sanitize：切出正文、移除 script 與樣式）

CN = "一二三四五六七八九十百千零〇"
ART_RE = re.compile(r"^第([%s]+)(?:-([A-Z]))?條(?:-([A-Z]))?$" % CN)   # 第五十四-A條、第54條-A 兩種寫法（附加條）
ART_PAIR_RE = re.compile(r"^(第[%s]+條)(?:及|至)(第[%s]+條)$" % (CN, CN))
ART_AMEND_RE = re.compile(r"^(第[%s]+條)\s*[—－–-]{1,2}\s*(\S.*)$" % CN)
ANNEX_RE = re.compile(r"^(附件[%s]+|表[%s]+(?:及表[%s]+)?)$" % (CN, CN, CN))   # 附件一、表一、表五及表六：當第二章級標題，進目錄
CHAP_RE = re.compile(r"^第([%s]+)(編|部分|部|分|章|節|卷|標)$" % CN)
ORD_RE = re.compile(r"^[一二三四五六七八九十百]+、")
NOTE_RE = re.compile(r"^[*＊]+$|^[*＊]+\s*(?:已更改|已廢止|不生效|附加|已被|請查閱)|本法規的內容已被.*重新公布|^\[?葡文版本\]?$|^返回頂部$|^頂端$|^註[：:]\s*第\d+/\d{4}號")
# 「請查閱：」之後的公告清單（紅字註的延續）：頁面用單格表格排，不是法例的表格
NOTE_LIST_RE = re.compile(r"第\d+/\d{4}號(?:行政長官公告|決議)\s*[-－—]\s*(?:命令公佈|通過)")
FLAG_RE = re.compile(r"(?<=[。；，：）])[*＊]+|[*＊]+$")   # 段末，或緊跟標點之後的公報星號
NOTE_STARS_RE = re.compile(r"^([*＊]+)\s*(.*)$")         # 編者註開頭的星號（一個或兩個）和它的文字
# 帶星號的條文配上隨後的註之後，記在區塊的 fl：R 已廢止、N 不生效、A 附加、P 重新公布、C 已更改。
# 匯出時 R、N 寫成「［廢止］」「［不生效］」（官方重新公布本《通則》的寫法），其餘不輸出。
NOTE_KIND = (("已廢止", "R"), ("不生效", "N"), ("附加", "A"), ("已被", "P"), ("重新公布", "P"), ("已更改", "C"))
IMG_SRC = {
    "utm-staff": {"https://images.bo.dsaj.gov.mo//bo/i/2026/35/Images_despce2072026001.jpeg": ("sources/img/formula100.jpeg", "utm-staff-1.jpeg"),
                  "https://images.bo.dsaj.gov.mo//bo/i/2026/35/Images_despce2072026002.jpeg": ("sources/img/formula102.jpeg", "utm-staff-2.jpeg")},
    "csstatute": {"https://images.bo.dsaj.gov.mo//bo/i/2026/04/Images_despce0242026001.jpeg": ("sources/img/csstatute/formula-176.jpeg", "csstatute-1.jpeg"),
                  "https://images.bo.dsaj.gov.mo//bo/i/2026/04/Images_despce0242026002.jpeg": ("sources/img/csstatute/formula-178-4.jpeg", "csstatute-2.jpeg"),
                  "https://images.bo.dsaj.gov.mo//bo/i/2026/04/Images_despce0242026003.jpeg": ("sources/img/csstatute/formula-178-5.jpeg", "csstatute-3.jpeg")},
}
H2 = r"<(h1|h2)>\s*澳 門 特 別 行 政 區\s*</\1>"
BO = "https://bo.dsaj.gov.mo/bo/i/"
LAWS = [
    {"id": "constitution", "no": "14.1", "title": "中華人民共和國憲法", "short": "憲法", "level": "P2", "expect": 138,
     "cite": "1982 年 12 月 4 日第五屆全國人民代表大會第五次會議通過；其後附 1988、1993、1999、2004、2018 年五次修正案（公報文本，未整合）",
     "src": "sources/html/constitution/constituicaocn-default-print.utf8.html", "url": BO + "1999/constituicaocn/default.asp",
     "mode": "markers", "start": r"<h1>中華人民共和國憲法</h1>", "end": r"<hr>\s*<h1>\s*<a[^>]*>\s*\[葡文版本\]", "amend": True},
    {"id": "basiclaw", "no": "14.2", "title": "中華人民共和國澳門特別行政區基本法", "short": "基本法", "level": "P1", "expect": 145,
     "cite": "1993 年 3 月 31 日第八屆全國人民代表大會第一次會議通過，1999 年 12 月 20 日起實施",
     "src": "sources/html/basiclaw/leibasicacn-default-print.utf8.html", "url": BO + "1999/leibasicacn/default.asp",
     "mode": "printer", "start": r"<h1>中華人民共和國澳門特別行政區基本法</h1>", "end": r"<h3>\s*中華人民共和國澳門特別行政區區旗圖案\s*</h3>"},
    {"id": "cpa", "no": "14.3", "title": "行政程序法典", "short": "法典", "level": "P0", "expect": 176,
     "cite": "十月十一日第 57/99/M 號法令核准",
     "src": "sources/html/cpa/codpa001-print.utf8.html", "url": BO + "99/41/codpacn/codpa001.asp",
     "mode": "printer", "start": r"<h2>\s*<a [^>]*>\s*<img[^>]*>\s*</a>\s*行政程序法典\s*</h2>", "end": r"<h3>\s*<nobr>"},
    {"id": "helaw", "no": "14.4", "title": "高等教育制度", "short": "高教制度", "level": "P1", "expect": 65,
     "cite": "第 10/2017 號法律（經第 2/2022 號法律修改）",
     "src": "sources/html/helaw/lei10_cn-print.utf8.html", "url": BO + "2017/32/lei10_cn.asp", "mode": "printer", "start": H2},
    {"id": "hereg", "no": "14.5", "title": "高等教育規章", "short": "高教規章", "level": "P2", "expect": 53,
     "cite": "第 18/2018 號行政法規",
     "src": "sources/html/hereg/regadm18_cn-print.utf8.html", "url": BO + "2018/32/regadm18_cn.asp", "mode": "printer", "start": H2},
    {"id": "utm-law", "no": "14.6", "title": "澳門旅遊大學法律制度", "short": "大學法律制度", "level": "P0", "expect": 18,
     "cite": "第 4/2024 號法律",
     "src": "sources/html/utm-law/lei04_cn-print.utf8.html", "url": BO + "2024/08/lei04_cn.asp", "mode": "printer", "start": H2},
    {"id": "utm-charter", "no": "14.7", "title": "澳門旅遊大學章程", "short": "大學章程", "level": "P0", "expect": 56,
     "cite": "第 11/2024 號行政法規",
     "src": "sources/html/utm-charter/regadm11_cn-print.utf8.html", "url": BO + "2024/13/regadm11_cn.asp", "mode": "printer", "start": H2},
    {"id": "utm-staff", "no": "14.8", "title": "澳門旅遊大學人員通則", "short": "人員通則", "level": "P0", "expect": 236,
     "cite": "第 207/2026 號行政長官批示核准",
     "src": "sources/html/utm-staff/despce_cn-print.utf8.html", "url": BO + "2026/35/despce_cn.asp",
     "mode": "printer", "start": H2, "end": r"<h2>\s*第208/2026號行政長官批示\s*</h2>"},
    {"id": "proc-law", "no": "14.9", "title": "公共採購法", "short": "採購法", "level": "P0", "expect": 152,
     "cite": "第 10/2025 號法律",
     "src": "sources/html/proc-law/lei10_cn-print.utf8.html", "url": BO + "2025/30/lei10_cn.asp", "mode": "printer", "start": H2},
    {"id": "proc-reg", "no": "14.10", "title": "公共採購法施行細則", "short": "採購細則", "level": "P0", "expect": 69,
     "cite": "第 19/2026 號行政法規",
     "src": "sources/html/proc-reg/regadm19_cn-print.utf8.html", "url": BO + "2026/28/regadm19_cn.asp", "mode": "printer", "start": H2},
    {"id": "csstatute", "no": "14.11", "title": "澳門公共行政工作人員通則", "short": "公職通則", "level": "P1", "expect": 358,
     "cite": "十二月二十一日第 87/89/M 號法令核准（公報整合頁面，已含第 9/2026 號法律對第 92 條的修改）",
     "src": "sources/html/csstatute/estatuto_cn-print.utf8.html", "url": BO + "89/51/estatuto_cn.asp",
     "mode": "printer", "start": r"<h2>\s*澳門公共行政工作人員通則\s*</h2>"},
    {"id": "career", "no": "14.12", "title": "公務人員職程制度", "short": "職程制度", "level": "P1", "expect": 82,
     "cite": "第 14/2009 號法律（經第 12/2015、第 4/2017、第 2/2021、第 1/2023 號法律修改）",
     "src": "sources/html/career/lei14_cn-print.utf8.html", "url": BO + "2009/31/lei14_cn.asp", "mode": "printer", "start": H2},
    {"id": "eval31", "no": "14.13", "title": "公共行政工作人員的工作表現評核一般制度", "short": "評核制度", "level": "P2", "expect": 28,
     "cite": "第 31/2004 號行政法規",
     "src": "sources/html/eval31/regadm31_cn-print.utf8.html", "url": BO + "2004/34/regadm31_cn.asp", "mode": "printer", "start": H2},
    {"id": "eval8", "no": "14.14", "title": "公共行政工作人員工作表現評核原則", "short": "評核原則", "level": "P2", "expect": 9,
     "cite": "第 8/2004 號法律",
     "src": "sources/html/eval8/lei08_cn-print.utf8.html", "url": BO + "2004/33/lei08_cn.asp", "mode": "printer", "start": H2},
]

BLOCK = {"p": "p", "div": "p", "center": "p", "blockquote": "p", "address": "p", "li": "li", "dt": "p", "dd": "p",
         "h1": "h1", "h2": "h2", "h3": "h3", "h4": "h4", "h5": "h5", "h6": "h6"}


def cn2int(s):
    d = {"零": 0, "〇": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
    total, num = 0, 0
    for ch in s:
        if ch in d:
            num = d[ch]
        elif ch == "十":
            total, num = total + (num or 1) * 10, 0
        elif ch in "百千":
            total, num = total + (num or 1) * (100 if ch == "百" else 1000), 0
    return total + num


def norm(s):
    """<br> 記成 \\n：兩邊都是中文時直接相接，否則當空格；其餘空白合併。"""
    s = s.replace("\xa0", " ")
    s = re.sub(r"(?<=[\u2000-\u9fff\uff00-\uffef])\n(?=[\u2000-\u9fff\uff00-\uffef])", "", s)
    s = s.replace("\n", " ")
    return re.sub(r"[ \t\r\f\v]+", " ", s).strip()


def is_note(x):
    if NOTE_RE.search(x):
        return True
    return "請查閱：" in x and len(x) < 90 and not ORD_RE.match(x)


class Reader(HTMLParser):
    """把正文 HTML 拆成區塊：段落、標題、表格（逐格）、圖片。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks, self.buf, self.kind = [], [], "p"
        self.table, self.row, self.cell, self.depth, self.skip = None, None, None, 0, 0

    def flush(self):
        x = norm(html.unescape("".join(self.buf)))
        if x:
            self.blocks.append({"t": self.kind, "x": x})
        self.buf = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "style"):
            self.skip += 1
            return
        if tag == "table":
            if self.depth:                     # 巢狀表格：併入目前儲存格
                self.depth += 1
                return
            self.flush()
            self.depth, self.table = 1, {"t": "table", "rows": []}
            self.row = self.cell = None
        elif tag == "tr" and self.depth == 1:
            self.row = []
            self.table["rows"].append(self.row)
            self.cell = None
        elif tag in ("td", "th") and self.depth == 1 and self.row is not None:
            self.cell = {"x": "", "cs": int(a.get("colspan") or 1), "rs": int(a.get("rowspan") or 1), "h": 1 if tag == "th" else 0}
            self.row.append(self.cell)
        elif tag == "br":
            self.put("\n")
        elif tag == "img":
            self.flush()
            self.blocks.append({"t": "img", "x": a.get("src") or ""})
        elif tag == "hr":
            self.flush()
            self.blocks.append({"t": "hr", "x": ""})
        elif tag in BLOCK:
            self.flush()
            self.kind = BLOCK[tag]

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
            return
        if tag == "table" and self.depth:
            self.depth -= 1
            if not self.depth:
                self.blocks.append(self.table)
                self.table, self.row, self.cell, self.kind = None, None, None, "p"
        elif tag in ("td", "th"):
            self.cell = None
        elif tag in BLOCK:
            self.flush()
            self.kind = "p"

    def put(self, s):
        if self.skip:
            return
        if self.cell is not None:
            self.cell["x"] += s
        else:
            self.buf.append(s)

    def handle_data(self, data):
        self.put(data)


H = ("h1", "h2", "h3", "h4", "h5", "h6")


def structure(raw, law):
    """給區塊標上條號、章節、部分；辨認編者註；去掉星號，並按隨後的註記下 fl（R 已廢止、N 不生效……）。"""
    out, arts, chaps, secs = [], [], [], []
    sec, main_prev, main_suf, ai, path = 0, None, "", None, []
    in_quote = sec_fresh = seen_art = False
    n_notes = n_flags = 0
    pending = []            # 自上一個編者註以來帶星號的區塊或表格格：[(目標, 星數)]
    stars = []              # 現在這個區塊帶的星號（每個配對一個數字：1 或 2）
    i = 0

    def emit(nb):
        out.append(nb)
        for s in stars:
            pending.append((nb, s))
    while i < len(raw):
        b = dict(raw[i])
        x, t = b.get("x", ""), b["t"]
        if t == "img":
            if x.startswith("/static/lawimg/"):
                out.append(b)
            i += 1
            continue
        if t == "table":
            cells = [c for row in b["rows"] for c in row]
            if len(cells) == 1 and NOTE_LIST_RE.search(cells[0].get("x", "")):
                n_notes += 1                     # 「請查閱：」的公告清單：印務局的編者註
                pending = [(tgt, s) for tgt, s in pending if s != 1]     # 它就是前面帶一個星號的標題的註
                i += 1
                continue
            for row in b["rows"]:
                for c in row:
                    for m in FLAG_RE.finditer(c["x"]):
                        pending.append((c, len(m.group(0))))
                    c["x"] = norm(html.unescape(re.sub(r"[*＊]+", "", c["x"])))
            b["rows"] = [[c for c in row if c["x"]] for row in b["rows"]]
            b["rows"] = [row for row in b["rows"] if row]
            if b["rows"]:
                b["ai"], b["ci"] = ai, max(0, len(path) - 1)
                out.append(b)
            i += 1
            continue
        if t == "hr":
            out.append(b)
            i += 1
            continue
        # 修正案寫法：「第X條 —— 內容」整段一行 → 拆成條號標題和一段。只接續前一條或重新起算的才算；其餘（例如修正案內列出的新增條文）當一般段落。
        if law.get("amend") and t == "p":
            m = ART_AMEND_RE.match(x)
            if m:
                n = cn2int(m.group(1)[1:-1])
                if main_prev is None or n <= main_prev or n == main_prev + 1:
                    raw = raw[:i] + [{"t": "h3", "x": m.group(1)}, {"t": "p", "x": m.group(2)}] + raw[i + 1:]
                    continue
        heading = t in H
        if not seen_art and x == "目錄":                 # 頁面自帶的目錄：到下一條橫線為止，不當正文
            while i < len(raw) and raw[i]["t"] != "hr":
                i += 1
            out.append({"t": "nav", "x": ""})
            continue
        if is_note(x):
            n_notes += 1
            m_nt = NOTE_STARS_RE.match(x)
            kind = next((k for w, k in NOTE_KIND if w in m_nt.group(2)), "") if m_nt else ""
            if kind and pending:                    # 這個註屬於自上一個註以來、同樣星數的條文
                keep = []
                for tgt, s in pending:
                    if s == len(m_nt.group(1)):
                        tgt["fl"] = kind if tgt.get("fl") not in ("R", "N") else tgt["fl"]     # 既改過又廢止的，記廢止
                    else:
                        keep.append((tgt, s))
                pending = keep
            i += 1
            continue
        stars = [len(m.group(0)) for m in FLAG_RE.finditer(x)]
        x = FLAG_RE.sub("", x)
        if stars:
            n_flags += 1
        if not x:
            i += 1
            continue
        if x.startswith("“") and ART_RE.match(x[1:]):   # 引用其他法規的條文開始（「修改……如下：“第X條」）
            in_quote = True
        closes = in_quote and x.endswith("”")
        m_chap, m_art, m_pair = CHAP_RE.match(x), ART_RE.match(x), ART_PAIR_RE.match(x)
        m_annex = ANNEX_RE.match(x)
        if (m_chap or m_annex) and heading:
            lv = 2 if m_annex else {"編": 1, "部分": 1, "部": 1, "分": 1, "卷": 1, "標": 1, "章": 2, "節": 3}[m_chap.group(2)]
            path = [q for q in path if q[0] < lv]
            path.append((lv, x))
            tp = ""
            if i + 1 < len(raw) and raw[i + 1]["t"] in H and _topic_ok(raw[i + 1].get("x", "")):
                tp = FLAG_RE.sub("", raw[i + 1]["x"])
                i += 1
            emit({"t": "chap", "x": x, "tp": tp, "lv": lv, "ci": len(path) - 1, "sec": sec, "ai": ai})
            chaps.append({"x": x, "tp": tp, "lv": lv, "sec": sec, "path": [q[1] for q in path], "b": len(out) - 1})
        elif law.get("amend") and heading and "修正案" in x and out and out[-1]["t"] == "hr" and seen_art:
            sec += 1                                         # 橫線之後的「憲法修正案」：新的部分
            sec_fresh = True
            title = x
            while i + 1 < len(raw) and raw[i + 1]["t"] in H and len(FLAG_RE.sub("", raw[i + 1].get("x", ""))) <= 60 and not ART_RE.match(FLAG_RE.sub("", raw[i + 1].get("x", ""))):
                i += 1
                title += raw[i]["x"]
            secs.append({"title": title})
            emit({"t": "h3", "x": x, "sec": sec, "ci": len(path) - 1})
        elif (m_art or m_pair) and not x.startswith("“"):
            n = cn2int(m_pair.group(1)[1:-1]) if m_pair else cn2int(m_art.group(1))
            n2 = cn2int(m_pair.group(2)[1:-1]) if m_pair else None
            suf = ((m_art.group(2) or m_art.group(3)) if m_art else "") or ""
            key, prev_key = (n, suf), (main_prev, main_suf)     # 條序：第54條 → 第54-A條 → 第55條
            quoted = in_quote and not (main_prev is not None and n == main_prev + 1 and not suf)   # 引文裡的條號不是本法的條
            if quoted:
                emit({"t": "h3", "x": x, "ai": ai, "ci": max(0, len(path) - 1)})
            else:
                if seen_art and not sec_fresh and main_prev is not None and key <= prev_key:   # 條號重新起算：新的部分
                    sec += 1
                    title = ""
                    for back in range(len(out) - 1, max(-1, len(out) - 9), -1):
                        pb = out[back]
                        if pb["t"] in H and len(pb["x"]) <= 80 and pb["x"] != "———":
                            title = pb["x"]
                            break
                    secs.append({"title": title or "第 %d 部分" % (sec + 1)})
                sec_fresh = False
                seen_art = True
                main_prev, main_suf = (n2, "") if n2 is not None else (n, suf)
                tp = ""
                if i + 1 < len(raw) and raw[i + 1]["t"] in H and _topic_ok(raw[i + 1].get("x", "")):
                    tp = FLAG_RE.sub("", raw[i + 1]["x"])
                    i += 1
                emit({"t": "art", "x": x, "n": n, "n2": n2, "suf": suf, "tp": tp, "sec": sec, "ci": max(0, len(path) - 1)})
                arts.append({"n": n, "n2": n2, "suf": suf, "x": x, "tp": tp, "sec": sec, "b": len(out) - 1})
                ai = len(arts) - 1
        else:
            if ai is not None:
                b["ai"] = ai
            if path:
                b["ci"] = len(path) - 1
            b["x"] = x
            emit(b)
        if closes:
            in_quote = False
        i += 1
    return out, arts, chaps, secs, n_notes, n_flags


def _topic_ok(x):
    """條號或章號後面的短標題就是主題。"""
    x = FLAG_RE.sub("", x or "")
    return bool(x) and len(x) <= 40 and not CHAP_RE.match(x) and not ANNEX_RE.match(x) and not ART_RE.match(x) and not is_note(x) and x != "———"


def build():
    laws_out, report = [], []
    imgdir = ROOT / "static/lawimg"
    imgdir.mkdir(parents=True, exist_ok=True)
    for law in LAWS:
        t = (ROOT / law["src"]).read_text(encoding="utf-8", errors="replace")
        job = {"id": law["id"], "mode": law["mode"], "start": law.get("start"), "end": law.get("end")}
        imgs = IMG_SRC.get(law["id"], {})
        frag, _ = mp.sanitize(mp.extract(t, job), False, tuple(imgs))
        for src_url, (local, name) in imgs.items():
            if src_url in frag:
                dst = imgdir / name
                if not dst.exists():
                    shutil.copy2(ROOT / local, dst)
                frag = frag.replace('src="%s"' % src_url, 'src="%s"' % ("/static/lawimg/" + name))
        r = Reader()
        r.feed(frag)
        r.close()
        r.flush()
        blocks, arts, chaps, secs, n_notes, n_flags = structure(r.blocks, law)
        covered = set()
        for a in arts:
            covered.update(range(a["n"], (a["n2"] or a["n"]) + 1))
        missing = sorted(set(range(1, law["expect"] + 1)) - covered)
        n_suf = sum(1 for a in arts if a["suf"])                      # 附加條（第X-A條）：不在 1…expect 之內，另外點算
        meta = {k: law[k] for k in ("id", "no", "title", "short", "level", "cite", "url")}
        meta.update({"arts": arts, "chaps": chaps, "secs": secs, "blocks": blocks, "n_notes": n_notes, "n_flags": n_flags,
                     "chars": sum(len(b.get("x", "")) for b in blocks) + sum(len(c["x"]) for b in blocks if b["t"] == "table" for row in b["rows"] for c in row)})
        laws_out.append(meta)
        report.append((law["id"], len(blocks), len(arts), law["expect"], missing, len(chaps), len(secs), n_notes, n_flags,
                       sum(1 for b in blocks if b["t"] == "table"), sum(1 for b in blocks if b["t"] == "img"), meta["chars"]))
        if n_suf:
            print("附加條：%-11s %d 條（%s）" % (law["id"], n_suf, "、".join(a["x"] for a in arts if a["suf"])))
    out = ROOT / "content/laws.json"
    out.write_text(json.dumps({"built": _date.today().isoformat(), "laws": laws_out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("%-12s %6s %5s %5s %-14s %4s %4s %5s %5s %4s %4s %7s" % ("法例", "區塊", "條數", "預期", "缺的條號", "章", "部分", "編者註", "星號", "表格", "圖", "字數"))
    for row in report:
        print("%-12s %6d %5d %5d %-14s %4d %4d %5d %5d %4d %4d %7d" % (row[0], row[1], row[2], row[3], (str(row[4]) if row[4] else "無")[:14], row[5], row[6], row[7], row[8], row[9], row[10], row[11]))
    print("輸出：", out, "（%.1f MB）" % (out.stat().st_size / 1048576))


if __name__ == "__main__":
    build()
