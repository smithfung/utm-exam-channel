#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""verify_cards.py — 題卡核對與合併（content/cards-law.json）。

每張題卡都要過四關：
  1. 引文（quote）原樣出現在來源純文字（sources/txt/<法規>.txt）的第 line 行；
  2. 引文在 content/laws.json 裡所屬的條，條號（含 -A 這類附加條的字母）等於 ref 的條號；
  3. ref 的款（①②③）等於引文所在的款；ref 的項（（一）、a）等於引文所在或其上方最近的項；
  4. 題目、答案裡沒有整個繁體語料從未出現過的字（用來抓簡體字，只是提示）。

憲法、基本法的款沒有「一、二、」標記，只能按段落粗數；粗數對不上的列為「待看」，要人眼對一次。

用法：
  python3 -I tools/verify_cards.py --draft <草稿目錄> <輸出.json>   合併草稿、核對，全部過關才寫出
  python3 -I tools/verify_cards.py --check <cards-law.json>        只核對既有檔案
"""
import glob
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TXT = {"constitution": "constitution-gazette.txt", "basiclaw": "basiclaw.txt", "helaw": "helaw.txt", "hereg": "hereg.txt",
       "csstatute": "csstatute.txt", "career": "career.txt", "eval31": "eval31.txt", "eval8": "eval8.txt"}
ORDER = list(TXT)                                       # 與考試範圍 14.1、14.2、14.4、14.5、14.11–14.14 的次序一致
CN = "零〇一二三四五六七八九十百"
D = CN[1:-1]
CIRC = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
DIGIT = {"零": 0, "〇": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
MARK = re.compile(r"^([%s]+)、" % D)
ITEM = re.compile(r"^(?:（(?P<c1>[%s]+|[a-z0-9]+)）|\((?P<c2>[a-z0-9]+|[%s]+)\)|(?P<c3>[a-z0-9]+)）|(?P<c4>\d+)[.．、])" % (D, D))
REF = re.compile(r"^(?P<name>\S+)\s+(?P<art>\d+)(?:-(?P<suf>[A-Z]))?(?P<para>[①-⑳]?)(?P<items>(?:[（(](?:[%s]+|[a-z]|\d+)[)）]|[a-z]）)*)$" % D)
ANNEX_HEAD = re.compile(r"^(附件[%s]+|表[%s]+(?:及表[%s]+)?)$" % (D, D, D))
ANNEX = re.compile(r"^(?P<name>\S+)\s+(?P<x>附件[%s]*(?:修正案)?|表[%s]+)$" % (D, D))
CONFIRMED = {("constitution", 93, 4)}       # 粗數對不上、已逐段人眼核對過的款號（憲法第九十三條第二款的「主席，副主席若干人，委員若干人。」各佔一行）
FINAL = re.compile(r"[。；：﹕:！？]|[。；！？][”」』）)]$|[。；]$")


def cn2int(s):
    """中文數字轉整數（條號、款號用）。"""
    total, cur = 0, 0
    for ch in s:
        if ch in DIGIT:
            cur = DIGIT[ch]
        elif ch == "十":
            total += (cur or 1) * 10
            cur = 0
        elif ch == "百":
            total += (cur or 1) * 100
            cur = 0
    return total + cur


def int2cn(n):
    """1→一、10→十、11→十一、20→二十、25→二十五。"""
    if n < 10:
        return D[n - 1]
    if n < 20:
        return "十" + (D[n - 11] if n > 10 else "")
    return D[n // 10 - 1] + "十" + (D[n % 10 - 1] if n % 10 else "")


def item_key(tok):
    """項的標記 → (種類, 值)：中文數字、拉丁字母、阿拉伯數字。"""
    if tok[0] in DIGIT:
        return "n", cn2int(tok)
    return ("l", tok.lower()) if tok[0].isalpha() else ("d", int(tok))


def item_show(tok):
    """照公報的寫法：（一）用全形括號；a）只有右括號。"""
    if tok[0] in DIGIT or tok[0].isdigit():
        return "（%s）" % (int2cn(int(tok)) if tok.isdigit() and len(tok) < 3 and int(tok) <= 99 else tok)
    return "%s）" % tok.lower()


def parse_ref(ref):
    """ref → dict：統一後的寫法、條號、附加條字母、款、項。附件、表格的 ref 只統一寫法。"""
    ref = ref.strip()
    out = {"ref": ref, "art": None, "suf": "", "para": 1, "items": [], "annex": None}
    m = ANNEX.match(ref)
    if m:
        out.update(ref="%s %s" % (m.group("name"), m.group("x")), annex=m.group("x"))
        return out
    m = REF.match(ref)
    if not m:
        out["ref"] = "?? " + ref
        out["bad"] = "看不懂的 ref"
        return out
    toks = re.findall(r"[（(]([%s]+|[a-z]|\d+)[)）]|([a-z])）" % D, m.group("items"))
    toks = [a or b for a, b in toks]
    out.update(ref="%s %s%s%s%s" % (m.group("name"), m.group("art"), ("-" + m.group("suf")) if m.group("suf") else "",
                                    m.group("para"), "".join(item_show(t) for t in toks)),
               art=int(m.group("art")), suf=m.group("suf") or "", para=CIRC.index(m.group("para")) + 1 if m.group("para") else 1,
               items=[item_key(t) for t in toks])
    return out


class Law:
    """條文結構取自 content/laws.json（由官方頁面轉成，一段一個區塊）；引文另對 sources/txt 的指定行。"""

    def __init__(self, root, law, data):
        self.txt = (root / "sources" / "txt" / TXT[law]).read_text(encoding="utf-8").replace("\r", "").split("\n")
        self.blocks = data["blocks"]
        self.arts = {a["b"]: a for a in data["arts"]}
        self.end, cur = {}, None
        for i, b in enumerate(self.blocks):
            if b["t"] in ("art", "chap"):
                if cur is not None:
                    self.end[cur] = i
                cur = i if b["t"] == "art" else None
        if cur is not None:
            self.end[cur] = len(self.blocks)

    def where(self, bi):
        """引文所在的區塊 → (條, 款, 最近的項, 這一條是否用「一、二、」標款)。"""
        ai = next((i for i in range(bi, -1, -1) if self.blocks[i]["t"] == "art"), None)
        if ai is None or ai not in self.arts:
            return None
        body = [b for b in self.blocks[ai + 1:self.end[ai]] if b["t"] in ("p", "li")]
        marked = any(MARK.match(b["x"].strip()) for b in body)
        para, item = 0, None
        for b in self.blocks[ai + 1:bi + 1]:
            if b["t"] not in ("p", "li"):
                continue
            x = b["x"].strip()
            it = ITEM.match(x)
            if it and not MARK.match(x):
                item = item_key(next(g for g in it.groups() if g))
                continue
            m = MARK.match(x)
            if m:
                para, item = cn2int(m.group(1)), None
            elif marked:
                para = max(para, 1)                 # 有標款的法規：引導句是第一款
            elif item is not None and not x.endswith(("。", "”")):
                pass                                # 沒有標款的法規：項以下未完的續行仍屬該項
            elif FINAL.search(x) or para == 0:
                para, item = para + 1, None
        return self.arts[ai], para, item, marked

    def annex_of(self, bi):
        """引文區塊上方最近的「附件一」「表二」標題（laws.json 把它們當第二章級標題）。"""
        for i in range(bi, -1, -1):
            b = self.blocks[i]
            if b["t"] == "chap" and ANNEX_HEAD.match(b["x"]):
                return b["x"], [c["x"] for c in self.blocks[i:bi] if c["t"] in ("h1", "h2", "h3", "h4") and "修正案" in c["x"]]
            if b["t"] == "art":
                return None, []
        return None, []

    def paragraphs(self, a):
        """把一條的段落逐段列出，給人眼核對款號用。"""
        rows, n = [], 0
        for b in self.blocks[a["b"] + 1:self.end[a["b"]]]:
            if b["t"] not in ("p", "li"):
                continue
            x = b["x"].strip()
            if MARK.match(x):
                n = cn2int(MARK.match(x).group(1))
            elif not ITEM.match(x):
                n += 1
            rows.append((MARK.match(x).group(0) if MARK.match(x) else ("[%d] " % n if not ITEM.match(x) else "      "), x))
        return rows


def load_corpus():
    """繁體語料的字集：公報純文字（簡體的人大版除外）、課程、既有題卡、詞庫。"""
    chars = set()
    for p in glob.glob(str(ROOT / "sources" / "txt" / "*.txt")) + glob.glob(str(ROOT / "content" / "docs" / "*.md")) + \
            glob.glob(str(ROOT / "content" / "*.json")):
        if p.endswith(("constitution-npc.txt", "laws.json", "cards-law.json")):
            continue
        chars |= set(Path(p).read_text(encoding="utf-8"))
    return chars


def verify(cards, root, corpus):
    bad, warn, laws = [], [], {}
    data = {l["id"]: l for l in json.loads((root / "content" / "laws.json").read_text(encoding="utf-8"))["laws"]}
    for c in cards:
        law = c["law"]
        if law not in TXT:
            bad.append((c, "不認識的法規：%s" % law))
            continue
        if law not in laws:
            laws[law] = Law(root, law, data[law])
        L = laws[law]
        q = (c.get("quote") or "").strip()
        no = c.get("line")
        if no is None and ":" in (c.get("src") or ""):       # 寫出的檔案把行號放在 src 的最後
            no = int(c["src"].rsplit(":", 1)[1])
        if not (isinstance(no, int) and 1 <= no <= len(L.txt)) or not q or q not in L.txt[no - 1]:
            alt = [i + 1 for i, x in enumerate(L.txt) if q and q in x]
            bad.append((c, "引文不在第 %s 行%s" % (no, "；在第 %s 行找到" % alt if alt else "；整份文本都找不到")))
            continue
        r = parse_ref(c["ref"])
        if r.get("bad"):
            bad.append((c, r["bad"]))
            continue
        c["_ref"] = r["ref"]
        found = [i for i, b in enumerate(L.blocks) if (b["t"] in ("p", "li") and q in b["x"]) or
                 (b["t"] == "table" and any(q in cell["x"] for row in b["rows"] for cell in row))]
        if not found:
            bad.append((c, "引文在 laws.json 裡找不到（可能跨段）"))
            continue
        if r["annex"]:
            hits = [(i,) + L.annex_of(i) for i in found]
            want = r["annex"].replace("修正案", "")
            ok = [h for h in hits if h[1] == want and bool(h[2]) == r["annex"].endswith("修正案")]
            if not ok:
                bad.append((c, "ref 寫%s，但引文上方最近的附件、表格標題是 %s" % (r["annex"], hits[0][1] or "（沒有）")))
            continue
        spots = [(i,) + L.where(i) for i in found if L.blocks[i]["t"] in ("p", "li")]
        same = [x for x in spots if (x[1]["n"], x[1].get("suf", "")) == (r["art"], r["suf"])]
        if not same:
            at = "、".join(sorted({x[1]["x"] for x in spots})) or "表格裡"
            bad.append((c, "條號不符：ref=%s，引文在%s" % (c["ref"], at)))
            continue
        if len(same) < len(spots):
            warn.append((c, "同一句也出現在其他條：%s" % "、".join(sorted({x[1]["x"] for x in spots} - {same[0][1]["x"]}))))
        _, a, para, item, marked = same[0]
        if para != r["para"] and (c["law"], a["n"], r["para"]) in CONFIRMED:
            pass
        elif para != r["para"]:
            (bad if marked else warn).append((c, "款%s：ref=%s，引文在第 %d 款%s" % (
                "不符" if marked else "待看", c["ref"], para, "" if marked else "（這一條沒有「一、二、」標款，按句末標點粗數）")))
            continue
        if r["items"] and item != r["items"][-1]:
            bad.append((c, "項不符：ref=%s，引文所在或上方最近的項是 %s" % (c["ref"], item)))
            continue
        if a.get("tp") and q in a["tp"]:
            warn.append((c, "引文只是條標題"))
        odd = sorted({ch for ch in c["q"] + c["a"] if "\u4e00" <= ch <= "\u9fff" and ch not in corpus})
        if odd:
            warn.append((c, "題目或答案有語料裡沒出現過的字：%s" % "".join(odd)))
        if re.search(r"第[%s\d]+條" % CN, c["q"]):
            warn.append((c, "題目出現了條號"))
    return bad, warn


def main(argv):
    if len(argv) == 4 and argv[1] == "--draft":
        cards, seen = [], set()
        for f in sorted(glob.glob(str(Path(argv[2]) / "*.json"))):
            for c in json.loads(Path(f).read_text(encoding="utf-8")):
                if (c["law"], c["q"]) in seen:
                    continue
                seen.add((c["law"], c["q"]))
                cards.append(dict(c))
        out = Path(argv[3])
    elif len(argv) >= 3 and argv[1] == "--check":
        cards, out = [], None
        for f in argv[2:]:
            if not f.startswith("--"):
                cards += [dict(c) for c in json.loads(Path(f).read_text(encoding="utf-8"))]
    else:
        print(__doc__)
        return 2
    bad, warn = verify(cards, ROOT, load_corpus())
    print("共 %d 張；不合格 %d；待看 %d" % (len(cards), len(bad), len(warn)))
    for c, msg in bad:
        print("✗ %s %s｜%s｜%s" % (c["law"], c.get("ref"), msg, c["q"][:28]))
    for c, msg in warn:
        print("？ %s %s｜%s｜%s" % (c["law"], c.get("ref"), msg, c["q"][:28]))
    if "--paras" in argv:                                 # 憲法、基本法：把待看的那幾條逐段列出
        data = {l["id"]: l for l in json.loads((ROOT / "content" / "laws.json").read_text(encoding="utf-8"))["laws"]}
        done = set()
        for c, msg in warn:
            if "款待看" not in msg or (c["law"], c["_ref"].split(" ")[1].rstrip("①②③④⑤⑥⑦⑧⑨")) in done:
                continue
            L = Law(ROOT, c["law"], data[c["law"]])
            for i, b in enumerate(L.blocks):
                if b["t"] in ("p", "li") and c["quote"] in b["x"]:
                    a = L.where(i)[0]
                    print("── %s %s（%s）｜%s" % (c["law"], a["x"], a.get("tp", ""), c["ref"]))
                    for tag, x in L.paragraphs(a):
                        print("   %s %s" % (tag, x[:60]))
                    done.add((c["law"], a["x"]))
    if out is None or bad:
        return 1
    cards.sort(key=lambda c: (ORDER.index(c["law"]), parse_ref(c["_ref"])["art"] or 0, c["_ref"], c.get("line", 0)))
    def close(a):
        a = a.strip().rstrip("。") if a.strip().endswith("。。") else a.strip()
        return a if len(a) <= 8 or a[-1] in "。？！…”」）)" else a + "。"
    final = [{"id": "L%03d" % (i + 1), "law": c["law"], "cat": c["cat"], "q": c["q"].strip(), "a": close(c["a"]), "ref": c["_ref"],
              "quote": c["quote"].strip(), "src": "sources/txt/%s:%s" % (TXT[c["law"]], c.get("line"))}
             for i, c in enumerate(cards)]
    out.write_text(json.dumps(final, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("已寫出 %s（%d 張）" % (out, len(final)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
