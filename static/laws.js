/* UTM 備考頻道 — 法例原文庫（閱讀、關鍵詞搜尋、跳到第 X 條、無標註列印版）
   條文是公報頁面的文字；這裡一律用 textContent 放進頁面，不當 HTML 解讀。 */
(function () {
  "use strict";
  const U = window.UTM;
  const { $, $$, esc, LS, view, toast, setTitle, badgeLevel } = U;
  const K_EXP = "utm.export.ui.v1";
  const CHANGED = ["constitution", "basiclaw", "cpa", "helaw", "csstatute", "career"];   // 公報原始 PDF 不是現行文本，或頁面不提供 PDF
  let laws = null, seq = 0, searchSeq = 0;      // seq：路由先後；searchSeq：搜尋先後
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const wan = (n) => (n >= 10000 ? (n / 10000).toFixed(1) + " 萬" : String(n));
  async function getLaws() {
    if (!laws) laws = (await U.getJson("/api/laws")).laws || [];
    return laws;
  }
  function errorPanel(err) {
    return `<section class="panel"><h2>載不到法例</h2><p class="error">${esc(err && err.message ? err.message : err)}</p>
      <p class="muted">content/laws.json 由 <code>python3 -I tools/build_laws.py</code> 產生；請確認它存在，再重新整理。</p></section>`;
  }

  /* ───── 條號的輸入：79-E、第79-E條、一百零六 ───── */
  function cn2int(s) {
    const D = { 零: 0, 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    let total = 0, cur = 0;
    for (const ch of s) {
      if (ch in D) cur = D[ch];
      else if (ch === "十") { total += (cur || 1) * 10; cur = 0; }
      else if (ch === "百") { total += (cur || 1) * 100; cur = 0; }
    }
    return total + cur;
  }
  function parseArt(s) {
    const t = String(s || "").replace(/[\s第條]/g, "").replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 65248)).toUpperCase();
    let n = null, suf = "";
    const m = t.match(/^(\d+)(?:-?([A-Z]))?/);
    const cn = t.match(/^([零〇一二三四五六七八九十百]+)(?:-?([A-Z]))?/);
    if (m) { n = Number(m[1]); suf = m[2] || ""; } else if (cn) { n = cn2int(cn[1]); suf = cn[2] || ""; }
    return n == null ? null : { n, suf };
  }
  const artName = (a) => "第" + a.n + (a.suf ? "-" + a.suf : "") + "條";

  /* ───── 搜尋結果 ───── */
  function renderHits(box, r, current) {
    box.innerHTML = "";
    const counts = Object.keys(r.counts || {}).map((k) => (U.LAW[k] ? U.LAW[k].title : k) + " " + r.counts[k]).join("、");
    box.appendChild(el("p", "muted small", r.hits.length ? "找到 " + r.total + " 處" + (r.total > r.hits.length ? "（顯示前 " + r.hits.length + " 處，可再加關鍵詞縮小範圍）" : "") + "：" + counts : "找不到「" + r.q + "」。多個詞用空格分開，會找同時出現這些詞的段落。"));
    const list = el("div", "hits");
    r.hits.forEach((h) => {
      const a = el("a", "hit");
      a.href = "#law/" + encodeURIComponent(h.law) + "?b=" + h.b + "&m=" + encodeURIComponent(h.m) + "&q=" + encodeURIComponent(r.q);
      a.setAttribute("data-b", h.b);
      a.setAttribute("data-m", h.m);
      if (h.law === current) a.setAttribute("data-same", "1");
      const where = el("span", "hit-where");
      where.appendChild(el("b", "hit-law", U.LAW[h.law] ? U.LAW[h.law].title : h.law));
      where.appendChild(document.createTextNode("　" + (h.a || (h.n != null ? "第 " + h.n + " 條" : "")) + (h.tp ? " " + h.tp : "") + (h.c ? "　› " + h.c : "")));
      const txt = el("span", "hit-text");
      txt.appendChild(document.createTextNode("…" + h.pre));
      txt.appendChild(el("mark", "", h.m));
      txt.appendChild(document.createTextNode(h.post + "…"));
      a.appendChild(where);
      a.appendChild(txt);
      list.appendChild(a);
    });
    box.appendChild(list);
  }
  function bindHits(box, law) {
    box.addEventListener("click", (e) => {
      const a = e.target.closest("a.hit");
      if (!a || !a.hasAttribute("data-same")) return;          // 同一部法例：直接捲過去，不重新載入
      e.preventDefault();
      goTo(Number(a.getAttribute("data-b")), a.getAttribute("data-m"));
    });
  }

  /* ═══════════ 法例總覽 ═══════════ */
  function lawRows(list, pickable) {
    return list.map((l) => `<div class="law-row">
      ${pickable ? `<input type="checkbox" data-pick="${esc(l.id)}" aria-label="勾選 ${esc(l.title)}">` : ""}
      <span class="law-no">${esc(l.no)}</span>
      <span class="law-body"><a class="law-title" href="#law/${esc(l.id)}">${esc(l.title)}</a> ${badgeLevel(l.level)}
        <span class="muted small">${esc(l.cite)}</span>
        <span class="muted small">${l.arts.length} 個條號 · 約 ${wan(l.chars)}字${l.n_notes ? " · 公報編者註 " + l.n_notes + " 則（這裡不顯示）" : ""} · <a href="${esc(l.url)}" target="_blank" rel="noopener">公報原頁 ↗</a></span></span>
      <a class="btn small" href="#law/${esc(l.id)}">閱讀</a>
    </div>`).join("");
  }

  U.routes.laws = async () => {
    const my = ++seq;
    setTitle("法例");
    view.innerHTML = `<p class="loading">載入法例目錄…</p>`;
    let list;
    try { list = await getLaws(); } catch (err) { view.innerHTML = errorPanel(err); return; }
    if (my !== seq) return;
    const exp = Object.assign({ laws: list.map((l) => l.id), pdf: true, docx: true, plain: false, pages: false }, LS.get(K_EXP, {}) || {});
    exp.laws = exp.laws.filter((id) => list.some((l) => l.id === id));
    if (!exp.laws.length) exp.laws = list.map((l) => l.id);
    const remote = !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);   // 不是在本機版的位址開（手機經區域網路，或 GitHub Pages 的網站版）：只能閱讀
    view.innerHTML = `
      <section class="hero"><h1>法例原文庫</h1>
        <p class="muted">考試範圍 14 部法例的公報繁體文本（整合頁面）。預習用：可以搜尋、跳到第 X 條；要帶進考場的列印版在頁底。</p></section>
      <section class="panel no-gl no-print">
        <div class="row"><input type="search" id="lib-q" placeholder="全庫搜尋關鍵詞，例如：輪值津貼" aria-label="全庫搜尋"><button type="button" class="btn" id="lib-go">搜尋</button></div>
        <div id="lib-hits" class="hits-box"></div>
      </section>
      <section class="panel no-gl">
        <h2>14 部法例 <span class="muted small">共 ${list.reduce((a, l) => a + l.arts.length, 0)} 個條號</span></h2>
        <div class="law-list">${lawRows(list, false)}</div>
      </section>
      <section class="panel no-gl" id="export-panel">
        <h2>無標註列印版（PDF／DOCX）</h2>
        ${remote ? `<p class="small exp-note"><strong>${U.static ? "網站版只能閱讀：" : "手機上只能閱讀："}</strong>產生列印版和 AI 批改${U.static ? "要在電腦上的本機版使用（在專案資料夾執行 ./start.sh，開 http://127.0.0.1:8799）" : "請在電腦的瀏覽器操作（檔案存在電腦裡）"}。</p>` : ""}
        <p class="muted small">把勾選的法例排成一本黑白文本，公報的編者註（「已更改」「已廢止」等）和星號全部移除。<strong>溫習版</strong>：前面是總目錄（法規、編章、附件和表格的頁碼）和條文頁碼索引，之後是逐部原文，頁底有頁碼。<strong>考場版</strong>：只有逐部原文，每部從新的一頁開始，沒有目錄和索引，全部排進同一個 PDF；頁碼可選（預設沒有）。</p>
        <div class="law-list is-pick">${lawRows(list, true)}</div>
        <div class="row exp-row">
          <strong>版本</strong>
          <label><input type="radio" name="exp-ver" id="ver-study" ${exp.plain ? "" : "checked"}> 溫習版</label>
          <label><input type="radio" name="exp-ver" id="ver-exam" ${exp.plain ? "checked" : ""}> 考場版（只有法例原文）</label>
          <label id="ver-pages-label"><input type="checkbox" id="ver-pages" ${exp.pages ? "checked" : ""}> 頁底加頁碼</label>
        </div>
        <div class="row exp-row">
          <strong>格式</strong>
          <label><input type="checkbox" id="fmt-pdf" ${exp.pdf ? "checked" : ""}> PDF</label>
          <label><input type="checkbox" id="fmt-docx" ${exp.docx ? "checked" : ""}> DOCX（可在 Word 裡改字體再印）</label>
          <button type="button" class="chip-btn" data-sel="all">全選</button>
          <button type="button" class="chip-btn" data-sel="none">清除</button>
          <button type="button" class="chip-btn" data-sel="changed">只選需要現行文本的 6 部</button>
          <span class="muted small exp-groups">四色分夾：</span>
          <button type="button" class="chip-btn" data-sel="red">🔴 紅夾</button>
          <button type="button" class="chip-btn" data-sel="blue">🔵 藍夾</button>
          <button type="button" class="chip-btn" data-sel="green">🟢 綠夾</button>
          <button type="button" class="chip-btn" data-sel="yellow">🟡 黃夾</button>
          <button type="button" class="btn primary" id="exp-go">產生列印版</button>
        </div>
        <p class="muted small">產生後檔案放在專案的 <code>exports/</code>。同樣的選取再做一次會直接用已有的檔案。</p>
        <p class="small exp-note"><strong>先確認再用：</strong>這不是官方出版物，它由公報整合頁面產生，並按你的選擇移除了編者註；能不能帶入考場，請先向大學行政及財政輔助處確認。「［廢止］」「［不生效］」是公報本身的狀態標示，予以保留。憲法收的是公報的 1982 年原文加五次修正案，沒有整合。</p>
        <div id="exp-progress" hidden><p id="exp-stage" class="muted small"></p><div class="bar"><i id="exp-bar" style="width:4%"></i></div></div>
        <div id="exp-result"></div>
      </section>`;
    $$("[data-pick]").forEach((b) => { b.checked = exp.laws.includes(b.getAttribute("data-pick")); });
    const doSearch = async () => {
      const q = $("#lib-q").value.trim(), box = $("#lib-hits");
      if (!q) { box.innerHTML = ""; return; }
      box.innerHTML = `<p class="muted small">搜尋中…</p>`;
      const t = ++searchSeq;
      try { const r = await U.getJson("/api/search?q=" + encodeURIComponent(q)); if (t !== searchSeq) return; renderHits(box, r, ""); }
      catch (err) { box.innerHTML = `<p class="error">${esc(err && err.message ? err.message : err)}</p>`; }
    };
    $("#lib-go").addEventListener("click", doSearch);
    $("#lib-q").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });
    $("#export-panel").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sel]");
      if (!b) return;
      const mode = b.getAttribute("data-sel");
      $$("[data-pick]").forEach((x) => {
        const id = x.getAttribute("data-pick");
        x.checked = mode === "all" ? true : mode === "none" ? false : GROUPS[mode] ? GROUPS[mode].includes(id) : CHANGED.includes(id);
      });
    });
    $("#exp-go").addEventListener("click", () => runExport(list));
    if (remote) $("#exp-go").disabled = true;
    const syncVer = () => {                     // 考場版只有 PDF：DOCX 的勾選停用；頁碼的選項只在考場版可用
      const plain = $("#ver-exam").checked;
      $("#fmt-pdf").disabled = plain;
      $("#fmt-docx").disabled = plain;
      if (plain) { $("#fmt-pdf").checked = true; $("#fmt-docx").checked = false; }
      $("#ver-pages").disabled = !plain;
      if (!plain) $("#ver-pages").checked = false;
    };
    $$('input[name="exp-ver"]').forEach((r) => r.addEventListener("change", syncVer));
    syncVer();
  };

  async function runExport(list) {
    const ids = $$("[data-pick]").filter((b) => b.checked).map((b) => b.getAttribute("data-pick")).sort((a, b) => list.findIndex((l) => l.id === a) - list.findIndex((l) => l.id === b));
    const plain = $("#ver-exam").checked, pages = plain && $("#ver-pages").checked;
    const fmts = plain ? ["pdf"] : [$("#fmt-pdf").checked ? "pdf" : "", $("#fmt-docx").checked ? "docx" : ""].filter(Boolean);
    if (!ids.length || !fmts.length) { toast("先勾選法例和格式"); return; }
    LS.set(K_EXP, { laws: ids, pdf: $("#fmt-pdf").checked, docx: $("#fmt-docx").checked, plain, pages });
    const prog = $("#exp-progress"), bar = $("#exp-bar"), stage = $("#exp-stage"), res = $("#exp-result"), go = $("#exp-go");
    prog.hidden = false; res.innerHTML = ""; go.disabled = true;
    try {
      let job = (await U.postJson("/api/export", { laws: ids, fmts, plain, pages })).job;
      job = (await U.getJson("/api/export/status?id=" + job.id)).job;      // 已有相同檔案時直接是完成狀態：先取一次核對摘要
      const t0 = performance.now();
      while (job.state === "queued" || job.state === "running") {
        bar.style.width = job.total ? Math.max(4, Math.round((100 * job.done) / job.total)) + "%" : "4%";
        stage.textContent = job.stage + (job.total ? "（" + job.done + "／" + job.total + "）" : "") + "　" + ids.length + " 部法例，首次約需 15 秒";
        if (performance.now() - t0 > 10 * 60000) throw new Error("等太久了，請重新整理再試");
        await new Promise((r) => setTimeout(r, 400));
        job = (await U.getJson("/api/export/status?id=" + job.id)).job;
      }
      if (job.state !== "done") throw new Error(job.error || "匯出失敗");
      bar.style.width = "100%";
      stage.textContent = "完成";
      const s = job.summary || {}, chk = s.pdf_check || {};
      res.appendChild(el("h3", "", s.plain ? "考場版已產生（只有法例原文）" : "列印版已產生"));
      const links = el("p", "exp-links");
      const file = (fmt, inline) => "/api/export/file?id=" + job.id + "&fmt=" + fmt + (inline ? "&inline=1" : "");
      if (fmts.includes("pdf")) {
        const a = el("a", "btn primary", "下載 PDF" + (s.pages_total ? "（" + s.pages_total + " 頁）" : "")); a.href = file("pdf"); links.appendChild(a);
        const o = el("a", "btn", "在新分頁預覽"); o.href = file("pdf", true); o.target = "_blank"; o.rel = "noopener"; links.appendChild(o);
      }
      if (fmts.includes("docx")) { const a = el("a", "btn primary", "下載 DOCX"); a.href = file("docx"); links.appendChild(a); }
      res.appendChild(links);
      const ul = el("ul", "tight small");
      if (s.plain) {
        ul.appendChild(el("li", "", "只有法例原文：沒有總目錄和條文索引，" + (s.page_numbers ? "頁底有頁碼" : "沒有頁碼") + "，" + ids.length + " 部法例都在這一個 PDF 裡，每部從新的一頁開始。"));
        ul.appendChild(el("li", "", "逐行核對：正文有 " + (chk.missing_blocks || 0) + " 個段落沒在 PDF 裡找到，有 " + (chk.lines_not_found || 0) + " 行沒對上。"));
        ul.appendChild(el("li", "", "公報只用星號加註表示已廢止的條文，已照官方《通則》的寫法標示，共 " + (chk.revoked_marks || 0) + " 處。"));
        ul.appendChild(el("li", "", "檔案也在專案的 exports/ 資料夾。列印時選 A4、雙面、100%（不要縮放）。"));
      } else {
        ul.appendChild(el("li", "", "條文索引 " + (s.articles || 0) + " 項；條號、章名和法規名稱的頁碼全部在產生的 PDF 裡對到了" + (chk.markers_unlocated ? "，有 " + chk.markers_unlocated + " 處沒對上" : "") + "。"));
        ul.appendChild(el("li", "", "總目錄的頁碼排了兩次才定下來（" + (chk.toc_stable === false ? "兩次結果不一致，請檢查" : "兩次一致") + "）；目錄裡沒有頁碼的項目：" + (chk.toc_entries_without_page || 0) + "。"));
        ul.appendChild(el("li", "", "逐行核對：正文有 " + (chk.missing_blocks || 0) + " 個段落沒在 PDF 裡找到，有 " + (chk.lines_not_found || 0) + " 行沒對上。"));
      }
      if (fmts.includes("docx") && s.docx_check) {
        const dc = s.docx_check;
        ul.appendChild(el("li", "", "DOCX 的總目錄和條文索引是固定的表格（" + (s.docx_toc || "") + " 排版，共 " + (dc.pages_total || 0) + " 頁；" + (dc.markers_unlocated ? "有 " + dc.markers_unlocated + " 處沒對上" : "頁碼全部對到") + "）。在 Word 裡開，斷行略有不同，頁碼可能差一兩頁；要準確請印 PDF。"));
      }
      if (!s.plain) ul.appendChild(el("li", "", "檔案也在專案的 exports/ 資料夾。列印時選 A4、雙面、100%（不要縮放），頁碼才對得上。"));
      res.appendChild(ul);
      const start = s.law_start_pages || {};
      if (Object.keys(start).length) {
        const p = el("p", "small muted", "各部開始頁：" + Object.keys(start).map((k) => (U.LAW[k] ? U.LAW[k].title : k) + " " + start[k]).join("、"));
        res.appendChild(p);
      }
      res.scrollIntoView({ block: "nearest" });
    } catch (err) {
      res.appendChild(el("p", "error", "匯出失敗：" + (err && err.message ? err.message : err)));
    }
    go.disabled = false;
  }

  /* ═══════════ 閱讀 ═══════════ */
  const REV_MARK = { R: "［廢止］", N: "［不生效］" };       // build_laws.py 記下的 fl：公報只用星號加註表示廢止的條文（跟列印版的寫法相同）
  // 四色分夾（按帶入考場的分組）：紅＝澳旅大專屬法規，藍＝程序與採購，綠＝公職制度與評核，黃＝憲制與高等教育框架
  const GROUPS = { red: ["utm-law", "utm-charter", "utm-staff"], blue: ["cpa", "proc-law", "proc-reg"],
                   green: ["csstatute", "career", "eval31", "eval8"], yellow: ["constitution", "basiclaw", "helaw", "hereg"] };
  const LABEL_ONLY = /^[（(]?[一二三四五六七八九十百]+[）)]?[、．，]?$/;   // 只有款、項編號的段落：標記接在同一行
  function tableEl(b, bi) {
    const wrap = el("div", "table-wrap"), tb = el("table", "law-tab");
    tb.id = "b" + bi;
    b.rows.forEach((row) => {
      const tr = document.createElement("tr");
      row.forEach((c) => { const td = el(c.h ? "th" : "td", "", (c.x || "") + (REV_MARK[c.fl] || "")); if (c.cs > 1) td.colSpan = c.cs; if (c.rs > 1) td.rowSpan = c.rs; tr.appendChild(td); });
      tb.appendChild(tr);
    });
    wrap.appendChild(tb);
    return wrap;
  }
  function renderBlocks(main, law) {
    const frag = document.createDocumentFragment();
    law.blocks.forEach((b, bi) => {
      const t = b.t, mark = REV_MARK[b.fl] || "";
      let node = null;
      if (t === "art") {
        node = el("h3", "law-art", b.x);
        if (b.tp) node.appendChild(el("span", "tp", b.tp));
        if (mark) node.appendChild(el("span", "law-rev", mark));
      } else if (t === "chap") {
        node = el(b.lv === 1 ? "h2" : b.lv === 2 ? "h3" : "h4", "law-ch law-ch" + b.lv, b.x + (b.tp ? "　" + b.tp : ""));
        if (mark) node.appendChild(el("span", "law-rev", mark));
      } else if (t === "table") node = tableEl(b, bi);
      else if (t === "img") {
        node = el("img", "law-img");
        node.alt = "公報以圖片呈現的公式或表格";
        // 只載入自己整理的圖（/static/lawimg/…），並改成相對路徑：GitHub Pages 的子路徑也找得到
        const src = String(b.x || "");
        node.src = /^\/static\/lawimg\/[A-Za-z0-9._-]+$/.test(src) ? src.slice(1) : "";
      } else if (t === "hr") node = document.createElement("hr");
      else if (t === "h1" || t === "nav" || t === "note") return;        // 法規名稱已在標題；頁面目錄和編者註不顯示
      else if (/^h[2-6]$/.test(t)) {
        node = el("p", "law-hd", b.x);
        if (mark) node.appendChild(el("span", "law-rev", mark));
      } else node = el("p", "law-p", (b.x || "") + mark);
      node.id = "b" + bi;
      frag.appendChild(node);
    });
    main.appendChild(frag);
  }
  function renderSide(side, law, id) {
    const root = { lv: 0, kids: [] }, stack = [root];
    law.blocks.forEach((b, bi) => {
      if (b.t === "chap") {
        while (stack.length > 1 && stack[stack.length - 1].lv >= b.lv) stack.pop();
        const node = { lv: b.lv, x: b.x, tp: b.tp, kids: [] };
        stack[stack.length - 1].kids.push(node);
        stack.push(node);
      } else if (b.t === "art") stack[stack.length - 1].kids.push({ art: b, bi });
    });
    const build = (node) => {
      const box = document.createDocumentFragment();
      node.kids.forEach((k) => {
        if (k.art) {
          const a = el("a", "law-ol-art", k.art.x + (k.art.tp ? " " + k.art.tp : ""));
          a.href = "#law/" + id + "?b=" + k.bi;
          a.setAttribute("data-b", k.bi);
          box.appendChild(a);
        } else {
          const det = el("details", "law-ol");
          if (k.lv === 1) det.open = true;
          det.appendChild(el("summary", "", k.x + (k.tp ? "　" + k.tp : "")));
          det.appendChild(build(k));
          box.appendChild(det);
        }
      });
      return box;
    };
    side.appendChild(el("p", "law-side-h", "目錄"));
    side.appendChild(build(root));
  }
  function markIn(root, m) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.nodeValue.indexOf(m);
      if (i < 0) continue;
      const frag = document.createDocumentFragment();
      frag.appendChild(document.createTextNode(node.nodeValue.slice(0, i)));
      frag.appendChild(el("mark", "", m));
      frag.appendChild(document.createTextNode(node.nodeValue.slice(i + m.length)));
      node.parentNode.replaceChild(frag, node);
      return true;
    }
    return false;
  }
  function flashTo(target) {                                           // 閃一下並捲到這個元素
    $$(".is-target", $("#law-main")).forEach((x) => x.classList.remove("is-target"));
    target.classList.add("is-target");
    target.scrollIntoView({ block: "start" });
  }
  function goTo(bi, m) {
    if (!$("#law-main")) return;
    $$("mark", $("#law-main")).forEach((k) => k.replaceWith(document.createTextNode(k.textContent)));
    let target = document.getElementById("b" + bi);
    if (!target) return;
    if (m && markIn(target, m)) target = $("mark", target) || target;
    flashTo(target);
  }

  /* ───── 當日範圍（由路徑表或速查地圖帶 ?day=…&r=…[&c=…] 進來）：在正文和左側目錄標出今天要讀的條 ─────
     回傳範圍第一條的區塊編號（沒有範圍就回 null），讓閱讀頁捲過去。 */
  function applyRange(main, side, law, q) {
    const day = U.planDay(Number(q.get("day")));
    const ranges = U.parseRanges(q.get("r"));
    if (!ranges.length && /^\d+$/.test(q.get("start") || "")) {        // 也接受 start=72&end=98 的寫法
      ranges.push([+q.get("start"), /^\d+$/.test(q.get("end") || "") ? +q.get("end") : +q.get("start")]);
    }
    const chapters = String(q.get("c") || "").split(",").map(Number).filter((x) => x >= 1);
    if (chapters.length) {                                             // 重點章 → 這一章的條號範圍
      const chaps = law.chaps.filter((h) => h.lv === 2).sort((a, b) => a.b - b.b);
      chaps.forEach((h, i) => {
        const m = h.x.match(/^第([零〇一二三四五六七八九十百]+)章$/);
        if (!m || !chapters.includes(cn2int(m[1]))) return;
        const end = chaps[i + 1] ? chaps[i + 1].b : Infinity;
        const inCh = law.arts.filter((a) => !a.sec && a.b > h.b && a.b < end);
        if (inCh.length) ranges.push([inCh[0].n, inCh[inCh.length - 1].n]);
      });
    }
    ranges.sort((a, b) => a[0] - b[0]);
    if (!day && !ranges.length) return null;                           // 不是帶著當日範圍進來的
    const inside = law.arts.filter((a) => !a.sec && ranges.some(([x, y]) => a.n >= x && a.n <= y));
    const who = day ? "D" + day.d : "";
    inside.forEach((a) => { const h = document.getElementById("b" + a.b); if (h) h.classList.add("in-range"); });
    ranges.forEach(([lo, hi]) => {                                     // 每一段的起訖各插一行標記
      const seg = inside.filter((a) => a.n >= lo && a.n <= hi);
      if (!seg.length) return;
      const label = (who ? who + " " : "") + "範圍：" + U.fmtRanges([[lo, hi]]);
      let pb = seg[0].b - 1;                                           // 起點：連同緊接在第一條上面的章、節標題一起放到標記之後
      while (pb >= 0 && law.blocks[pb].t === "chap") pb--;
      const first = document.getElementById("b" + (pb + 1));
      if (first) main.insertBefore(el("div", "range-start", "▼ " + label), first);
      let nb = seg[seg.length - 1].b + 1;                              // 終點：這一段最後一條的內容之後、下一個標題或條文之前
      while (nb < law.blocks.length && law.blocks[nb].t !== "art" && law.blocks[nb].t !== "chap") nb++;
      const endMark = el("div", "range-end", "▲ " + label + " 到此為止");
      const at = document.getElementById("b" + nb);
      if (at) main.insertBefore(endMark, at); else main.appendChild(endMark);
    });
    side.classList.add("is-range");
    inside.forEach((a) => {                                            // 左側目錄：在範圍內的條標出來，不在範圍內的變淡
      const link = side.querySelector('a[data-b="' + a.b + '"]');
      if (!link) return;
      link.classList.add("in-range");
      for (let d = link.parentElement; d && d !== side; d = d.parentElement) if (d.tagName === "DETAILS") d.classList.add("has-range");
    });
    for (let d = side.querySelector("a.law-ol-art.in-range"); d && d !== side; d = d.parentElement) if (d.tagName === "DETAILS") d.open = true;

    const aimed = ranges.length > 0;
    const hasMark = inside.length > 0;
    const docId = U.LAW[law.id] ? U.LAW[law.id].doc : null;            // 這部法例的速查地圖（有的話）
    const docHref = docId && day && (day.docs || []).includes(docId) ? U.planDocHref(day, docId) : docId ? "#doc/" + docId : "";
    const bar = el("aside", "range-bar");
    bar.innerHTML = `
      <div class="range-text">
        <strong>${esc(aimed ? (who ? "目前顯示 " + who + " " : "目前顯示") + "範圍：" + U.fmtRanges(ranges) : who + "：這一天讀全篇，沒有指定條號範圍")}</strong>
        ${day ? `<span class="range-task">${esc(day.task)}</span>` : ""}
        ${aimed && !hasMark ? `<span class="range-task">這部法例裡找不到這個範圍的條文，只顯示提示。</span>` : ""}
      </div>
      <div class="range-acts">
        ${hasMark ? `<button type="button" class="btn" id="range-next" title="捲到這一段的結尾；下一段的起點；循環到最後一段的結尾">下一段 ↓</button>` : ""}
        ${docHref ? `<a class="btn" href="${esc(docHref)}">速查地圖</a>` : ""}
        ${day ? `<a class="btn amber" href="#plan?d=${day.d}">↩ 返回路徑表勾 ${who}</a>` : ""}
        ${hasMark ? `<button type="button" class="btn" id="range-clear">清除標記</button>` : ""}
      </div>`;
    const tools = $(".law-tools");
    tools.parentNode.insertBefore(bar, tools);
    const topbar = $(".topbar"), th = topbar ? topbar.offsetHeight : 0;
    if (topbar) bar.style.top = th + "px";                             // 提示條吸在頂欄下面（窄螢幕由 CSS 改回一般排列）
    const sticky = getComputedStyle(bar).position === "sticky";
    const under = th + (sticky ? bar.offsetHeight + 12 : 0);           // 提示條的下緣：左側目錄和捲動停留位置都讓出這個高度
    view.style.setProperty("--law-top", under + "px");
    view.style.setProperty("--law-scroll", (under || th + 8) + "px");
    const next = bar.querySelector("#range-next");
    if (next) next.addEventListener("click", () => {
      const stops = $$(".range-start, .range-end", main);
      const t = stops.find((x) => x.getBoundingClientRect().top > under + 4) || stops[stops.length - 1];
      if (t) t.scrollIntoView({ behavior: "smooth", block: t.classList.contains("range-end") ? "center" : "start" });
    });
    const clear = bar.querySelector("#range-clear");
    if (clear) clear.addEventListener("click", () => {
      $$(".in-range", main).forEach((x) => x.classList.remove("in-range"));
      $$(".range-start, .range-end", main).forEach((x) => x.remove());
      side.classList.remove("is-range");
      $$(".in-range", side).forEach((x) => x.classList.remove("in-range"));
      $$("details.has-range", side).forEach((x) => x.classList.remove("has-range"));
      bar.remove();
      view.style.removeProperty("--law-top");
      view.style.removeProperty("--law-scroll");
      history.replaceState(null, "", "#law/" + law.id);                // 網址上的參數一併清掉；不重新載入
      toast("已清除標記");
    });
    if (!hasMark) return null;                                        // 只有 day、或範圍裡找不到條文：不用捲
    return main.querySelector(".range-start") || document.getElementById("b" + inside[0].b);   // 捲到起點標記：它排在第一條上面的章、節標題之前
  }

  U.routes.law = async (arg) => {
    const my = ++seq;
    const id = String(arg || "");                                    // 查詢字串（?a=79&q=…）已由 parseHash 拆開
    const q = new URLSearchParams(U.hashQuery());
    setTitle("法例");
    view.innerHTML = `<p class="loading">載入條文中…</p>`;
    let law, list;
    try { law = (await U.getJson("/api/law?id=" + encodeURIComponent(id))).law; list = await getLaws(); }
    catch (err) { view.innerHTML = errorPanel(/law not found/i.test(String(err && err.message)) ? new Error("沒有這部法例：" + id) : err); return; }
    if (my !== seq) return;
    if (!law || !law.blocks) { view.innerHTML = errorPanel(new Error("沒有這部法例：" + id)); return; }
    const secLabel = (s, i) => { const y = (s.title.match(/(19|20)\d\d/) || [])[0]; return y ? y + " 年修正案" : "第 " + (i + 1) + " 部分"; };
    const secs = law.secs.length ? `<select id="law-sec" aria-label="部分"><option value="0">原文</option>${law.secs.map((s, i) => `<option value="${i + 1}">${esc(secLabel(s, i))}</option>`).join("")}</select>` : "";
    view.innerHTML = `
      <section class="hero"><h1><span class="law-no">${esc(law.no)}</span>${esc(law.title)}</h1>
        <p class="muted small">${badgeLevel(law.level)} ${esc(law.cite)}　<a class="no-print" href="${esc(law.url)}" target="_blank" rel="noopener">公報原頁 ↗</a>　<a class="no-print" href="#laws">← 法例總覽與列印版</a></p></section>
      <section class="panel no-gl law-tools">
        <div class="row">
          <span>跳到第 <input id="law-jump" placeholder="79-E" size="7" autocomplete="off" aria-label="條號"> 條</span>${secs}<button type="button" class="btn" id="law-jump-go">前往</button>
          <span class="muted small">${law.arts.length} 個條號 · 約 ${wan(law.chars)}字</span>
        </div>
        <div class="row">
          <input type="search" id="law-q" placeholder="在這部法例裡搜尋關鍵詞" value="${esc(q.get("q") || "")}" aria-label="搜尋這部法例">
          <label class="muted small"><input type="checkbox" id="law-all"> 全庫搜尋</label>
          <button type="button" class="btn" id="law-search">搜尋</button>
        </div>
        <div id="law-hits" class="hits-box"></div>
      </section>
      <div class="law-layout">
        <aside class="law-side no-gl" id="law-side"></aside>
        <article class="law-main panel no-gl" id="law-main"></article>
      </div>`;
    const main = $("#law-main"), side = $("#law-side"), hits = $("#law-hits"), jump = $("#law-jump");
    renderBlocks(main, law);
    renderSide(side, law, law.id);
    const rangeStart = applyRange(main, side, law, q);                 // 帶著當日範圍進來：標出正文裡的起訖
    side.addEventListener("click", (e) => {
      const a = e.target.closest("a[data-b]");
      if (!a) return;
      e.preventDefault();
      goTo(Number(a.getAttribute("data-b")));
      history.replaceState(null, "", a.getAttribute("href"));
    });
    const pickSec = () => ($("#law-sec") ? Number($("#law-sec").value) : 0);
    const jumpTo = () => {
      const p = parseArt(jump.value);
      if (!p) { toast("輸入條號，例如 79-E"); return; }
      const cands = law.arts.filter((a) => a.n === p.n && (a.suf || "") === p.suf);
      if (!cands.length) { toast("這部法例沒有第 " + p.n + (p.suf ? "-" + p.suf : "") + " 條"); return; }
      const a = cands.find((x) => x.sec === pickSec()) || cands[0];
      goTo(a.b);
      history.replaceState(null, "", "#law/" + law.id + "?a=" + p.n + (p.suf ? "-" + p.suf : ""));
      if (cands.length > 1) toast("這部法例有 " + cands.length + " 個「" + artName(a) + "」，已跳到" + (a.sec ? "修正案" : "原文") + "的那一個；要另一個請先選部分");
    };
    $("#law-jump-go").addEventListener("click", jumpTo);
    jump.addEventListener("keydown", (e) => { if (e.key === "Enter") jumpTo(); });
    const doSearch = async () => {
      const text = $("#law-q").value.trim();
      if (!text) { hits.innerHTML = ""; return; }
      hits.innerHTML = `<p class="muted small">搜尋中…</p>`;
      const t = ++searchSeq;
      try {
        const r = await U.getJson("/api/search?q=" + encodeURIComponent(text) + ($("#law-all").checked ? "" : "&law=" + encodeURIComponent(law.id)));
        if (t !== searchSeq) return;
        renderHits(hits, r, law.id);
        history.replaceState(null, "", "#law/" + law.id + "?q=" + encodeURIComponent(text));
      } catch (err) { hits.innerHTML = `<p class="error">${esc(err && err.message ? err.message : err)}</p>`; }
    };
    $("#law-search").addEventListener("click", doSearch);
    $("#law-q").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });
    bindHits(hits, law.id);
    if (q.get("b")) goTo(Number(q.get("b")), q.get("m") || "");
    else if (q.get("a")) { jump.value = q.get("a"); jumpTo(); }
    else if (rangeStart) flashTo(rangeStart);
    if (q.get("q")) doSearch();
  };
})();
