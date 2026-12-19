#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""verify_confuse.py — 核對定位訓練的「易混淆條號對照」（static/drill.js 裡的 CONFUSE）。

翻開答案時提示「容易跟哪一部法規第幾條混淆」。每一組是 [甲, 條, 乙, 條]，核對四件事：
1. 兩邊的條號都存在於 content/laws.json（公報頁面轉出的結構化原文；條號可帶附加字母，如 30-A；「16–30」是範圍，看頭尾兩條）。
2. 兩邊都不是公報標示「不生效」或整條「廢止」的條文。
3. 兩邊的條目（公報在條號後面用括號標出的主題）相同：的＝之，括號和空白不計。這種算「同條目」，
   多數是《人員通則》仿照《公職通則》寫的。
4. 條目不同的，必須列在下面的 READ 裡：那是逐對讀過兩邊條文、確認講的是同一件事之後才列入的，並記下核對當時兩邊的條目；
   laws.json 裡的條目跟紀錄不一樣時（例如換了整合頁），要重新讀過再改。
另外：同一部法規不跟自己配對、沒有重複的組，並印出題庫裡有多少張題卡用得上提示。

用法（在專案根目錄）：python3 -I tools/verify_confuse.py [content]  　　--list-read：印出「條目不同」各組目前的條目（訂成 READ 之用）
全部過關回傳 0；有一處不對就列出來，回傳 1。"""
import json
import re
import sys
from pathlib import Path

# 逐對讀過條文、確認講同一件事的組（條目不同，或其中一邊是範圍）：(甲, 條, 乙, 條) → (甲的條目, 乙的條目)
# 2026-12-19 核對：公報原文（laws.json）逐對讀過。兩邊條目相同的 68 組不用列（核對時自動認出）。
READ = {
    # 人員通則 ↔ 公職通則：缺勤、病假、無薪假、津貼
    ("utm-staff", "83", "csstatute", "96"): ("因親屬死亡而缺勤", "制度"),
    ("utm-staff", "84", "csstatute", "97"): ("因病缺勤", "制度"),
    ("utm-staff", "85", "csstatute", "98"): ("扣除在職薪酬", "扣除在職薪俸"),
    ("utm-staff", "86", "csstatute", "100"): ("因病缺勤之合理解釋", "缺勤之合理解釋"),
    ("utm-staff", "89", "csstatute", "106"): ("因病缺勤期之期限", "缺勤期之期限"),
    ("utm-staff", "94", "csstatute", "133"): ("喪失薪酬之缺勤", "喪失薪俸之缺勤"),
    ("utm-staff", "96", "csstatute", "139"): ("無薪假期間", "短期無薪假"),
    ("utm-staff", "128", "csstatute", "245"): ("死亡津貼", "發放"),
    ("utm-staff", "129", "csstatute", "249"): ("喪葬津貼", "發放"),
    # 人員通則 ↔ 公職通則：紀律責任、處分、紀律程序
    ("utm-staff", "147", "csstatute", "280"): ("紀律責任", "受紀律懲戒權約束"),
    ("utm-staff", "149", "csstatute", "291"): ("紀律懲戒權", "紀律程序之強制性"),
    ("utm-staff", "154", "csstatute", "300"): ("紀律處分", "處分之等級"),
    ("utm-staff", "160", "csstatute", "325"): ("紀律程序之提起", "初端批示"),
    ("utm-staff", "163", "csstatute", "294"): ("程序之機密性", "程序之機密性質"),
    ("utm-staff", "181", "csstatute", "358"): ("簡易調查之報告及續後步驟", "報告及續後步驟"),
    # 聲明異議 → 上訴的三套期限；迴避的親等；典試委員會和合議機關（課程「易混淆與交會點」第二、三、六節）
    ("utm-staff", "31", "cpa", "149"): ("對投考人確定名單提起聲明異議", "聲明異議之期間"),
    ("utm-staff", "31", "proc-law", "136"): ("對投考人確定名單提起聲明異議", "對遺漏步驟提出之聲明異議"),
    ("utm-staff", "32", "cpa", "155"): ("對投考人確定名單提起上訴", "提起之期間"),
    ("utm-staff", "32", "proc-law", "137"): ("對投考人確定名單提起上訴", "對遺漏步驟提出之訴願"),
    ("utm-staff", "26", "cpa", "46"): ("典試委員會之組成", "迴避之情況"),
    ("utm-staff", "26", "cpa", "50"): ("典試委員會之組成", "自行迴避及聲請迴避之依據"),
    ("utm-staff", "26", "proc-law", "11"): ("典試委員會之組成", "迴避"),
    ("utm-staff", "26", "utm-charter", "21"): ("典試委員會之組成", "行政管理委員會之職權"),
    ("utm-charter", "11", "cpa", "46"): ("公正無私保障", "迴避之情況"),
    ("utm-charter", "11", "cpa", "50"): ("公正無私保障", "自行迴避及聲請迴避之依據"),
    ("utm-staff", "27", "cpa", "16–30"): ("典試委員會之運作", ""),
    # 採購法 ↔ 細則 ↔ 法典
    ("proc-law", "143", "cpa", "75"): ("通知", "延期"),
    ("proc-law", "67", "cpa", "63"): ("開標", "利害關係人之資訊權"),
    ("cpa", "169", "proc-law", "25"): ("共同訂立合同人之選擇", "直接磋商"),
    ("cpa", "169", "proc-reg", "49"): ("共同訂立合同人之選擇", "擬邀請實體之選擇"),
    # 大學的三層規範：誰核准、誰決定（課程「易混淆與交會點」第一、四節）
    ("utm-law", "9", "utm-charter", "21"): ("法律制度", "行政管理委員會之職權"),
    ("utm-law", "12", "utm-staff", "3"): ("人員制度", "適用之法律制度"),
    ("utm-staff", "223", "utm-charter", "16"): ("行政人員之晉階", "校長之職權"),
    ("utm-staff", "224", "utm-charter", "16"): ("行政人員之晉級", "校長之職權"),
    # 高等教育制度 ↔ 大學法律制度
    ("helaw", "6", "utm-law", "2"): ("高等院校之性質及法律制度", "性質及宗旨"),
    ("helaw", "7", "utm-law", "7"): ("學術自主", "行使自主權"),
    ("helaw", "8", "utm-law", "7"): ("教學自主", "行使自主權"),
    ("helaw", "9", "utm-law", "7"): ("行政及財政自主", "行使自主權"),
    ("helaw", "10", "utm-law", "8"): ("章程之制定、修改、核准及確認", "大學之章程及內部規範"),
    ("helaw", "11", "utm-law", "8"): ("章程內容", "大學之章程及內部規範"),
    ("helaw", "13", "utm-law", "12"): ("人員", "人員制度"),
    ("helaw", "36", "utm-law", "10"): ("公立高等院校之收入", "收入"),
}


def norm(tp):
    """條目：去掉括號和空白，的＝之"""
    return re.sub(r"的", "之", re.sub(r"[（）()\s]", "", tp or ""))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    content = Path(args[0] if args else "content")
    root = Path(__file__).resolve().parent.parent
    src = (root / "static" / "drill.js").read_text(encoding="utf-8")
    m = re.search(r"const CONFUSE = \[(.*?)\n  \];", src, re.S)
    if not m:
        sys.exit("drill.js 裡找不到 const CONFUSE = [ … ];")
    pairs = re.findall(r'\[\s*"([a-z0-9-]+)",\s*"([^"]+)",\s*"([a-z0-9-]+)",\s*"([^"]+)"\s*\]', m.group(1))
    laws = {l["id"]: l for l in json.loads((content / "laws.json").read_text(encoding="utf-8"))["laws"]}

    def art(lid, key):
        mm = re.match(r"^(\d+)(?:-([A-Z]))?$", key)
        if not mm or lid not in laws:
            return None
        n, suf = int(mm.group(1)), mm.group(2) or ""
        return next((a for a in laws[lid]["arts"] if a["n"] == n and (a.get("suf") or "") == suf), None)

    def status(lid, a):
        """公報的狀態標示：整條不生效或廢止的，不拿來當提示"""
        ps = []
        for b in laws[lid]["blocks"][a["b"] + 1:]:
            if b["t"] in ("art", "chap", "table"):
                break
            if b["t"] in ("p", "h3", "h2"):
                ps.append(b)
        fl = {p.get("fl") for p in ps if p.get("fl")} | ({laws[lid]["blocks"][a["b"]].get("fl")} if laws[lid]["blocks"][a["b"]].get("fl") else set())
        dead = ps and all(p.get("fl") in ("R", "N") for p in ps)
        return "".join(sorted(fl)), dead

    def info(lid, key):
        """(條目, 公報的狀態標示, 整條不生效或廢止, 條號存在)；範圍看頭尾兩條，條目記為空"""
        keys = key.split("–") if "–" in key else [key]
        out, fls, dead, ok = "", "", False, True
        for k in ([keys[0]] if len(keys) == 1 else [keys[0], keys[-1]]):
            a = art(lid, k)
            if not a:
                ok = False
                continue
            fl, d = status(lid, a)
            fls += fl
            dead = dead or d
            if len(keys) == 1:
                out = norm(a.get("tp"))
        return out, fls, dead, ok

    bad, same, read, seen = [], 0, 0, set()
    pairs = [tuple(p) for p in pairs]
    for a, x, b, y in pairs:
        key = frozenset([(a, x), (b, y)])
        if a == b:
            bad.append("同一部法規跟自己配對：%s %s ↔ %s %s" % (a, x, b, y))
        if key in seen:
            bad.append("重複的組：%s %s ↔ %s %s" % (a, x, b, y))
        seen.add(key)
        ta, fa, da, oa = info(a, x)
        tb, fb, db, ob = info(b, y)
        show = lambda t, f: t + ("［%s］" % f if f else "")          # 印出來時附上狀態標示（C＝公報註明已更改）
        if not (oa and ob):
            bad.append("條號不在 laws.json：%s %s ↔ %s %s" % (a, x, b, y))
            continue
        if da or db:
            bad.append("整條不生效或廢止，不拿來當提示：%s %s ↔ %s %s" % (a, x, b, y))
        if ta and tb and ta == tb:
            same += 1
        elif (a, x, b, y) in READ or (b, y, a, x) in READ:
            rec = READ.get((a, x, b, y)) or READ.get((b, y, a, x))
            if rec != (ta, tb) and rec != (tb, ta):
                bad.append("條目跟讀過時的紀錄不同（要重新讀過條文）：%s %s（%s）↔ %s %s（%s），紀錄 %s" % (a, x, show(ta, fa), b, y, show(tb, fb), rec))
            else:
                read += 1
        else:
            bad.append("條目不同，又沒有列在 READ（要逐對讀過條文才可列入）：%s %s（%s）↔ %s %s（%s）" % (a, x, show(ta, fa), b, y, show(tb, fb)))

    # 題庫裡用得上提示的題卡（跟 drill.js 一樣：題卡 ref 裡屬於這部法例的條號，任何一條對上就顯示）
    def ref_arts(ref):
        s = str(ref or "")
        s = re.sub(r"第\s*[\dA-Za-z]+(?:\s*[\/／\-–—]\s*[\dA-Za-z]+)+\s*號\s*(?:行政長官批示|行政法規|法律|法令|批示|訓令)", "", s)
        s = re.sub(r"[（(][^）)]*[）)]", "", s)
        s = re.sub(r"第\s*\d+\s*[款項段目]", "", s)
        seg = next((x.strip() for x in re.split(r"[；;]", s) if re.search(r"\d", x)), "")
        return re.findall(r"\d+(?:-[A-Z])?", seg)

    idx = {}
    for a, x, b, y in pairs:
        idx.setdefault((a, x), []).append(b)
        idx.setdefault((b, y), []).append(a)
    cards = [c for f in ("cards.json", "cards-law.json") for c in json.loads((content / f).read_text(encoding="utf-8"))]
    drill = [c for c in cards if c["law"] in laws and ref_arts(c["ref"])]
    hit = [c for c in drill if any((c["law"], k) in idx for k in ref_arts(c["ref"]))]
    by = {}
    for a, x, b, y in pairs:
        by[tuple(sorted((a, b)))] = by.get(tuple(sorted((a, b))), 0) + 1
    names = {"utm-staff": "人員通則", "csstatute": "公職通則", "cpa": "行政程序法典", "proc-law": "公共採購法", "proc-reg": "採購法施行細則",
             "utm-law": "大學法律制度", "utm-charter": "大學章程", "helaw": "高教制度", "career": "職程制度"}
    print("CONFUSE：%d 組（同條目 %d，讀過條文列入 %d）" % (len(pairs), same, read))
    for k, n in sorted(by.items(), key=lambda kv: -kv[1]):
        print("  %-34s %d" % (" ↔ ".join(names.get(i, i) for i in k), n))
    print("  用得上提示的題卡：%d／%d" % (len(hit), len(drill)))
    for line in bad:
        print("✗ " + line)
    if "--list-read" in sys.argv:
        print("\nREAD（條目不同的各組目前的條目）：")
        for a, x, b, y in pairs:
            ta, fa, _, oa = info(a, x)
            tb, fb, _, ob = info(b, y)
            if oa and ob and not (ta and tb and ta == tb):
                print('    ("%s", "%s", "%s", "%s"): ("%s", "%s"),' % (a, x, b, y, ta, tb))
    print("✓ 全部過關" if not bad else "✗ %d 處不對" % len(bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
