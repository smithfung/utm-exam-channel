#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""verify_offline.py — 核對靜態版（GitHub Pages）在瀏覽器裡做的兩件事，結果跟伺服器版完全一致：

  全庫搜尋：static/offline.js 的 searchIn  對  server.py 的 _search
  公文格式檢查：static/offline.js 的 check  對  tools/writing.py 的 check

用法（在專案根目錄，需要 node）：python3 -I tools/verify_offline.py
改了其中一邊的規則之後要跑一次；另一邊沒有跟着改，這裡會列出第一個不同的地方並以 1 結束。
"""
import json
import random
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))
import server  # noqa: E402
import writing  # noqa: E402

HARNESS = r"""
const fs = require("fs"), vm = require("vm");
const [file, input, output] = process.argv.slice(2);
const inp = JSON.parse(fs.readFileSync(input, "utf8"));
const sandbox = { URL: URL };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(file, "utf8"), sandbox);
const off = sandbox.UTMOffline;
const out = {
  search: inp.queries.map((x) => off.searchIn(inp.laws, x.q, x.law, 400)),
  check: inp.essays.map((x) => off.check(x.kind, x.text)),
};
fs.writeFileSync(output, JSON.stringify(out));
"""

ESSAYS = {  # (文種, 內容)：刻意有對有錯，涵蓋每一條規則的兩邊
    "advice": [
        "",
        "建議書\n事由：關於採購文具的建議\n受文者：行政及財政輔助處處長　閣下\n\n敬啟者：\n\n茲建議採購文具，澳門元 3,000。\n\n財政負擔：由部門費用支付。\n\n敬請 閣下批示。\n\n申請人　陳大文\n謹上\n二零二六年十二月十四日\n編號：006/UTM-ADJ/2026",
        "建議書\r\n事由：關於採購文具的建議\r\n受文者：處長 閣下\r\n澳門元三千元（$3,000）\r\n財政負擔：由部門費用支付。\r\n敬請　閣下批示。\r\n處長　陳大文\r\n謹上\r\n二〇二六年十二月十四日",
        "報告書\n事由：關於文具存貨的報告\n受文者：校長　閣下\n台端：\n謹此報告。\n謹上\n2026 年 12 月 14 日",
        "敬請閣下批示 敬請　閣下批示 貴局台端閣下 貴校\n順頌 台祺",
    ],
    "report": [
        "報告書\n編號：XXX/XXX/2026\n事由：關於文具盤點的報告\n受文者：行政管理委員會　閣下\n\n一、盤點結果如下……\n\n敬請 閣下閱悉。\n\n處長　陳大文　謹上\n二零二六年十二月十四日",
        "報告書\n事由：關於文具盤點的報告\n受文者：處長　閣下\n敬請 閣下批示。\n敬啟者\n",
        "建議書\n事由：關於……的報告\n受文者：台端\n謹此報告\n",
    ],
    "letter": [
        "澳門旅遊大學\n第 023/OFI.CIR/CFJJ/2024 號\n\n澳門大學校長　台啟\n\n事由：邀請出席活動\n\n澳門大學校長　閣下：\n\n　　敬啟者：……\n\n　　耑此，順頌\n台祺\n\n旅遊大學校長　陳大文\n二零二六年十二月十四日",
        "發函編號：ABC/DEF/2026\n台鑒\n尊敬的校長：\n事由：測試\n　　耑此，順頌\n台祺。\n二零二六年十二月十四日\n敬請 閣下批示",
        "編號：1/2/2026\n台啟\n校長 閣下：\n耑此，順頌\n台安\n主任王小明\n",
    ],
    "promo": [
        "【澳門旅遊大學】體驗日現正接受報名\n\n活動訊息：謹定於十二月二十日舉行。\n\n活動亮點：……\n\n活動詳情：\n日期：\n時間：\n地點：\n對象：\n\n歡迎踴躍報名。查詢電話：二八五六一二五二。\n\n澳門旅遊大學\n二零二六年十二月十四日",
        "【澳門旅遊大學】體驗日\n亮點\n詳情\n日期：\n時間：\n歡迎報名\n閣下 台端\n2026 年 12 月 20 日\n澳門元 500",
        "【校】\n現定於\n亮點 詳情 日期： 時間： 地點：\n踴躍報名 查詢 致電\n二零二六年十二月十四日",
    ],
}


def queries(laws):
    """固定的查詢，加上由正文抽出的詞（同一個種子，每次一樣）。"""
    fixed = [
        ("", ""), ("輪值津貼", ""), ("輪值津貼 百分率", ""), ("期間", "cpa"), ("年假", "utm-staff"), ("逾期", ""),
        ("合理缺勤", "csstatute"), ("公開招標", "proc-law"), ("四百五十萬", ""), ("450", ""), ("合同", "proc-law"),
        ("a b c d e f g", ""), (" nonexistent-term-zzz ", ""), ("ＡＢＣ", ""), ("第十條", ""), ("學位 高等教育", "helaw"),
        ("豁免", "csstatute"), ("考試", "utm-staff"), ("技術輔導員", ""), ("評核 評語", "eval31"), ("市政", "basiclaw"),
        ("　", ""), ("預算", "proc-reg"), ("通則", "constitution"), ("表 二", "utm-staff"), ("一百", ""),
    ]
    rnd = random.Random(20261214)
    # 隨機變化：刪行、刪字、插入敬稱和空白，讓每一條規則的「對」和「錯」都出現
    frags = ["閣下", "　閣下", "台端", " 貴局", "敬請閣下批示", "敬請　閣下批示", "謹此報告", "耑此，順頌", "台祺", "台安", "2026 年 1 月 2 日",
             "澳門元 1,000", "澳門元一千元（$1,000）", "事由：", "受文者：", "編號：ABC/DEF/2026", "台啟", "台鑒", "敬啟者", "亮點", "詳情", "【機構】", "\n", "　", " "]
    fuzz = []
    for k, ts in ESSAYS.items():
        for t in ts:
            for _ in range(40):
                s = list(t)
                for _ in range(rnd.randrange(0, 6)):
                    op = rnd.random()
                    if op < 0.35 and s:
                        del s[rnd.randrange(len(s))]
                    elif op < 0.7 and s:
                        i = rnd.randrange(len(s) + 1)
                        s.insert(i, rnd.choice(frags))
                    elif op < 0.85:
                        s = [c for c in s if c not in ("　", " ", "\n")] if rnd.random() < 0.5 else list("".join(s).replace("\n", " "))
                    else:
                        s = [c for c in s if c != "\n"]
                fuzz.append({"kind": k, "text": "".join(s)})
    picked = 0
    while picked < 90:
        l = rnd.choice(laws)
        b = rnd.choice(l["blocks"])
        if b["t"] not in ("p", "table"):
            continue
        text = b["x"] if b["t"] == "p" else b["rows"][0][0]["x"]
        text = re.sub(r"\s+", "", text)
        if len(text) < 8:
            continue
        i = rnd.randrange(0, len(text) - 2)
        q = text[i:i + rnd.choice([2, 2, 3, 4])]
        if rnd.random() < 0.3:                                   # 兩個詞：一個在段落裡、一個在章名或條的主題裡
            extra = [x for x in [l["chaps"][0]["tp"] if l["chaps"] else "", l["arts"][0]["tp"] if l["arts"] else ""] if x]
            if extra:
                q = q + " " + rnd.choice(extra)[:3]
        fixed.append((q, "" if rnd.random() < 0.7 else l["id"]))
        picked += 1
    return fixed, fuzz


def main():
    laws, _, _ = server._laws()
    qs, fuzz = queries(laws)
    essays = [{"kind": k, "text": t} for k, ts in ESSAYS.items() for t in ts] + fuzz
    with tempfile.TemporaryDirectory() as tmp:
        inp, out = Path(tmp) / "in.json", Path(tmp) / "out.json"
        inp.write_text(json.dumps({"queries": [{"q": q, "law": law} for q, law in qs], "laws": laws, "essays": essays}, ensure_ascii=False), encoding="utf-8")
        r = subprocess.run(["node", "-", str(ROOT / "static" / "offline.js"), str(inp), str(out)], input=HARNESS, capture_output=True, text=True)
        if r.returncode != 0:
            print("node 執行失敗：", r.stderr[-2000:])
            sys.exit(2)
        res = json.loads(out.read_text(encoding="utf-8"))

    bad = 0
    n_hits = 0
    for (q, law), js in zip(qs, res["search"]):
        terms, hits, counts = server._search(q[:120], law)
        py = {"terms": terms, "hits": hits, "total": len(hits), "counts": counts}
        n_hits += len(py["hits"])
        if js != py:
            bad += 1
            if bad <= 5:
                where = next((k for k in py if js.get(k) != py[k]), "?")
                print("✗ 搜尋「%s」 law=%s：%s 不同" % (q, law, where))
                if where == "hits":
                    for a, b in zip(py["hits"], js["hits"]):
                        if a != b:
                            print("    伺服器：%s\n    瀏覽器：%s" % (json.dumps(a, ensure_ascii=False)[:400], json.dumps(b, ensure_ascii=False)[:400]))
                            break
                    if len(py["hits"]) != len(js["hits"]):
                        print("    數目：伺服器 %d，瀏覽器 %d" % (len(py["hits"]), len(js["hits"])))
    for e, js in zip(essays, res["check"]):
        py = writing.check(e["kind"], e["text"])
        if js != py:
            bad += 1
            if bad <= 12:
                where = next((k for k in py if js.get(k) != py[k]), "?")
                print("✗ 格式檢查 %s（%r…）：%s 不同" % (e["kind"], e["text"][:12], where))
                if where == "rules":
                    for a, b in zip(py["rules"], js["rules"]):
                        if a != b:
                            print("    伺服器：%s\n    瀏覽器：%s" % (json.dumps(a, ensure_ascii=False), json.dumps(b, ensure_ascii=False)))
                            break
                else:
                    print("    伺服器：%r，瀏覽器：%r" % (py[where], js.get(where)))
    if bad:
        print("✗ %d 項不同" % bad)
        sys.exit(1)
    print("搜尋 %d 個查詢（共 %d 個命中）、格式檢查 %d 篇：靜態版跟伺服器版的結果完全一致" % (len(qs), n_hits, len(essays)))


if __name__ == "__main__":
    main()
