#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""verify_focus.py — 核對路徑表每天的 focus（從路徑表點進速查地圖時要高亮的當日範圍）。

核對三件事：
1. focus 跟當天 task 的文字對得上：條號範圍、重點章、小節名都要出現在任務文字裡；focus 指的課程要在當天的 docs 裡
   （或是 laws 裡沒有速查地圖的法規）；scope 只可以是 all（整個考試範圍）。
2. 條號範圍跟 laws.json（公報頁面轉出的編章結構）對得上：範圍裡沒有缺的條號；起點是某一章或某一節的第一條，
   終點是某一章或某一節的最後一條。
3. sec（小節）是那篇速查地圖裡確實有的標題；chapters（重點章）是那部法例裡確實有的章。

用法（在專案根目錄）：python3 -I tools/verify_focus.py content
全部過關回傳 0；有一處不對就列出來，回傳 1。"""
import json
import re
import sys
from pathlib import Path

CN = "零一二三四五六七八九十"


def cn(n):
    """1 → 一、10 → 十、23 → 二十三（章標用）"""
    if n < 10:
        return CN[n]
    if n < 100:
        return (CN[n // 10] if n >= 20 else "") + "十" + (CN[n % 10] if n % 10 else "")
    h, r = divmod(n, 100)
    return CN[h] + "百" + (("零" + CN[r]) if 0 < r < 10 else (cn(r) if r else ""))


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    if len(sys.argv) != 2:
        raise SystemExit("用法：verify_focus.py <content 目錄>")
    root = Path(sys.argv[1])
    plan = load(root / "plan.json")
    laws = {l["id"]: l for l in load(root / "laws.json")["laws"]}
    files = {d["id"]: d["file"] for d in load(root / "index.json") if d.get("file")}
    bad, total = [], 0
    for stage in plan["stages"]:
        for day in stage["days"]:
            if day.get("scope") not in (None, "all"):                  # scope＝"all"：這一天練整個考試範圍（定位訓練抽題用）
                bad.append("D%d：scope 只可以是 all，現在是 %s" % (day["d"], day["scope"]))
            elif day.get("scope") == "all" and (day.get("focus") or day.get("laws")):
                bad.append("D%d：已經是整個考試範圍，還寫了 focus 或 laws" % day["d"])
            for law in day.get("laws", []):                             # laws＝沒有速查地圖、直接連到法例原文的法規
                total += 1
                if law not in laws:
                    bad.append("D%d：laws 裡的 %s 不在 laws.json" % (day["d"], law))
                else:
                    print("%-18s 原文：%s（%d 個條號）" % ("D%d %s" % (day["d"], law), laws[law]["title"], len(laws[law]["arts"])))
            for doc, f in (day.get("focus") or {}).items():
                total += 1
                tag = "D%d %s" % (day["d"], doc)
                # focus 指向當天的速查地圖（docs），或是 laws 裡沒有速查地圖的法規（只有定位訓練用它換算條號範圍）
                if doc not in day["docs"] and doc not in day.get("laws", []):
                    bad.append("%s：focus 指向的課程不在當天的 docs 或 laws 裡" % tag)
                law = laws.get(doc)
                for lo, hi in f.get("ranges", []):
                    if ("%d–%d" % (lo, hi)) not in day["task"]:
                        bad.append("%s：第 %d–%d 條不在任務文字裡" % (tag, lo, hi))
                    if not law:
                        bad.append("%s：laws.json 沒有這部法例" % tag)
                        continue
                    heads = sorted((c for c in law["chaps"] if c["lv"] in (2, 3)), key=lambda c: c["b"])   # 章（lv 2）和節（lv 3）
                    groups = []                      # [[所屬的章或節, [這一單位的條, …]], …]，按公報的文序
                    for a in sorted(law["arts"], key=lambda x: x["b"]):
                        u = next((h for h in reversed(heads) if h["b"] < a["b"]), None)
                        if groups and groups[-1][0] is u:
                            groups[-1][1].append(a)
                        else:
                            groups.append([u, [a]])
                    hit = [g for g in groups if lo <= g[1][-1]["n"] and g[1][0]["n"] <= hi]   # 跟範圍有交集的單位
                    nums = [a["n"] for g in hit for a in g[1]]
                    gap = [x for x in range(lo, hi + 1) if x not in nums]
                    if gap:
                        bad.append("%s：第 %d–%d 條裡有缺的條號 %s" % (tag, lo, hi, gap))
                    if not hit or hit[0][1][0]["n"] != lo:
                        bad.append("%s：第 %d 條不是任何一章或一節的第一條" % (tag, lo))
                    if not hit or hit[-1][1][-1]["n"] != hi:
                        bad.append("%s：第 %d 條不是任何一章或一節的最後一條" % (tag, hi))
                    print("%-18s 第 %d–%d 條 ＝ %s" % (tag, lo, hi, "、".join("／".join(g[0]["path"]) if g[0] else "（第一章之前）" for g in hit)))
                for c in f.get("chapters", []):
                    name = "第" + cn(c) + "章"
                    listed = [int(x) for grp in re.findall(r"第\s*([\d、，,\s]+?)\s*章", day["task"]) for x in re.findall(r"\d+", grp)]
                    if c not in listed:
                        bad.append("%s：任務文字裡沒有第 %d 章" % (tag, c))
                    ch = [h for h in law["chaps"] if h["lv"] == 2 and h["x"] == name] if law else []
                    if not ch:
                        bad.append("%s：法例裡沒有%s" % (tag, name))
                        continue
                    print("%-18s %s「%s」" % (tag, name, ch[0]["tp"]))
                if f.get("sec"):
                    if f["sec"] not in day["task"]:
                        bad.append("%s：小節「%s」不在任務文字裡" % (tag, f["sec"]))
                    path = root / files.get(doc, "（沒有這一篇）")
                    if not path.is_file():
                        bad.append("%s：找不到速查地圖 %s" % (tag, files.get(doc)))
                        continue
                    titles = re.findall(r"^#{2,4}\s+(.+?)\s*$", path.read_text(encoding="utf-8"), re.M)
                    found = [t for t in titles if f["sec"] in t]
                    if not found:
                        bad.append("%s：速查地圖裡沒有含「%s」的標題" % (tag, f["sec"]))
                        continue
                    print("%-18s 小節「%s」" % (tag, found[0]))
    if bad:
        print("\n不對的地方：")
        for x in bad:
            print("  ✗", x)
        raise SystemExit(1)
    print("\n%d 項全部過關（條號範圍、重點章、小節、laws）" % total)


if __name__ == "__main__":
    main()
