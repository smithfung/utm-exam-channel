#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
server.py — UTM 備考頻道 本機後端（Python 標準庫，零依賴）

定位：消費層。只讀 content/ 內的 Markdown 與 JSON，絕不修改任何內容檔。
預設只監聽 127.0.0.1；加 --lan 才讓同一個區域網路的裝置（例如手機）連線，沒有密碼，
而且產生列印版和 AI 批改仍然只限本機。唯一的對外請求是「AI 批改」：要在 config/ai.json 設定接口和金鑰，
而且只在考生按下按鈕時才發出。匯出檔寫進 exports/。

內容（content/）：
  meta.json       考試身份卡、開卷規則、考試範圍、資料來源
  index.json      課程文檔清單（id、標題、所屬法規、級別）
  docs/*.md       速查地圖本文（Markdown）
  cards.json      數字卡（題目、答案、條號）；cards-law.json 是另外核實過的八部法規題卡
  plan.json       三階段逐日路徑表
  glossary.json   名詞白話解釋
  laws.json       14 部法例的結構化原文（tools/build_laws.py 產生）
  cloze.json      公文格式挖空題

端點：
  GET  /api/health             版本、時間、各內容檔條數（永不 500）
  GET  /api/meta /api/docs /api/doc?id= /api/cards /api/plan /api/glossary /api/cloze
  GET  /api/laws               14 部法例的目錄（條、章、部分），不含正文
  GET  /api/law?id=            一部法例的正文
  GET  /api/law/art?id=&n=&sec=  一條的正文
  GET  /api/search?q=&law=     站內關鍵詞搜尋（多個詞以空格分隔，須全部出現）
  GET  /api/ai                 AI 批改是否已設定（不會回傳金鑰）
  GET  /api/export/status?id=  匯出進度；GET /api/export/file?id=&fmt= 下載
  POST /api/export             {laws:[id], fmts:["pdf","docx"], plain, pages} 開始匯出（背景執行）；plain 是考場版：只有法例原文；pages：考場版頁底加頁碼
  POST /api/check              {kind, text} 離線格式檢查
  POST /api/grade              {kind, text, topic, ai} 離線檢查＋AI 批改
  POST 一律要求自訂標頭 X-UTM: 1（別的網頁不能跨站呼叫本機伺服器）

用法：
  ./start.sh                         # http://127.0.0.1:8799 自動開瀏覽器
  ./start.sh --lan                   # 另外讓同一個 Wi-Fi 的手機開 http://<這部電腦的 IP>:8799
  /usr/bin/python3 server.py --no-open
  UTM_STUDY_PORT=8800 /usr/bin/python3 server.py
"""
import argparse
import json
import mimetypes
import os
import re
import socket
import sys
import threading
import time
import uuid
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

__version__ = "2026.12.19.1"

ROOT = Path(__file__).resolve().parent
CONTENT = ROOT / "content"
STATIC = ROOT / "static"
TOOLS = ROOT / "tools"
EXPORTS = ROOT / "exports"
sys.path.insert(0, str(TOOLS))
MAX_BODY = 400_000
HOST = "127.0.0.1"
DEFAULT_PORT = 8799
LAN = False                                                        # --lan：也讓同一個區域網路的裝置連線
_LOCAL_ONLY = ("/api/export", "/api/grade")                        # 區域網路模式時，只有本機的瀏覽器可以用（費時、或用到 API 金鑰）
_LOCAL_ORIGIN = re.compile(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$")


def _origin_ok(origin: str, host: str) -> bool:
    """POST 的 Origin 要是本機的頁面；區域網路模式下，手機頁面自己的來源（跟請求的 Host 相同）也可以。
    別的網頁的 Origin 跟 Host 不同，一律拒絕。"""
    if _LOCAL_ORIGIN.match(origin):
        return True
    return bool(host) and origin == "http://" + host


def _lan_ip() -> str:
    """這部電腦在區域網路上的 IPv4 位址（手機開網站時要用）；找不到就回空字串。"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))                           # UDP 的 connect 不會送出資料，只用來找出預設路由的介面
        ip = s.getsockname()[0]
        return "" if ip == "0.0.0.0" else ip
    except OSError:
        return ""
    finally:
        s.close()

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")


def _read_json(name: str):
    """讀 content/<name>；不存在或壞掉時回 None，由呼叫方降級。"""
    path = CONTENT / name
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, OSError) as exc:
        print(f"[warn] {name} 解析失敗：{exc}", file=sys.stderr)
        return None


def _docs():
    data = _read_json("index.json")
    return data if isinstance(data, list) else []


def _doc(doc_id: str):
    for item in _docs():
        if item.get("id") != doc_id or not item.get("file"):
            continue
        # 路徑前綴防遍歷：解析後必須仍在 content/ 內
        path = (CONTENT / item["file"]).resolve()
        if CONTENT.resolve() not in path.parents:
            return None
        if not path.is_file():
            return None
        return item, path.read_text(encoding="utf-8")
    return None


_laws_cache = {"mtime": None, "built": None, "laws": [], "by_id": {}}
_laws_lock = threading.Lock()


def _laws():
    """content/laws.json，按檔案修改時間快取。"""
    path = CONTENT / "laws.json"
    if not path.is_file():
        return [], {}, None
    mtime = path.stat().st_mtime
    with _laws_lock:
        if _laws_cache["mtime"] != mtime:
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (ValueError, OSError) as exc:
                print(f"[warn] laws.json 解析失敗：{exc}", file=sys.stderr)
                return [], {}, None
            laws = data.get("laws", []) if isinstance(data, dict) else []
            _laws_cache.update(mtime=mtime, built=data.get("built"), laws=laws, by_id={l["id"]: l for l in laws})
        return _laws_cache["laws"], _laws_cache["by_id"], _laws_cache["built"]


def _cards():
    """cards.json（速查地圖的數字卡）＋ cards-law.json（另外核實的八部法規題卡）。"""
    base = _read_json("cards.json") or []
    extra = _read_json("cards-law.json") or []
    return (base if isinstance(base, list) else []) + (extra if isinstance(extra, list) else [])


def _cloze():
    data = _read_json("cloze.json")
    return data if isinstance(data, list) else []


def _law_meta(l):
    out = {k: l.get(k) for k in ("id", "no", "title", "short", "level", "cite", "url", "n_notes", "n_flags", "chars")}
    out.update(arts=l.get("arts", []), chaps=l.get("chaps", []), secs=l.get("secs", []), n_blocks=len(l.get("blocks", [])))
    return out


def _chap_text(l, b):
    ci = b.get("ci")
    chaps = l.get("chaps", [])
    if ci is None or ci < 0 or ci >= len(chaps):
        return ""
    return " › ".join(chaps[ci].get("path", []))


def _search(q, law_id="", limit=400):
    """在法例正文裡找關鍵詞。多個詞以空格分隔，要全部出現在同一區塊才算，但可以把該區塊所屬的條號、條的主題
    和章節一起算進去（「輪值津貼 百分率」找得到第一百九十二條的段落）；其中至少一個詞要出現在區塊自己的文字裡。
    編者註和頁面目錄不搜。"""
    terms = [t for t in re.split(r"[\s\u3000]+", q.strip()) if t]
    hits, counts = [], {}
    if not terms or len(terms) > 6:
        return terms, hits, counts
    low = [t.lower() for t in terms]
    for l in _laws()[0]:
        if law_id and l["id"] != law_id:
            continue
        arts = l.get("arts", [])
        ctx, path = "", []                                  # ctx：所在條的條號和主題；path：章節
        for bi, b in enumerate(l["blocks"]):
            if b["t"] in ("note", "nav", "hr", "img"):
                continue
            if b["t"] == "art":
                ctx = b["x"] + (" " + b["tp"] if b.get("tp") else "")
            elif b["t"] == "chap":
                lv = b.get("lv", 2)
                path = [p for p in path if p[0] < lv]
                path.append((lv, b["x"] + (" " + b["tp"] if b.get("tp") else "")))
            around = (ctx + " " + " ".join(p[1] for p in path) + " ").lower()
            if b["t"] == "table":
                texts = [(c["x"], (ri, ci)) for ri, row in enumerate(b["rows"]) for ci, c in enumerate(row)]
            else:
                texts = [(b.get("x", ""), None)]
            for text, cell in texts:
                lt = text.lower()
                if not any(t in lt for t in low):
                    continue
                if not all(t in lt or t in around for t in low):
                    continue
                a = arts[b["ai"]] if b.get("ai") is not None and b["ai"] < len(arts) else None
                if b["t"] == "art":
                    a = next((x for x in arts if x["b"] == bi), None)
                if len(hits) >= limit or counts.get(l["id"], 0) >= 150:
                    break
                first = next(t for t in low if t in lt)       # 摘要圍繞段落裡出現的第一個詞
                start = 0
                while True:
                    i = lt.find(first, start)
                    if i < 0:
                        break
                    start = i + len(first)
                    hits.append({"law": l["id"], "b": bi, "cell": list(cell) if cell else None,
                                 "n": a["n"] if a else None, "suf": a.get("suf", "") if a else "", "a": a["x"] if a else "", "tp": a["tp"] if a else "",
                                 "sec": a["sec"] if a else 0, "c": _chap_text(l, b),
                                 "pre": text[max(0, i - 26):i], "m": text[i:i + len(first)], "post": text[i + len(first):i + len(first) + 30]})
                    counts[l["id"]] = counts.get(l["id"], 0) + 1
                    if counts.get(l["id"], 0) >= 150 or len(hits) >= limit:
                        break
    return terms, hits, counts
    low = [t.lower() for t in terms]
    for l in _laws()[0]:
        if law_id and l["id"] != law_id:
            continue
        arts = l.get("arts", [])
        for bi, b in enumerate(l["blocks"]):
            if b["t"] in ("note", "nav", "hr", "img"):
                continue
            if b["t"] == "table":
                texts = [(c["x"], (ri, ci)) for ri, row in enumerate(b["rows"]) for ci, c in enumerate(row)]
            else:
                texts = [(b.get("x", ""), None)]
            for text, cell in texts:
                lt = text.lower()
                if not all(t in lt for t in low):
                    continue
                a = arts[b["ai"]] if b.get("ai") is not None and b["ai"] < len(arts) else None
                if b["t"] == "art":
                    a = next((x for x in arts if x["b"] == bi), None)
                if len(hits) >= limit or counts.get(l["id"], 0) >= 150:
                    break
                start = 0
                while True:
                    i = lt.find(low[0], start)
                    if i < 0:
                        break
                    start = i + len(low[0])
                    hits.append({"law": l["id"], "b": bi, "cell": list(cell) if cell else None,
                                 "n": a["n"] if a else None, "suf": a.get("suf", "") if a else "", "a": a["x"] if a else "", "tp": a["tp"] if a else "",
                                 "sec": a["sec"] if a else 0, "c": _chap_text(l, b),
                                 "pre": text[max(0, i - 26):i], "m": text[i:i + len(low[0])], "post": text[i + len(low[0]):i + len(low[0]) + 30]})
                    counts[l["id"]] = counts.get(l["id"], 0) + 1
                    if counts.get(l["id"], 0) >= 150 or len(hits) >= limit:
                        break
    return terms, hits, counts


# ── 匯出（背景工作，同一時間只跑一個）──
JOBS = {}
_export_lock = threading.Lock()
_be = None


def _book():
    global _be
    if _be is None:
        import book_export  # 延後載入：沒有外部工具時不影響其他功能
        _be = book_export
    return _be


def _export_progress(job, stage, done, total):
    names = {"pdf-pass": "排版並計算頁碼", "pdf-verify": "逐行核對 PDF", "docx": "產生 DOCX",
             "docx-layout": "用 LibreOffice 排 DOCX 的頁碼（全本約一分鐘）"}
    job.update(stage=names.get(stage, stage), done=done, total=total)


def _run_export(job, law_ids, fmts, plain=False, page_numbers=False):
    with _export_lock:
        job["state"] = "running"
        try:
            be = _book()
            EXPORTS.mkdir(parents=True, exist_ok=True)
            res = be.build(law_ids, fmts, EXPORTS, lambda s, d, n: _export_progress(job, s, d, n), plain=plain, page_numbers=page_numbers)
            side = Path(res.get("pdf") or res.get("docx")).with_suffix(".json")
            side.write_text(json.dumps(res, ensure_ascii=False), encoding="utf-8")
            job.update(state="done", result=res, stage="完成")
        except Exception as exc:  # noqa: BLE001  錯訊息交給介面顯示
            job.update(state="error", error=str(exc) or repr(exc), stage="失敗")


def _start_export(law_ids, fmts, plain=False, page_numbers=False):
    """plain=True（考場版）：只有法例原文的 PDF——沒有總目錄和條文索引；page_numbers=True 時頁底有頁碼。"""
    be = _book()
    page_numbers = bool(plain and page_numbers)
    valid = [l["id"] for l in _laws()[0]]
    law_ids = [x for x in law_ids if x in valid]
    fmts = ["pdf"] if plain else [x for x in fmts if x in ("pdf", "docx")]
    if not law_ids or not fmts:
        raise ValueError("沒有選法例或格式")
    order = {x: i for i, x in enumerate(valid)}
    law_ids.sort(key=lambda x: order[x])
    fmts = list(dict.fromkeys(fmts))
    job = {"id": uuid.uuid4().hex[:12], "state": "queued", "stage": "排隊中", "done": 0, "total": 4, "result": None, "error": None, "t0": time.time()}
    key = be.cache_key(law_ids, [l for l in _laws()[0] if l["id"] in law_ids], plain, page_numbers)   # 跟 build() 用同一份法例清單，才算出同一個鍵
    stem = be.file_stem(key, plain, page_numbers)
    files = {f: EXPORTS / ("%s.%s" % (stem, f)) for f in fmts}
    side = EXPORTS / (stem + ".json")
    if side.is_file() and all(p.is_file() for p in files.values()):
        try:
            job.update(state="done", stage="完成（已有相同的匯出檔）", result=json.loads(side.read_text(encoding="utf-8")))
        except ValueError:
            pass
    if job["state"] != "done":
        threading.Thread(target=_run_export, args=(job, law_ids, fmts, plain, page_numbers), daemon=True).start()
    JOBS[job["id"]] = job
    if len(JOBS) > 40:                                   # 只保留最近的工作
        for k in sorted(JOBS, key=lambda k: JOBS[k]["t0"])[:-40]:
            JOBS.pop(k, None)
    return job


def _send_json(handler, payload, status=200):
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


def _send_file(handler, path: Path, download=None):
    data = path.read_bytes()
    ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
    handler.send_response(200)
    handler.send_header("Content-Type", ctype + ("; charset=utf-8" if ctype.startswith("text/") or ctype == "application/json" else ""))
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Cache-Control", "no-cache")
    if download:
        handler.send_header("Content-Disposition", "attachment; filename=\"export.%s\"; filename*=UTF-8''%s" % (download.rsplit(".", 1)[-1], quote(download)))
    handler.end_headers()
    handler.wfile.write(data)


class Handler(BaseHTTPRequestHandler):
    server_version = "UTMStudy/" + __version__

    def do_GET(self):  # noqa: N802（http.server 的命名）
        url = urlparse(self.path)
        path = url.path
        try:
            if path == "/api/health":
                cards = _cards()
                glossary = _read_json("glossary.json") or []
                plan = _read_json("plan.json") or {}
                days = sum(len(s.get("days", [])) for s in plan.get("stages", [])) if isinstance(plan, dict) else 0
                _send_json(self, {
                    "ok": True,
                    "version": __version__,
                    "server_now": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                    "counts": {"docs": len(_docs()), "cards": len(cards), "plan_days": days, "glossary": len(glossary),
                               "laws": len(_laws()[0]), "cloze": len(_cloze())},
                    "content_dir_exists": CONTENT.is_dir(),
                })
            elif path == "/api/meta":
                data = _read_json("meta.json")
                _send_json(self, {"ok": data is not None, "meta": data})
            elif path == "/api/docs":
                _send_json(self, {"ok": True, "docs": _docs()})
            elif path == "/api/doc":
                doc_id = (parse_qs(url.query).get("id") or [""])[0]
                found = _doc(doc_id)
                if not found:
                    _send_json(self, {"ok": False, "error": "doc not found", "id": doc_id}, 404)
                else:
                    item, text = found
                    _send_json(self, {"ok": True, "doc": item, "markdown": text})
            elif path in ("/api/plan", "/api/glossary"):
                name = path.rsplit("/", 1)[1] + ".json"
                data = _read_json(name)
                _send_json(self, {"ok": data is not None, path.rsplit("/", 1)[1]: data})
            elif path == "/api/cards":
                _send_json(self, {"ok": True, "cards": _cards()})
            elif path == "/api/cloze":
                _send_json(self, {"ok": True, "cloze": _cloze()})
            elif path == "/api/laws":
                laws, _, built = _laws()
                _send_json(self, {"ok": True, "built": built, "laws": [_law_meta(l) for l in laws]})
            elif path == "/api/law":
                law_id = (parse_qs(url.query).get("id") or [""])[0]
                law = _laws()[1].get(law_id)
                if not law:
                    _send_json(self, {"ok": False, "error": "law not found", "id": law_id}, 404)
                else:
                    _send_json(self, {"ok": True, "law": law})
            elif path == "/api/law/art":
                qs = parse_qs(url.query)
                law = _laws()[1].get((qs.get("id") or [""])[0])
                raw = (qs.get("n") or ["0"])[0].strip().upper()
                m = re.fullmatch(r"(\d+)(?:-([A-Z]))?", raw)        # 54、54-A、79-E
                n, suf = (int(m.group(1)), m.group(2) or "") if m else (0, "")
                cands = [a for a in (law or {}).get("arts", []) if a["n"] == n and a.get("suf", "") == suf] if law else []
                if len(cands) > 1 and (qs.get("sec") or [""])[0].isdigit():   # 憲法的修正案各部分條號重複：指明部分
                    cands = [a for a in cands if a["sec"] == int(qs["sec"][0])] or cands
                art = cands[0] if cands else None
                if not art:
                    _send_json(self, {"ok": False, "error": "article not found"}, 404)
                else:
                    blocks, b = [], art["b"]
                    while b < len(law["blocks"]) and (b == art["b"] or law["blocks"][b]["t"] not in ("art", "chap")):
                        blocks.append(law["blocks"][b])
                        b += 1
                    _send_json(self, {"ok": True, "law": _law_meta(law), "art": art, "blocks": blocks})
            elif path == "/api/search":
                qs = parse_qs(url.query)
                q = (qs.get("q") or [""])[0][:120]
                terms, hits, counts = _search(q, (qs.get("law") or [""])[0])
                _send_json(self, {"ok": True, "q": q, "terms": terms, "hits": hits, "total": len(hits), "counts": counts})
            elif path == "/api/ai":
                import writing
                _send_json(self, {"ok": True, "ai": writing.ai_status()})
            elif path == "/api/export/status":
                job = JOBS.get((parse_qs(url.query).get("id") or [""])[0])
                if not job:
                    _send_json(self, {"ok": False, "error": "job not found"}, 404)
                else:
                    out = {k: job[k] for k in ("id", "state", "stage", "done", "total", "error")}
                    res = job.get("result") or {}
                    if job["state"] == "done" and res:       # 完成後附上核對結果的摘要（不含伺服器上的檔案路徑）
                        chk = res.get("pdf_check") or {}
                        out["summary"] = {"key": res.get("key"), "articles": res.get("articles"), "pages_total": res.get("pages_total"),
                                          "law_start_pages": chk.get("law_start_pages") or {},
                                          "pdf_check": {k: chk.get(k) for k in ("toc_entries_without_page", "missing_blocks", "lines_not_found", "markers_unlocated", "toc_stable", "revoked_marks")},
                                          "plain": bool(res.get("plain")), "page_numbers": bool(res.get("page_numbers")),
                                          "docx_toc": res.get("docx_toc"), "docx_check": res.get("docx_check")}
                    _send_json(self, {"ok": True, "job": out})
            elif path == "/api/export/file":
                qs = parse_qs(url.query)
                job = JOBS.get((qs.get("id") or [""])[0])
                fmt = (qs.get("fmt") or ["pdf"])[0]
                res = (job or {}).get("result") or {}
                src = res.get(fmt) if fmt in ("pdf", "docx") else None
                target = (EXPORTS / Path(src or "x").name) if src else None
                inline = (qs.get("inline") or [""])[0] == "1"
                if not job or job["state"] != "done" or not target or EXPORTS.resolve() not in target.parents or not target.is_file():
                    self._not_found()
                else:
                    _send_file(self, target, download=None if inline else "法例文本.%s" % fmt)   # inline=1：在新分頁預覽
            elif path == "/":
                _send_file(self, STATIC / "index.html")
            elif path.startswith("/static/"):
                target = (STATIC / path[len("/static/"):]).resolve()
                if STATIC.resolve() not in target.parents or not target.is_file():
                    self._not_found()
                else:
                    _send_file(self, target)
            else:
                self._not_found()
        except BrokenPipeError:
            pass
        except Exception as exc:  # 單一請求出錯不拖垮伺服器
            print(f"[error] {path} {exc!r}", file=sys.stderr)
            try:
                _send_json(self, {"ok": False, "error": "internal error"}, 500)
            except Exception:
                pass

    def do_POST(self):  # noqa: N802
        url = urlparse(self.path)
        path = url.path
        try:
            if self.headers.get("X-UTM") != "1":          # 別的網頁不能跨站呼叫本機伺服器
                _send_json(self, {"ok": False, "error": "missing X-UTM header"}, 403)
                return
            origin = self.headers.get("Origin")
            if origin and not _origin_ok(origin, self.headers.get("Host") or ""):
                _send_json(self, {"ok": False, "error": "origin not allowed"}, 403)
                return
            if LAN and path in _LOCAL_ONLY and not self.client_address[0].startswith("127."):
                _send_json(self, {"ok": False, "error": "產生列印版和 AI 批改只限在這部電腦的瀏覽器操作"}, 403)
                return
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_BODY:
                _send_json(self, {"ok": False, "error": "body too large"}, 413)
                return
            raw = self.rfile.read(n) if n > 0 else b""
            data = json.loads(raw.decode("utf-8")) if raw else {}
            if not isinstance(data, dict):
                raise ValueError("body must be a JSON object")
            if path == "/api/export":
                job = _start_export([str(x) for x in (data.get("laws") or []) if isinstance(x, str)],
                                    [str(x) for x in (data.get("fmts") or ["pdf"]) if isinstance(x, str)],
                                    plain=data.get("plain") is True, page_numbers=data.get("pages") is True)
                _send_json(self, {"ok": True, "job": {k: job[k] for k in ("id", "state", "stage", "done", "total", "error")}})
            elif path in ("/api/check", "/api/grade"):
                import writing
                kind = str(data.get("kind") or "")
                text = str(data.get("text") or "")[:60000]
                topic = str(data.get("topic") or "")[:600]
                if kind not in writing.KINDS:
                    _send_json(self, {"ok": False, "error": "unknown kind"}, 400)
                    return
                if not text.strip():
                    _send_json(self, {"ok": False, "error": "empty text"}, 400)
                    return
                out = {"ok": True, "check": writing.check(kind, text, topic)}
                if path == "/api/grade" and data.get("ai"):
                    out["ai"] = writing.grade(kind, text, topic)
                _send_json(self, out)
            else:
                self._not_found()
        except (ValueError, TypeError) as exc:
            _send_json(self, {"ok": False, "error": str(exc)}, 400)
        except BrokenPipeError:
            pass
        except Exception as exc:  # noqa: BLE001
            print(f"[error] POST {path} {exc!r}", file=sys.stderr)
            try:
                _send_json(self, {"ok": False, "error": "internal error"}, 500)
            except Exception:
                pass

    def _not_found(self):
        _send_json(self, {"ok": False, "error": "not found"}, 404)

    def log_message(self, fmt, *args):  # 安靜模式：只記 API 錯誤
        code = args[1] if len(args) > 1 else ""
        if str(code).startswith(("4", "5")):
            sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))


def main():
    global LAN
    parser = argparse.ArgumentParser(description="UTM 備考頻道 本機後端")
    parser.add_argument("--no-open", action="store_true", help="不自動開瀏覽器（背景跑用）")
    parser.add_argument("--port", type=int, default=int(os.environ.get("UTM_STUDY_PORT", DEFAULT_PORT)))
    parser.add_argument("--lan", action="store_true",
                        help="也讓同一個區域網路的裝置連線（例如手機）；沒有密碼，同一個網絡的人都開得到")
    args = parser.parse_args()

    if not CONTENT.is_dir():
        raise SystemExit(f"找不到內容目錄：{CONTENT}")
    mimetypes.add_type("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx")

    LAN = args.lan
    ThreadingHTTPServer.allow_reuse_address = True
    ThreadingHTTPServer.request_queue_size = 128       # 等候連線的佇列：預設只有 5，頁面一次載入十多個檔案時，多出來的連線會被重設（瀏覽器顯示 ERR_CONNECTION_RESET）
    httpd = ThreadingHTTPServer(("0.0.0.0" if LAN else HOST, args.port), Handler)
    url = f"http://{HOST}:{args.port}/"
    print(f"UTM 備考頻道 v{__version__} → {url}" + ("（本機；Ctrl+C 停止）" if not LAN else "（本機）"), flush=True)
    if LAN:
        ip = _lan_ip()
        print("區域網路模式：同一個網絡的裝置都能開這個網站，沒有密碼；這部電腦睡眠或關機就連不到。", flush=True)
        print("手機／平板（要連同一個 Wi-Fi）：" + (f"http://{ip}:{args.port}/" if ip else f"找不到這部電腦的區域網路位址，請在「系統設定 › Wi-Fi」查看 IP，手機開 http://<IP>:{args.port}/"), flush=True)
        print("產生列印版和 AI 批改只限在這部電腦的瀏覽器操作。", flush=True)
    if not args.no_open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
