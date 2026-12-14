#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build_static.py — 產生不需要 Python 伺服器的靜態版（放 GitHub Pages 用）。

用法：python3 -I tools/build_static.py <輸出目錄>
輸出目錄會先清空，然後寫入：
  static/          static/ 的全部檔案（index.html 改成先載入 offline.js）
  index.html
  api/*.json       內容跟 server.py 的 API 一樣（meta、docs、plan、glossary、cards、cloze、laws、ai、health；
                   doc/<id>.json、law/<id>.json）；全庫搜尋和公文格式檢查由 offline.js 在瀏覽器裡做
  .nojekyll        GitHub Pages 不要經 Jekyll 處理
沒有的功能：產生列印版、AI 批改（只有 server.py 有）。
"""
import json
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATIC, CONTENT = ROOT / "static", ROOT / "content"
ANCHOR = '<script src="static/app.js"></script>'
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def load(name):
    return json.loads((CONTENT / name).read_text(encoding="utf-8"))


def law_meta(l):
    """同 server.py 的 _law_meta：目錄資料，不含正文區塊。"""
    out = {k: l.get(k) for k in ("id", "no", "title", "short", "level", "cite", "url", "n_notes", "n_flags", "chars")}
    out.update(arts=l.get("arts", []), chaps=l.get("chaps", []), secs=l.get("secs", []), n_blocks=len(l.get("blocks", [])))
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = Path(sys.argv[1]).resolve()
    if out == ROOT or out in ROOT.parents or out in (STATIC, CONTENT, ROOT / "tools"):
        sys.exit("輸出目錄不可以是專案本身、它的上層或 static、content、tools")
    shutil.rmtree(out, ignore_errors=True)
    (out / "api").mkdir(parents=True)

    def write(rel, obj):
        path = out / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ── 前端檔案 ──
    shutil.copytree(STATIC, out / "static")
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    if html.count(ANCHOR) != 1:
        sys.exit("static/index.html 裡找不到唯一的一行 " + ANCHOR)
    html = html.replace(ANCHOR, "<script>window.UTM_STATIC = true;</script>\n<script src=\"static/offline.js\"></script>\n" + ANCHOR)
    (out / "index.html").write_text(html, encoding="utf-8")
    (out / ".nojekyll").write_text("", encoding="utf-8")

    # ── 資料（跟 server.py 的回應一樣，都有 ok） ──
    docs = load("index.json")
    write("api/meta.json", {"ok": True, "meta": load("meta.json")})
    write("api/docs.json", {"ok": True, "docs": docs})
    for name in ("plan", "glossary", "cloze"):
        write("api/%s.json" % name, {"ok": True, name: load(name + ".json")})
    write("api/cards.json", {"ok": True, "cards": load("cards.json") + load("cards-law.json")})
    write("api/ai.json", {"ok": True, "ai": {"configured": False, "reason": "網站版沒有 AI 批改；要用的話，在電腦上的本機版設定 config/ai.json"}})

    n_doc = 0
    for item in docs:
        if not item.get("file") or not item.get("id"):
            continue
        if not SAFE_ID.match(item["id"]):
            sys.exit("課程 id 只可以用英文字母、數字、- 和 _：" + item["id"])
        path = (CONTENT / item["file"]).resolve()                 # 路徑前綴防遍歷：解析後必須仍在 content/ 內
        if CONTENT.resolve() not in path.parents or not path.is_file():
            sys.exit("找不到課程檔案：" + item["file"])
        write("api/doc/%s.json" % item["id"], {"ok": True, "doc": item, "markdown": path.read_text(encoding="utf-8")})
        n_doc += 1

    laws_data = load("laws.json")
    laws = laws_data.get("laws", []) if isinstance(laws_data, dict) else []
    write("api/laws.json", {"ok": True, "built": laws_data.get("built"), "laws": [law_meta(l) for l in laws]})
    for l in laws:
        if not SAFE_ID.match(l["id"]):
            sys.exit("法例 id 只可以用英文字母、數字、- 和 _：" + l["id"])
        write("api/law/%s.json" % l["id"], {"ok": True, "law": l})
    write("api/health.json", {"ok": True, "static": True, "built": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                              "counts": {"docs": n_doc, "cards": len(load("cards.json")) + len(load("cards-law.json")), "laws": len(laws)}})

    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print("靜態版寫到 %s：課程 %d 篇、法例 %d 部、數字卡 %d 張，共 %.1f MB" % (
        out, n_doc, len(laws), len(load("cards.json")) + len(load("cards-law.json")), size / 1048576))


if __name__ == "__main__":
    main()
