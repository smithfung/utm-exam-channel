#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""verify_plain.py — 核對「只有原文」的 PDF（tools/book_export.py --plain 的輸出）。

用法（在專案根目錄）：python3 -I tools/verify_plain.py <PDF> [--pages] [--laws id,id]
  --pages：這份 PDF 的頁底有頁碼（--plain --pages 產生的）；不寫即沒有頁碼。
  --laws：PDF 只含這幾部法例時要寫（只做部分法例的 --plain）；不寫即全部 14 部。
PDF 是用現在的 content/laws.json 核對的；資料改過之後舊的 PDF 會核對不過，要重新產生。

  ① 字數收支（嚴格）：PDF 全部文字的字元多重集 == 預期各行（clean_lines）的字元多重集；有頁碼時，多出來的恰好是頁碼 1…N 的數字
  ② 逐行對位（mp.verify）：每一行都在 PDF 裡找得到
  ③ 不得出現的字串：已更改、已廢止、請查閱、星號、註：、總目錄、頁碼索引、公告清單
  ④ 「［廢止］」「［不生效］」的數目跟預期相同
  ⑤ 每部法例的第一行都是某頁的第一行（每部從新的一頁開始）、沒有空白頁；有頁碼時每頁最後一行是該頁的頁碼
  ⑥ 圖片數目、頁面大小
任何一項不符以 1 結束。
"""
import collections
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # 專案根目錄
sys.path.insert(0, str(ROOT / "tools"))
import book_export as be  # noqa: E402
import make_print as mp  # noqa: E402

PAGES = "--pages" in sys.argv
argv = sys.argv[1:]
want = argv[argv.index("--laws") + 1].split(",") if "--laws" in argv else None
args = [a for i, a in enumerate(argv) if not a.startswith("--") and not (i and argv[i - 1] == "--laws")]
if not args:
    sys.exit("用法：python3 -I tools/verify_plain.py <PDF> [--pages] [--laws id,id]")
pdf = Path(args[0])
laws = [l for l in be.load() if want is None or l["id"] in want]        # --laws：只含這幾部（仍按通告順序）
if not laws:
    sys.exit("--laws 沒有對上任何法例")
BIN = be.TOOL_BIN
raw = subprocess.run([str(BIN / "pdftotext"), "-raw", str(pdf), "-"], capture_output=True, text=True).stdout
pages = be.pdf_page_lines(pdf)
expected = be.clean_lines(laws, True)
ok = True

# ① 嚴格的字數收支
c_pdf = collections.Counter(re.sub(r"\s+", "", raw))
c_exp = collections.Counter(re.sub(r"\s+", "", "".join(expected)))
c_exp.update("".join(str(i) for i in range(1, len(pages) + 1)) if PAGES else "")   # 有頁碼：頁碼也是預期的字
surplus = {c: n - c_exp[c] for c, n in c_pdf.items() if n > c_exp[c]}
deficit = {c: n - c_pdf[c] for c, n in c_exp.items() if n > c_pdf[c]}
print("① 字數收支（%s）：PDF %d 字，預期 %d 字；多出 %s；缺少 %s" % ("頁底有頁碼" if PAGES else "沒有頁碼", sum(c_pdf.values()), sum(c_exp.values()), surplus or "無", deficit or "無"))
ok = ok and not surplus and not deficit

# ② 逐行對位
chars, chk = mp.verify(expected, pdf)
print("② 逐行對位：缺失段落 %d，整行找不到 %d，被隔開的行 %d" % (chk["有段落缺失"], chk["整行找不到"], chk["被隔開的行數"]))
if chk["缺失段落（前 5）"]:
    print("   ", chk["缺失段落（前 5）"])
if chk["找不到的行（前 5）"]:
    print("   ", chk["找不到的行（前 5）"])
ok = ok and not chk["有段落缺失"] and not chk["整行找不到"]

# ③ 不得出現的字串
flat_all = re.sub(r"\s+", "", raw)
bad = {s: flat_all.count(s) for s in ("已更改", "已廢止", "-請查閱", "請查閱：", "＊", "*", "註：第", "總目錄", "頁碼索引", "行政長官公告-命令公佈", "印務局")}
bad = {k: v for k, v in bad.items() if v}
print("③ 不得出現的字串：%s" % (bad or "全部沒有"))
ok = ok and not bad

# ④ 標記數目
exp_flat = re.sub(r"\s+", "", "".join(expected))
for mk in ("［廢止］", "［不生效］"):
    a, b = flat_all.count(mk), exp_flat.count(mk)
    print("④ %s：PDF %d，預期 %d %s" % (mk, a, b, "✓" if a == b else "✗"))
    ok = ok and a == b

# ⑤ 每部法例從新的一頁開始；沒有空白頁；有頁碼時每頁最後一行是頁碼
starts = be._law_start_pages(laws, pages)
order = [l["id"] for l in laws]
print("⑤ 共 %d 頁；每部法例的起始頁：" % len(pages))
for i, lid in enumerate(order):
    law = next(l for l in laws if l["id"] == lid)
    end = starts[order[i + 1]] - 1 if i + 1 < len(order) else len(pages)
    print("   第 %3d–%3d 頁（%2d 頁）  %s %s" % (starts[lid], end, end - starts[lid] + 1, law["no"], law["title"]))
strict = len({p for p in starts.values()}) == len(order) and all(starts[order[i]] < starts[order[i + 1]] for i in range(len(order) - 1)) and starts[order[0]] == 1
blank = [i + 1 for i, p in enumerate(pages) if len("".join(p)) < 30 + (3 if PAGES else 0)]
nums_ok = all(p[-1] == str(i + 1) for i, p in enumerate(pages)) if PAGES else None
print("   起始頁各不相同且遞增：%s；近乎空白的頁：%s%s" % ("✓" if strict else "✗", blank or "無",
      "；每頁最後一行是該頁的頁碼：%s" % ("✓" if nums_ok else "✗") if PAGES else ""))
ok = ok and strict and not blank and nums_ok is not False

# ⑥ 圖片、頁面大小
imgs = subprocess.run([str(BIN / "pdfimages"), "-list", str(pdf)], capture_output=True, text=True).stdout
n_img = max(0, len([l for l in imgs.splitlines() if l.strip()]) - 2)
info = subprocess.run([str(BIN / "pdfinfo"), "-f", "1", "-l", str(len(pages)), str(pdf)], capture_output=True, text=True).stdout
sizes = sorted(set(re.findall(r"Page\s+\d+ size:\s+([\d.]+ x [\d.]+)", info)))
exp_img = sum(1 for l in laws for b in l["blocks"] if b["t"] == "img")
a4 = [(float(x), float(y)) for x, y in (z.split(" x ") for z in sizes)]
print("⑥ 圖片 %d（預期 %d）；頁面大小 %s" % (n_img, exp_img, sizes))
ok = ok and n_img == exp_img and all(594 <= w <= 596 and 841 <= h <= 843 for w, h in a4)   # A4 = 595.28 x 841.89 pts
print("%s" % ("✓ 全部通過" if ok else "✗ 有不符"))
sys.exit(0 if ok else 1)
