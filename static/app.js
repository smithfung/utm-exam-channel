/* UTM 備考頻道 — 前端（核心）
   無框架；資料全部來自 /api/*；個人進度（已讀、筆記、數字卡、路徑表、訓練紀錄）只存在此瀏覽器的 localStorage。
   定位訓練（drill.js）、法例庫（laws.js）、公文挖空與作文批改（writing.js）各在自己的檔案，經由結尾的 window.UTM 接上路由。 */
(function () {
  "use strict";

  /* ───── 小工具 ───── */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  const LS = {
    get(key, fallback) {
      try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); }
      catch (e) { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 私隱模式：略過 */ } }
  };
  const K = {
    theme: "utm.theme", examDate: "utm.examDate", read: "utm.read.v1", notes: "utm.notes.v1",
    cardState: "utm.cards.v1", planDone: "utm.plan.v1", anchor: "utm.anchor.v1", drill: "utm.drill.v1", cardsUi: "utm.cards.ui.v1"
  };

  /* 法規 id（題卡的 law 欄）→ 顯示名稱及對應課程。doc 是速查地圖的 id；沒有速查地圖的法規，連到法例庫的原文 */
  const LAW = {
    notice: { title: "開考通告", doc: "exam-card" },
    cross: { title: "易混淆與交會點", doc: "cross" },
    constitution: { title: "憲法" },
    basiclaw: { title: "基本法" },
    cpa: { title: "行政程序法典", doc: "cpa" },
    helaw: { title: "高教制度" },
    hereg: { title: "高教規章" },
    "utm-law": { title: "大學法律制度", doc: "utm-law" },
    "utm-charter": { title: "大學章程", doc: "utm-charter" },
    "utm-staff": { title: "人員通則", doc: "utm-staff" },
    "proc-law": { title: "公共採購法", doc: "proc-law" },
    "proc-reg": { title: "採購法施行細則", doc: "proc-reg" },
    csstatute: { title: "公職通則" },
    career: { title: "職程制度" },
    eval31: { title: "評核制度" },
    eval8: { title: "評核原則" }
  };
  const SCOPE14 = ["constitution", "basiclaw", "cpa", "helaw", "hereg", "utm-law", "utm-charter", "utm-staff", "proc-law", "proc-reg", "csstatute", "career", "eval31", "eval8"];   // 考試範圍 14 部法例的次序
  const LAW_ORDER = SCOPE14.concat(["notice", "cross"]);
  /* 四色分夾（帶入考場的分組）：紅＝澳旅大專屬法規，藍＝程序與採購，綠＝公職制度與評核，黃＝憲制與高等教育框架。法例庫的匯出面板和定位訓練共用 */
  const FOLDERS = [
    { id: "red", name: "紅夾", mark: "🔴", laws: ["utm-law", "utm-charter", "utm-staff"] },
    { id: "blue", name: "藍夾", mark: "🔵", laws: ["cpa", "proc-law", "proc-reg"] },
    { id: "green", name: "綠夾", mark: "🟢", laws: ["csstatute", "career", "eval31", "eval8"] },
    { id: "yellow", name: "黃夾", mark: "🟡", laws: ["constitution", "basiclaw", "helaw", "hereg"] }
  ];
  const folderOf = (id) => FOLDERS.find((f) => f.laws.includes(id)) || null;
  const lawTitle = (id) => (LAW[id] ? LAW[id].title : id);
  const lawHref = (id) => (LAW[id] && LAW[id].doc ? "#doc/" + LAW[id].doc : "#law/" + id);
  /* 題卡連到法例庫時直接跳到那一條：ref 裡最後一個數字就是條號（可帶 -A 這類附加條字母） */
  const cardLawHref = (c) => {
    const base = lawHref(c.law);
    if (LAW[c.law] && LAW[c.law].doc) return base;
    const nums = String(c.ref || "").match(/\d+(?:-[A-Z])?/g) || [];
    return base + (nums.length ? "?a=" + nums[nums.length - 1] : "");
  };

  const state = { meta: null, docs: [], cards: [], plan: null, glossary: [], cloze: [], ai: null, ready: false };
  let routeToken = 0;
  let toastTimer = null;

  const view = $("#view");
  const tip = $("#tooltip");

  /* ───── 日期 ───── */
  const WD = ["日", "一", "二", "三", "四", "五", "六"];
  const toUTC = (iso) => { const p = iso.split("-").map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); };
  const addDays = (iso, n) => new Date(toUTC(iso) + n * 86400000).toISOString().slice(0, 10);
  const weekday = (iso) => WD[new Date(toUTC(iso)).getUTCDay()];
  const diffDays = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 86400000);
  const todayISO = () => { const n = new Date(); return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0"); };
  const isWeekend = (iso) => { const w = new Date(toUTC(iso)).getUTCDay(); return w === 0 || w === 6; };
  const fmtMD = (iso) => { const p = iso.split("-"); return Number(p[1]) + "/" + Number(p[2]); };

  /* ───── 資料 ───── */
  const STATIC = !!window.UTM_STATIC;            // 靜態版（GitHub Pages）：沒有伺服器，資料由 offline.js 讀建站時寫好的 api/*.json
  async function getJson(url) {
    if (STATIC) return window.UTMOffline.get(url);
    const res = await fetch(url, { cache: "no-store" });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.ok !== true) throw new Error((data && data.error) || ("HTTP " + res.status));
    return data;
  }

  /* 本機伺服器的 POST：一律帶 X-UTM: 1（伺服器用它擋掉其他網頁跨站呼叫） */
  async function postJson(url, body) {
    if (STATIC) return window.UTMOffline.post(url, body);
    const res = await fetch(url, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "X-UTM": "1" }, body: JSON.stringify(body || {}) });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.ok !== true) throw new Error((data && data.error) || ("HTTP " + res.status));
    return data;
  }

  async function optional(url, fallback) {       // 可選的資料：缺了不影響其他分頁
    try { return await getJson(url); } catch (e) { return fallback; }
  }

  async function loadAll() {
    const [meta, docs, cards, plan, glossary, cloze, ai] = await Promise.all([
      getJson("/api/meta"), getJson("/api/docs"), getJson("/api/cards"), getJson("/api/plan"), getJson("/api/glossary"),
      optional("/api/cloze", { cloze: [] }), optional("/api/ai", { ai: { configured: false, reason: "讀不到 /api/ai" } })
    ]);
    state.meta = meta.meta || {};
    state.docs = docs.docs || [];
    state.cards = cards.cards || [];
    state.plan = plan.plan || null;
    state.glossary = glossary.glossary || [];
    state.cloze = cloze.cloze || [];
    state.ai = ai.ai || null;
    state.ready = true;
  }

  const docsReadable = () => state.docs.filter((d) => d.file);
  const readMap = () => LS.get(K.read, {}) || {};
  const cardStates = () => LS.get(K.cardState, {}) || {};
  const planDoneMap = () => LS.get(K.planDone, {}) || {};
  const anchorISO = () => LS.get(K.anchor, null) || (state.plan && state.plan.anchor) || null;

  /* ───── 共用片段 ───── */
  function badgeLevel(level) {
    const cls = { P0: "lv-p0", P1: "lv-p1", P2: "lv-p2", "閉卷": "lv-closed" }[level] || "lv-x";
    return `<span class="badge ${cls}">${esc(level)}</span>`;
  }
  function chip(text, cls) { return `<span class="chip ${cls || ""}">${esc(text)}</span>`; }
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg; el.hidden = false; el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove("show"); el.hidden = true; }, 1500);
  }
  function setTitle(t) { document.title = t ? t + " ／ UTM 備考頻道" : "UTM 備考頻道"; }
  function lawChip(label, active, attrs) {
    return `<button type="button" class="chip-btn ${active ? "is-on" : ""}" ${attrs}>${esc(label)}</button>`;
  }

  /* Markdown → HTML；表格包一層可橫向捲動的容器 */
  function renderMarkdown(md) {
    const tpl = document.createElement("template");
    tpl.innerHTML = marked.parse(md);
    // 圖片用相對路徑：放在 GitHub Pages 的子路徑（https://帳號.github.io/倉庫/）也找得到
    $$("img", tpl.content).forEach((im) => im.setAttribute("src", String(im.getAttribute("src") || "").replace(/^\/static\//, "static/")));
    // 短格子（條號、次數、人數）不換行，讀起來像真正的速查表；過寬時由 .table-wrap 橫向捲動
    $$("td, th", tpl.content).forEach((c) => { if (!c.querySelector("a") && c.textContent.trim().length <= 10) c.classList.add("nw"); });
    $$("table", tpl.content).forEach((t) => {
      const heads = Array.from(t.querySelectorAll("thead th")).map((c) => c.textContent.trim());
      if (heads.includes("條號")) {                                   // 章節地圖：窄螢幕逐列排成卡片，格子前面標出欄位名（見 style.css 的 .tbl-map）
        t.classList.add("tbl-map");
        $$("tbody tr", t).forEach((r) => Array.from(r.cells).forEach((c, i) => { if (heads[i]) c.setAttribute("data-label", heads[i]); }));
      }
      const w = document.createElement("div"); w.className = "table-wrap"; t.parentNode.insertBefore(w, t); w.appendChild(t);
    });
    // 公文骨架和範文（```doc）：靠右、置中的部件按位置排，不靠全形空格示意
    $$("pre > code.language-doc", tpl.content).forEach(layoutDoc);
    return tpl.innerHTML;
  }

  /* ```doc 區塊的每一行是一個排。行首四個以上全形空格＝靠右（前後都有＝置中），行中四個以上＝同一行左右各一件，
     行尾的「　← 說明」是灰字。原文的空格原樣留在 DOM 裡（複製出來跟原檔一樣），只是不參與排版（style.css 的 .doc-*）。 */
  function layoutDoc(code) {
    const LEAD = /^\u3000{4,}/, TRAIL = /\u3000{4,}$/, BOTH = /^(.*?)\u3000{4,}(\S.*)$/;
    const sp = (cls, text) => `<span class="${cls}">${esc(text)}</span>`;
    code.innerHTML = code.textContent.replace(/\n+$/, "").split("\n").map((line) => {
      const note = line.match(/\u3000(←[^←]*)$/);
      const body = note ? line.slice(0, note.index) : line;
      const tail = note ? sp("doc-n", note[0]) : "";
      if (!body) return '<span class="doc-bl"></span>';
      const lead = (body.match(LEAD) || [""])[0].length;
      const rest = body.slice(lead), trail = (rest.match(TRAIL) || [""])[0].length;
      if (lead && trail && rest.length > trail) return `<span class="doc-row doc-c">${sp("doc-sp", body.slice(0, lead))}${sp("doc-ct", rest.slice(0, -trail))}${sp("doc-sp", rest.slice(-trail))}${tail}</span>`;
      if (lead) return `<span class="doc-row doc-r">${sp("doc-sp", body.slice(0, lead))}${sp("doc-rt", rest)}${tail}</span>`;
      const both = body.match(BOTH);
      if (both) return `<span class="doc-row doc-lr">${sp("doc-lt", both[1])}${sp("doc-gap", body.slice(both[1].length, body.length - both[2].length))}${sp("doc-rt", both[2])}${tail}</span>`;
      return note ? `<span class="doc-row doc-l">${sp("doc-lt", body)}${tail}</span>` : `<span class="doc-p">${esc(body)}</span>`;
    }).join("");
  }

  /* ───── 詞庫：浮動解釋 ───── */
  let GL_RE = null, GL_MAP = null;
  function buildGlossaryIndex() {
    if (GL_RE || !state.glossary.length) return;
    GL_MAP = new Map(state.glossary.map((g) => [g.term, g]));
    const terms = state.glossary.map((g) => g.term).sort((a, b) => b.length - a.length);
    GL_RE = new RegExp(terms.map(escapeRe).join("|"), "g");
  }
  const GL_SKIP = new Set(["A", "CODE", "PRE", "SCRIPT", "STYLE", "BUTTON", "TEXTAREA", "INPUT", "SELECT", "H1"]);
  function enrichGlossary(root) {
    buildGlossaryIndex();
    if (!GL_RE) return;
    const perTerm = new Map(); let total = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const p = node.parentElement;
        if (!p || GL_SKIP.has(p.tagName) || p.closest("pre, code, .no-gl")) return NodeFilter.FILTER_REJECT;   // 區塊裡的文字包了 span 之後（layoutDoc），也要跳過
        return node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    const targets = [];
    while (walker.nextNode()) targets.push(walker.currentNode);
    targets.forEach((node) => {
      const text = node.nodeValue;
      GL_RE.lastIndex = 0;
      if (!GL_RE.test(text)) return;
      GL_RE.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0, m, added = 0;
      while ((m = GL_RE.exec(text)) !== null) {
        const term = m[0];
        if ((perTerm.get(term) || 0) >= 2 || total >= 150) continue;   // 每個詞在全文最多標兩次，避免滿屏都是虛線
        perTerm.set(term, (perTerm.get(term) || 0) + 1); total++; added++;
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const span = document.createElement("span");
        span.className = "gl-term"; span.setAttribute("data-term", term); span.setAttribute("tabindex", "0");
        span.textContent = term;
        frag.appendChild(span);
        last = m.index + term.length;
      }
      if (!added) return;
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    });
  }
  function showTip(el) {
    const g = GL_MAP && GL_MAP.get(el.getAttribute("data-term"));
    if (!g) return;
    tip.innerHTML = `<strong>${esc(g.term)}</strong>${g.ref ? `<span class="tip-ref">${esc(g.ref)}</span>` : ""}<div>${esc(g.def)}</div>`;
    tip.hidden = false; tip.style.left = "0px"; tip.style.top = "0px";
    const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    const left = clamp(r.left + r.width / 2 - tw / 2, 8, window.innerWidth - tw - 8);
    let top = r.bottom + 8;
    if (top + th > window.innerHeight - 8) top = r.top - th - 8;
    tip.style.left = left + "px"; tip.style.top = Math.max(8, top) + "px";
  }
  const hideTip = () => { tip.hidden = true; };

  /* ═══════════ 路由 ═══════════ */
  function parseHash() {
    const h = (location.hash || "#home").replace(/^#\/?/, "");
    const qi = h.indexOf("?");                                        // ? 之後是查詢字串（例如 #doc/utm-staff?day=1&r=1-44），不屬於分頁名稱或 id
    const parts = (qi >= 0 ? h.slice(0, qi) : h).split("/");
    return { name: parts[0] || "home", arg: parts[1] ? decodeURIComponent(parts[1]) : null, query: qi >= 0 ? h.slice(qi + 1) : "" };
  }

  async function route() {
    const token = ++routeToken;
    UTM.cleanup.forEach((fn) => fn());            // 離開訓練中的倒數計時等
    const r = parseHash();
    const tab = r.name === "doc" ? "docs" : r.name === "law" ? "laws" : r.name;
    $$("#tabs a").forEach((a) => { a.removeAttribute("aria-current"); if (a.getAttribute("data-tab") === tab) a.setAttribute("aria-current", "page"); });
    hideTip(); window.scrollTo(0, 0);
    setTitle("");
    if (!state.ready) return;
    try {
      if (r.name === "home") viewHome();
      else if (r.name === "docs") viewDocs();
      else if (r.name === "doc") await viewDoc(r.arg, token);
      else if (r.name === "cards") viewCards();
      else if (r.name === "plan") viewPlan();
      else if (r.name === "glossary") viewGlossary();
      else if (UTM.routes[r.name]) await UTM.routes[r.name](r.arg, token);
      else viewHome();
    } catch (err) {
      if (token !== routeToken) return;
      view.innerHTML = `<section class="panel"><h2>出了點問題</h2><p class="error">${esc(err && err.message ? err.message : err)}</p></section>`;
    }
  }

  /* ═══════════ 總覽 ═══════════ */
  function todayPlan() {
    const anchor = anchorISO();
    if (!anchor || !state.plan) return null;
    const d = diffDays(anchor, todayISO()) + 1;
    if (d < 1) return { kind: "before", anchor };
    for (const s of state.plan.stages) {
      const day = s.days.find((x) => x.d === d);
      if (day) return { kind: "day", day, stage: s, d };
    }
    return { kind: "maintain", d };
  }

  function progressRow(label, done, total, href) {
    const pct = total ? Math.round((done / total) * 100) : 0;
    return `<a class="prog" href="${href}"><div class="prog-top"><span>${esc(label)}</span><span class="muted">${done}／${total}</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div></a>`;
  }

  function viewHome() {
    const m = state.meta, ex = m.exam || {};
    const readable = docsReadable();
    const readCount = readable.filter((d) => readMap()[d.id]).length;
    const st = cardStates();
    const okCount = state.cards.filter((c) => st[c.id] === "ok").length;
    const totalDays = state.plan ? state.plan.stages.reduce((n, s) => n + s.days.length, 0) : 0;
    const doneCount = state.plan ? state.plan.stages.reduce((n, s) => n + s.days.filter((x) => planDoneMap()[x.d]).length, 0) : 0;
    const examDate = LS.get(K.examDate, null);
    const w = ex.weights || {};

    const tp = todayPlan();
    let todayHTML = "";
    if (!tp) todayHTML = "";
    else if (tp.kind === "before") todayHTML = `<p class="today-line">D1 在 <strong>${esc(tp.anchor)}</strong>（星期${weekday(tp.anchor)}）。</p>`;
    else if (tp.kind === "day") {
      const iso = addDays(anchorISO(), tp.d - 1);
      const done = !!planDoneMap()[tp.day.d];
      const links = dayLinks(tp.day);
      todayHTML = `<div class="today">
        <label class="today-check"><input type="checkbox" id="today-done" ${done ? "checked" : ""}> <span>完成</span></label>
        <p class="today-kicker">${esc(tp.stage.short)} · D${tp.d} · ${esc(fmtMD(iso))}（星期${weekday(iso)}）</p>
        <p class="today-task">${esc(tp.day.task)}</p>
        <p class="muted">產出：${esc(tp.day.output)}</p>
        <p class="today-links">${links}<a class="chip chip-link" href="#plan">整張路徑表 →</a></p>
      </div>`;
    } else todayHTML = `<div class="today"><p class="today-kicker">維持期 · D${tp.d}</p><p class="today-task">${esc(state.plan.maintain.daily)}</p>
        <ul class="tight">${state.plan.maintain.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;

    let cd = "";
    if (examDate) {
      const n = diffDays(todayISO(), examDate);
      cd = n > 0 ? `距考試還有 <strong>${n}</strong> 日` : n === 0 ? "今天是考試日" : "考試日期已過";
    }
    const countdownChip = $("#countdown");
    if (examDate) { countdownChip.innerHTML = cd.replace(/<[^>]+>/g, ""); countdownChip.hidden = false; } else countdownChip.hidden = true;

    view.innerHTML = `
      <section class="hero">
        <h1>${esc(m.site_title)}</h1>
        <p class="muted">${esc(m.subtitle)}</p>
        <p class="hero-meta">${chip("開考 " + (ex.open_no || ""))}${chip(ex.post || "")}${ex.note ? chip(ex.note) : ""}</p>
      </section>

      <section class="grid-2">
        <div class="panel">
          <h2>考試日期</h2>
          <div class="row">
            <label for="exam-date">筆試日期</label>
            <input type="date" id="exam-date" value="${esc(examDate || "")}">
            <span id="exam-cd">${cd}</span>
          </div>
          <p class="muted small">${esc(m.exam_date_estimate)}</p>
        </div>
        <div class="panel">
          <h2>今天的任務</h2>
          ${todayHTML || `<p class="muted">尚未排定。</p>`}
        </div>
      </section>

      <section class="tiles">
        <div class="tile"><strong>${esc(ex.vacancies)}</strong><span>個職缺</span></div>
        <div class="tile"><strong>2</strong><span>小時筆試</span></div>
        <div class="tile"><strong>${esc(w.written)}:${esc(w.interview)}</strong><span>知識考試：甄選面試</span></div>
        <div class="tile"><strong>50</strong><span>分及格</span></div>
        <div class="tile"><strong>100</strong><span>名進入面試</span></div>
        <div class="tile"><strong>${esc(ex.pay_point)}</strong><span>薪酬點起薪</span></div>
      </section>

      <section class="panel">
        <h2>進度</h2>
        <div class="grid-3">
          ${progressRow("已讀速查地圖", readCount, readable.length, "#docs")}
          ${progressRow("已掌握數字卡", okCount, state.cards.length, "#cards")}
          ${progressRow("路徑表完成", doneCount, totalDays, "#plan")}
        </div>
      </section>

      <section class="grid-2">
        <div class="panel">
          <h2>開卷規則</h2>
          <ol class="tight">${(m.open_book || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
        </div>
        <div class="panel">
          <h2>考試結構</h2>
          <table class="kv"><tbody>
            <tr><th>第一項</th><td>${esc(ex.written || "")}</td></tr>
            <tr><th>第二項</th><td>${esc(ex.interview || "")}</td></tr>
            <tr><th>評分</th><td>${esc(ex.scoring || "")}</td></tr>
            <tr><th>進入面試</th><td>${esc(ex.shortlist || "")}</td></tr>
            <tr><th>同分</th><td>${esc(ex.tie_break || "")}</td></tr>
            <tr><th>語言</th><td>${esc(ex.language || "")}</td></tr>
          </tbody></table>
          <p><a class="btn" href="#doc/exam-card">看完整的考試身份卡 →</a></p>
        </div>
      </section>

      <section class="panel">
        <h2>考試範圍（17 項）</h2>
        <table class="tbl"><thead><tr><th>編號</th><th>法規／內容</th><th>級別</th><th>速查地圖</th></tr></thead><tbody>
          ${(m.scope || []).map((s) => {
            const d = s.doc ? state.docs.find((x) => x.id === s.doc) : null;
            return `<tr><td>${esc(s.no)}</td><td>${esc(s.title)}</td><td>${badgeLevel(s.level)}</td>
              <td>${d && d.file ? `<a href="#doc/${esc(d.id)}">${esc(d.title)} →</a>` : `<span class="muted">尚未整理</span>`}</td></tr>`;
          }).join("")}
        </tbody></table>
        <p class="muted small">${esc(m.level_note)}</p>
      </section>

      <section class="panel">
        <h2>資料來源</h2>
        <ul class="tight">${(m.sources || []).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a></li>`).join("")}</ul>
      </section>`;

    const input = $("#exam-date");
    input.addEventListener("change", () => {
      LS.set(K.examDate, input.value || null);
      viewHome();
    });
    const td = $("#today-done");
    if (td) td.addEventListener("change", () => {
      const map = planDoneMap();
      if (td.checked) map[tp.day.d] = 1; else delete map[tp.day.d];
      LS.set(K.planDone, map);
      toast(td.checked ? "已記錄：今天的任務完成" : "已取消完成");
      viewHome();
    });
  }

  /* ═══════════ 課程 ═══════════ */
  function viewDocs() {
    const groups = [];
    state.docs.forEach((d) => { if (!groups.includes(d.group)) groups.push(d.group); });
    const read = readMap(), notes = LS.get(K.notes, {}) || {};
    view.innerHTML = `
      <section class="hero"><h1>課程</h1><p class="muted">速查地圖只用來在考前建立目錄記憶，不能帶入考場。把滑鼠移到<span class="gl-demo">虛線底線</span>的詞上可看白話解釋。</p></section>
      ${groups.map((g) => `<h2 class="group-title">${esc(g)}</h2><div class="doc-grid">
        ${state.docs.filter((d) => d.group === g).sort((a, b) => a.order - b.order).map((d) => {
          const inner = `
            <div class="doc-card-top">${badgeLevel(d.level)}${d.scope ? chip(d.scope) : ""}${read[d.id] ? `<span class="read-mark" title="已讀">✓ 已讀</span>` : ""}</div>
            <h3>${esc(d.title)}</h3>
            ${d.law ? `<p class="doc-law">${esc(d.law)}</p>` : ""}
            <p class="doc-sum">${esc(d.summary)}</p>
            ${notes[d.id] ? `<p class="doc-note-flag">✎ 有筆記</p>` : ""}`;
          return d.file
            ? `<a class="doc-card" href="#doc/${esc(d.id)}">${inner}</a>`
            : `<div class="doc-card is-pending">${inner}<p class="muted small">尚未整理</p></div>`;
        }).join("")}</div>`).join("")}`;
  }

  /* ═══════════ 單篇 ═══════════ */
  async function viewDoc(id, token) {
    const item = state.docs.find((d) => d.id === id);
    if (!item) { view.innerHTML = `<section class="panel"><h2>找不到這一篇</h2><p><a href="#docs">返回課程</a></p></section>`; return; }
    if (!item.file) {
      view.innerHTML = `<section class="panel"><p class="crumb"><a href="#docs">課程</a> ›</p><h1>${esc(item.title)}</h1>
        <p>${badgeLevel(item.level)}${item.scope ? chip(item.scope) : ""}</p><p class="muted">${esc(item.summary)}</p>
        <p><a class="btn" href="#docs">返回課程</a></p></section>`;
      setTitle(item.title);
      return;
    }
    view.innerHTML = `<p class="loading">載入中…</p>`;
    let data;
    try { data = await getJson("/api/doc?id=" + encodeURIComponent(id)); }
    catch (err) { if (token === routeToken) view.innerHTML = `<section class="panel"><h2>載入失敗</h2><p class="error">${esc(err.message)}</p></section>`; return; }
    if (token !== routeToken) return;

    const sorted = docsReadable().slice().sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((d) => d.id === id);
    const prev = idx > 0 ? sorted[idx - 1] : null;
    const next = idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null;
    const read = !!readMap()[id];
    const notes = LS.get(K.notes, {}) || {};
    setTitle(item.title);

    view.innerHTML = `
      <article class="doc">
        <p class="crumb"><a href="#docs">課程</a> › <span>${esc(item.group)}</span></p>
        <header class="doc-head">
          <h1>${esc(item.title)}</h1>
          <p class="doc-meta">${badgeLevel(item.level)}${item.scope ? chip(item.scope) : ""}${item.law ? chip(item.law) : ""}</p>
          <button class="btn ${read ? "is-on" : ""}" id="read-btn" type="button" aria-pressed="${read}">${read ? "✓ 已讀（點此取消）" : "標記為已讀"}</button>
        </header>
        <div class="markdown" id="doc-body"></div>
        <section class="notes">
          <label for="note-box"><strong>我的筆記</strong> <span class="muted">（只存在此瀏覽器）</span> <span id="note-status" class="muted"></span></label>
          <textarea id="note-box" rows="5" placeholder="例如：這篇裡我常翻錯的條號…">${esc(notes[id] || "")}</textarea>
        </section>
        <nav class="pager">
          ${prev ? `<a class="pager-link prev" href="#doc/${esc(prev.id)}"><span>← 上一篇</span><strong>${esc(prev.title)}</strong></a>` : "<span></span>"}
          ${next ? `<a class="pager-link next" href="#doc/${esc(next.id)}"><span>下一篇 →</span><strong>${esc(next.title)}</strong></a>` : `<a class="pager-link next" href="#cards"><span>接著</span><strong>去刷數字卡</strong></a>`}
        </nav>
      </article>`;

    const body = $("#doc-body");
    body.innerHTML = renderMarkdown(data.markdown);
    applyDocFocus(id, body, view.querySelector(".doc"));       // 帶著路徑表的 ?day=…&r=… 進來：高亮當日範圍、顯示提示條
    enrichGlossary(body);

    $("#read-btn").addEventListener("click", (e) => {
      const map = readMap();
      if (map[id]) delete map[id]; else map[id] = Date.now();
      LS.set(K.read, map);
      e.currentTarget.classList.toggle("is-on", !!map[id]);
      e.currentTarget.setAttribute("aria-pressed", String(!!map[id]));
      e.currentTarget.textContent = map[id] ? "✓ 已讀（點此取消）" : "標記為已讀";
      toast(map[id] ? "已標記為已讀" : "已取消已讀");
    });

    const box = $("#note-box"), status = $("#note-status");
    let timer = null;
    box.addEventListener("input", () => {
      status.textContent = "輸入中…";
      clearTimeout(timer);
      timer = setTimeout(() => {
        const all = LS.get(K.notes, {}) || {};
        if (box.value.trim()) all[id] = box.value; else delete all[id];
        LS.set(K.notes, all);
        const n = new Date();
        status.textContent = "已儲存 " + String(n.getHours()).padStart(2, "0") + ":" + String(n.getMinutes()).padStart(2, "0");
      }, 400);
    });
  }

  /* ───── 路徑表 → 速查地圖：當日要讀的條號範圍 ───── */
  /* plan.json 每天可帶 focus：{"<doc id>": {"ranges": [[起條, 止條], …], "chapters": [章號, …], "sec": "小節標題"}}。
     路徑表的標籤把這些放進網址（#doc/<id>?day=3&r=72-98），單篇渲染之後在章節地圖裡高亮。 */
  function planDay(n) {
    if (!n || !state.plan) return null;
    for (const s of state.plan.stages) { const day = s.days.find((x) => x.d === n); if (day) return day; }
    return null;
  }
  const lawOfDoc = (docId) => SCOPE14.find((k) => LAW[k] && LAW[k].doc === docId) || null;   // 速查地圖對應哪一部法例的原文
  function focusQS(f, day) {                                          // 當日範圍 → 網址的查詢字串（速查地圖和法例閱讀頁共用）
    const p = [];
    if (day) p.push("day=" + day.d);
    if (f && f.ranges && f.ranges.length) p.push("r=" + f.ranges.map((x) => x[0] + "-" + x[1]).join(","));
    if (f && f.chapters && f.chapters.length) p.push("c=" + f.chapters.join(","));
    if (f && f.sec) p.push("sec=" + encodeURIComponent(f.sec));
    return p.join("&");
  }
  function planDocHref(day, id) {
    const qs = focusQS(day.focus && day.focus[id], day);
    return "#doc/" + id + (qs ? "?" + qs : "");
  }
  /* 路徑表某一天下面、某篇課程的標籤：實線的是速查地圖；虛線的「原文」直接到法例閱讀頁（只有對應到法例的課程才有） */
  function docLinks(day, id) {
    const doc = state.docs.find((x) => x.id === id);
    if (!doc || !doc.file) return "";
    const f = day.focus && day.focus[id];
    const law = lawRangeHref(id, day, f);
    return `<a class="chip chip-link" href="${esc(planDocHref(day, id))}" title="${esc(f ? "速查地圖：帶著這一天的條號範圍進去" : "速查地圖：進去後可一鍵返回這一天")}">${esc(doc.title)}</a>` +
      (law ? `<a class="chip chip-link chip-text" href="${esc(law)}" title="法例原文：捲到這一天範圍的第一條，正文裡標出起訖">原文 ↗</a>` : "");
  }
  /* 這一天有沒有法例條號可以練定位（範圍的算法在 static/drill.js 的 dayScope）：有 focus、有 laws、練整個考試範圍，或 docs 裡有法例的速查地圖 */
  const dayHasLaw = (day) => !!(day.scope === "all" || (day.focus && Object.keys(day.focus).length) || (day.laws || []).length || (day.docs || []).some((id) => lawOfDoc(id)));
  /* 路徑表某一天下面的全部標籤。laws＝沒有速查地圖的法規（plan.json 的 laws 欄），只有「原文」標籤；有法例範圍的再加一個「定位練習」 */
  function dayLinks(day) {
    return (day.docs || []).map((id) => docLinks(day, id)).join("") +
      (day.laws || []).filter((id) => LAW[id]).map((id) => `<a class="chip chip-link chip-text" href="#law/${esc(id)}?day=${day.d}" title="法例原文：這一部沒有速查地圖">${esc(LAW[id].title)} 原文 ↗</a>`).join("") +
      (dayHasLaw(day) ? `<a class="chip chip-link chip-text" href="#drill?days=${day.d}" title="定位訓練：只抽這一天條號範圍裡的題；進去之後還可以再多選幾天">定位練習 ↗</a>` : "");
  }
  function lawRangeHref(docId, day, f, extra) {                       // 速查地圖 → 法例原文：帶著同一天的條號範圍過去
    const lawId = lawOfDoc(docId);
    if (!lawId) return "";
    const qs = [focusQS({ ranges: f && f.ranges, chapters: f && f.chapters }, day), extra].filter(Boolean).join("&");
    return "#law/" + lawId + (qs ? "?" + qs : "");
  }
  const NUM_END = /(\d+)(?:\s*[–—－~至]\s*(\d+))?\s*條?\s*$/;        // 一段文字結尾的條號：「二 行政人員開考 18–44」「四 培訓導師 57」
  function spanOf(text) {
    const m = String(text).replace(/[。）)\s]+$/, "").match(NUM_END);
    return m ? [+m[1], +(m[2] || m[1])] : null;
  }
  function parseRanges(s) {                                           // "45-60,183-192" → [[45, 60], [183, 192]]
    const out = [];
    String(s || "").split(",").forEach((x) => { const m = x.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (m) out.push([+m[1], +(m[2] || m[1])]); });
    return out.filter((x) => x[0] >= 1 && x[1] >= x[0]).sort((a, b) => a[0] - b[0]);
  }
  const fmtSpan = (x) => x[0] === x[1] ? String(x[0]) : x[0] + "–" + x[1];
  const fmtRanges = (rs) => "第 " + rs.map(fmtSpan).join("、") + " 條";
  /* 把「一 招聘及甄選 7–17；二 行政人員開考 18–44；…」逐項包成 span；decide([起, 止]) 回 "in"、"out" 或 null（不標）。
     lead＝true 時，第一個「：」之前的前綴（「第 4 章第七節…再分五個分節：」）不標 */
  function markItems(node, decide, lead) {
    const text = node.nodeValue, cut = lead ? text.indexOf("：") + 1 : 0;
    const frag = document.createDocumentFragment();
    let n = 0;
    if (cut) frag.appendChild(document.createTextNode(text.slice(0, cut)));
    text.slice(cut).split(/(；)/).forEach((part, i) => {
      const span = i % 2 ? null : spanOf(part);                      // 偶數位置是項目，奇數是分隔符「；」
      const v = span ? decide(span) : null;
      if (!v) { if (part) frag.appendChild(document.createTextNode(part)); return; }
      const el = document.createElement("span");
      el.className = "hl-sub is-" + v; el.textContent = part;
      frag.appendChild(el); n++;
    });
    if (n) node.parentNode.replaceChild(frag, node);
    return n;
  }
  function applyDocFocus(id, body, article) {
    const q = new URLSearchParams(parseHash().query);
    const day = planDay(Number(q.get("day")));
    const ranges = parseRanges(q.get("r"));
    if (!ranges.length && /^\d+$/.test(q.get("start") || "")) {     // 也接受 start=72&end=98 的寫法
      ranges.push([+q.get("start"), /^\d+$/.test(q.get("end") || "") ? +q.get("end") : +q.get("start")]);
    }
    const chapters = String(q.get("c") || "").split(",").map(Number).filter((x) => x >= 1);
    const sec = (q.get("sec") || "").trim();
    if (!day && !ranges.length && !chapters.length && !sec) return;  // 不是帶著當日範圍進來的
    const hit = (span) => ranges.find((r) => span[0] <= r[1] && span[1] >= r[0]) || null;
    const byRange = (span) => (hit(span) ? "in" : "out");
    const lawId = lawOfDoc(id);                                       // 有法例原文的速查地圖：每一個高亮的列都可以連到正文
    const focus = { ranges, chapters };
    const firsts = [];                                               // 依序第一個要捲到的元素
    let nRows = 0, nSubs = 0;
    $$("table", body).forEach((table) => {
      const head = table.tHead && table.tHead.rows[0] ? Array.from(table.tHead.rows[0].cells) : [];
      const col = (name) => head.findIndex((c) => c.textContent.trim() === name);
      const ci = col("條號"), chi = col("章"), si = col("節"), ti = col("主題") >= 0 ? col("主題") : 1;
      if (ci < 0) return;                                            // 不是章節地圖
      const byChapter = chapters.length > 0 && chi >= 0;
      if (!ranges.length && !byChapter) return;                      // 只指定了小節（sec）：章節地圖不標
      let first = null;
      $$("tbody tr", table).forEach((row) => {
        const cells = row.cells;
        const span = cells[ci] ? spanOf(cells[ci].textContent) : null;
        const on = byChapter ? chapters.includes(parseInt(cells[chi] ? cells[chi].textContent : "", 10)) : !!(span && hit(span));
        if (!on) { if (span && ranges.length) row.classList.add("hl-dim"); return; }
        row.classList.add("hl-row"); nRows++;
        if (!first) first = row;
        const parts = span ? ranges.filter((r) => span[0] <= r[1] && span[1] >= r[0]).map((r) => [Math.max(r[0], span[0]), Math.min(r[1], span[1])]) : [];
        if (parts.length && parts.some((p) => p[0] !== span[0] || p[1] !== span[1])) {   // 這一章只有一部分在範圍內：在條號欄補上今天實際要讀的條號
          const tag = document.createElement("span");
          tag.className = "hl-part"; tag.textContent = "今日 " + parts.map(fmtSpan).join("、");
          cells[ci].appendChild(tag);
        }
        if (lawId && span && cells[ti]) {                            // 「原文 ↗」：到法例閱讀頁這一章的第一條（只讀一部分的，到範圍的起點）
          const a = document.createElement("a");
          a.className = "hl-link"; a.textContent = "原文 ↗";
          a.href = lawRangeHref(id, day, focus, "a=" + (parts.length ? parts[0][0] : span[0]));
          a.title = "到法例原文看這一章";
          cells[ti].appendChild(a);
        }
        const sub = si >= 0 ? cells[si] : null;
        if (sub && sub.childNodes.length === 1 && sub.firstChild.nodeType === 3) nSubs += ranges.length ? markItems(sub.firstChild, byRange) : 0;
      });
      const para = table.parentElement.nextElementSibling;          // 表格後面緊接的分節說明（「第 4 章第七節…再分五個分節：…」）
      if (para && para.tagName === "P" && para.childNodes.length === 1 && para.firstChild.nodeType === 3 && /^第\s*\d+\s*章.*分節/.test(para.textContent)) {
        const no = Number((para.textContent.match(/^第\s*(\d+)\s*章/) || [])[1]);
        const n = byChapter && !chapters.includes(no) ? 0 : ranges.length ? markItems(para.firstChild, byRange, true) : 1;   // 只按章標時整段標亮
        if (n) { para.classList.add("hl-para"); if (!first) first = para; }
      }
      if (first) firsts.push(first);
    });
    let secEl = null;                                                // sec＝速查地圖裡某一節的標題（例如「期間總表」）：整節標亮
    if (sec) {
      secEl = $$("h2, h3", body).find((h) => h.textContent.includes(sec)) || null;
      if (secEl) {
        const lv = Number(secEl.tagName[1]);
        secEl.classList.add("hl-sec");
        for (let el = secEl.nextElementSibling; el && !(/^H[1-6]$/.test(el.tagName) && Number(el.tagName[1]) <= lv); el = el.nextElementSibling) el.classList.add("hl-sec");
        firsts.push(secEl);
      }
    }
    const aimed = ranges.length > 0 || chapters.length > 0 || !!sec;
    const who = day ? "D" + day.d : "";
    const what = ranges.length ? "範圍：" + fmtRanges(ranges)
      : chapters.length ? "重點：第 " + chapters.join("、") + " 章"
      : sec ? "重點：" + (secEl ? secEl.textContent.trim() : "「" + sec + "」")
      : "";
    const title = aimed ? (who ? "目前顯示 " + who + " " : "目前顯示") + what : who + "：這一天讀全篇，沒有指定條號範圍";
    const hasHL = nRows > 0 || nSubs > 0 || !!secEl;
    const bar = document.createElement("aside");
    bar.className = "range-bar";
    bar.innerHTML = `
      <div class="range-text">
        <strong>${esc(title)}</strong>
        ${day ? `<span class="range-task">${esc(day.task)}</span>` : ""}
        ${aimed && !hasHL ? `<span class="range-task">這一篇的章節地圖裡找不到這個範圍，只顯示提示。</span>` : ""}
      </div>
      <div class="range-acts">
        ${lawId ? `<a class="btn" href="${esc(lawRangeHref(id, day, focus))}" title="到法例閱讀頁：捲到這個範圍的第一條，並在正文裡標出起訖">看正文 ↗</a>` : ""}
        ${day ? `<a class="btn amber" href="#plan?d=${day.d}">↩ 返回路徑表勾 ${who}</a>` : ""}
        ${hasHL ? `<button type="button" class="btn" id="range-clear">清除高亮／顯示全部</button>` : ""}
      </div>`;
    article.insertBefore(bar, body);
    const topbar = $(".topbar");
    if (topbar) bar.style.top = topbar.offsetHeight + "px";          // 提示條吸在頂欄下面（窄螢幕由 CSS 改回一般排列）
    const target = firsts[0];
    if (target) {                                                    // 平滑捲到第一個高亮的列；scroll-margin-top 讓它停在頂欄和提示條下面
      const sticky = getComputedStyle(bar).position === "sticky";
      body.style.setProperty("--hl-top", ((topbar ? topbar.offsetHeight : 0) + (sticky ? bar.offsetHeight + 16 : 8)) + "px");
      target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
    const clear = bar.querySelector("#range-clear");
    if (clear) clear.addEventListener("click", () => {
      const ref = body.firstElementChild, was = ref ? ref.getBoundingClientRect().top : 0;   // 記住正文在畫面上的位置
      $$(".hl-row, .hl-dim, .hl-para, .hl-sec", body).forEach((el) => el.classList.remove("hl-row", "hl-dim", "hl-para", "hl-sec"));
      $$(".hl-part, .hl-link", body).forEach((el) => el.remove());
      $$(".hl-sub", body).forEach((el) => { const p = el.parentNode; while (el.firstChild) p.insertBefore(el.firstChild, el); el.remove(); });   // 只拆外殼，保留裡面的詞庫標記
      bar.remove();
      if (ref) window.scrollBy(0, ref.getBoundingClientRect().top - was);   // 提示條佔的高度還回去，畫面不會跳（有捲動錨定的瀏覽器已自動補回，差值是 0）
      history.replaceState(null, "", "#doc/" + id);                  // 網址上的參數一併清掉；不重新載入這一篇
      toast("已顯示全部");
    });
  }

  /* ═══════════ 數字卡 ═══════════ */
  const cardsUi = Object.assign({ law: "all", st: "all", q: "", shuffle: false }, LS.get(K.cardsUi, {}) || {});
  const STATES = [["all", "全部"], ["todo", "未掌握"], ["ok", "已掌握"], ["again", "再看看"]];

  function matchesState(s) {
    if (cardsUi.st === "todo") return s !== "ok";
    if (cardsUi.st === "ok") return s === "ok";
    if (cardsUi.st === "again") return s === "again";
    return true;
  }
  function matchesQuery(c) {
    const q = cardsUi.q.trim().toLowerCase();
    return !q || (c.q + " " + c.a + " " + c.ref + " " + c.cat).toLowerCase().includes(q);
  }
  function visibleCards() {
    const st = cardStates();
    let list = state.cards.filter((c) => (cardsUi.law === "all" || c.law === cardsUi.law) && matchesState(st[c.id]) && matchesQuery(c));
    if (cardsUi.shuffle) list = shuffle(list.slice());
    return list;
  }
  function cardListHTML() {
    const st = cardStates();
    const list = visibleCards();
    if (!list.length) return `<p class="empty">沒有符合條件的數字卡。</p>`;
    return list.map((c) => `<article class="card ${st[c.id] === "ok" ? "is-ok" : ""} ${st[c.id] === "again" ? "is-again" : ""}" data-id="${esc(c.id)}">
      <div class="card-top">${chip(LAW[c.law] ? LAW[c.law].title : c.law, "chip-law")}${chip(c.cat)}</div>
      <button class="card-q" type="button" aria-label="顯示答案">${esc(c.q)}</button>
      <div class="card-a" hidden><p>${esc(c.a)}</p><p class="ref">${esc(c.ref)}</p>${c.quote ? `<p class="quote">“${esc(c.quote)}”</p>` : ""}<a href="${esc(cardLawHref(c))}">${LAW[c.law] && LAW[c.law].doc ? "看速查地圖 →" : "看這一條的原文 →"}</a></div>
      <div class="card-acts"><button type="button" data-act="ok">已掌握</button><button type="button" data-act="again">再看看</button></div>
    </article>`).join("");
  }
  function cardsChrome() {
    const st = cardStates();
    const count = (law, s) => state.cards.filter((c) => (law === "all" || c.law === law) && (s === "todo" ? st[c.id] !== "ok" : s === "ok" ? st[c.id] === "ok" : s === "again" ? st[c.id] === "again" : true)).length;
    const okAll = count("all", "ok");
    return `
      <div class="toolbar">
        <div class="chips" id="law-chips">${lawChip("全部", cardsUi.law === "all", `data-law="all"`)}
          ${LAW_ORDER.map((l) => lawChip(LAW[l].title + " " + count(l, cardsUi.st), cardsUi.law === l, `data-law="${l}"`)).join("")}</div>
        <div class="chips" id="state-chips">${STATES.map(([k, label]) => lawChip(label + " " + count(cardsUi.law, k), cardsUi.st === k, `data-st="${k}"`)).join("")}</div>
        <div class="row">
          <input type="search" id="card-q" placeholder="搜尋題目、答案或條號，例如：450" value="${esc(cardsUi.q)}" aria-label="搜尋數字卡">
          <button type="button" class="chip-btn ${cardsUi.shuffle ? "is-on" : ""}" id="shuffle-btn" aria-pressed="${cardsUi.shuffle}">隨機次序</button>
        </div>
      </div>
      <div class="bar big"><i id="cards-bar" style="width:${state.cards.length ? Math.round((okAll / state.cards.length) * 100) : 0}%"></i></div>
      <p class="muted small">已掌握 ${okAll}／${state.cards.length} 張。點題目翻開答案；進度只存在此瀏覽器。</p>`;
  }
  function viewCards() {
    view.innerHTML = `<section class="hero"><h1>數字卡</h1><p class="muted">把速查地圖裡的每一個數字拆成一張卡。先自己回答，再翻開對答案。</p></section>
      ${cardsChrome()}<div class="card-grid" id="card-list">${cardListHTML()}</div>`;
    bindCards();
  }
  function refreshCards() {
    const list = $("#card-list");
    if (!list) return;
    const holder = document.createElement("div");
    holder.innerHTML = cardsChrome() + `<div class="card-grid" id="card-list">${cardListHTML()}</div>`;
    const newChrome = holder.querySelector(".toolbar");
    const newBar = holder.querySelector(".bar.big");
    const newNote = holder.querySelector("p.muted.small");
    view.querySelector(".toolbar").replaceWith(newChrome);
    view.querySelector(".bar.big").replaceWith(newBar);
    view.querySelector("p.muted.small").replaceWith(newNote);
    list.replaceWith(holder.querySelector("#card-list"));
    bindCards();
  }
  function bindCards() {
    $("#law-chips").addEventListener("click", (e) => { const b = e.target.closest("[data-law]"); if (!b) return; cardsUi.law = b.getAttribute("data-law"); saveUi(); refreshCards(); });
    $("#state-chips").addEventListener("click", (e) => { const b = e.target.closest("[data-st]"); if (!b) return; cardsUi.st = b.getAttribute("data-st"); saveUi(); refreshCards(); });
    $("#shuffle-btn").addEventListener("click", (e) => { cardsUi.shuffle = !cardsUi.shuffle; saveUi(); refreshCards(); });
    let qTimer = null;
    $("#card-q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { cardsUi.q = e.target.value; saveUi(); refreshCards(); $("#card-q").focus(); const v = $("#card-q"); v.setSelectionRange(v.value.length, v.value.length); }, 250); });
    $("#card-list").addEventListener("click", (e) => {
      const q = e.target.closest(".card-q");
      if (q) { const a = q.parentElement.querySelector(".card-a"); a.hidden = !a.hidden; q.parentElement.classList.toggle("is-open", !a.hidden); return; }
      const act = e.target.closest("[data-act]");
      if (act) {
        const card = act.closest(".card");
        const val = act.getAttribute("data-act") === "ok" ? "ok" : "again";
        const st = cardStates();
        st[card.getAttribute("data-id")] = val;
        LS.set(K.cardState, st);
        if (matchesState(val)) {   // 仍符合目前篩選：留在原位，只更新外觀和計數
          card.classList.toggle("is-ok", val === "ok");
          card.classList.toggle("is-again", val !== "ok");
          refreshCountsOnly();
        } else {                   // 不再符合：淡出後重排
          card.classList.add("is-leaving");
          setTimeout(refreshCards, 180);
        }
      }
    });
  }
  function saveUi() { LS.set(K.cardsUi, cardsUi); }
  function refreshCountsOnly() {
    const holder = document.createElement("div");
    holder.innerHTML = cardsChrome();
    view.querySelector(".toolbar").replaceWith(holder.querySelector(".toolbar"));
    view.querySelector(".bar.big").replaceWith(holder.querySelector(".bar.big"));
    view.querySelector("p.muted.small").replaceWith(holder.querySelector("p.muted.small"));
    bindToolbarOnly();
  }
  function bindToolbarOnly() {
    $("#law-chips").addEventListener("click", (e) => { const b = e.target.closest("[data-law]"); if (!b) return; cardsUi.law = b.getAttribute("data-law"); saveUi(); refreshCards(); });
    $("#state-chips").addEventListener("click", (e) => { const b = e.target.closest("[data-st]"); if (!b) return; cardsUi.st = b.getAttribute("data-st"); saveUi(); refreshCards(); });
    $("#shuffle-btn").addEventListener("click", () => { cardsUi.shuffle = !cardsUi.shuffle; saveUi(); refreshCards(); });
    $("#card-q").addEventListener("input", (e) => { cardsUi.q = e.target.value; saveUi(); });
  }

  /* ═══════════ 路徑表 ═══════════ */
  function viewPlan() {
    const p = state.plan;
    if (!p) { view.innerHTML = `<section class="panel"><p class="muted">找不到路徑表（plan.json）。</p></section>`; return; }
    const anchor = anchorISO();
    const done = planDoneMap();
    setTitle("路徑表");
    const tpl = (s) => s.template.map((x) => `<li>${esc(x.replace(/^[^　]+　/, ""))} <span class="muted small">（${esc(x.split("　")[0])}）</span></li>`).join("");
    view.innerHTML = `
      <section class="hero"><h1>路徑表</h1><p class="muted">${esc(p.time.weekday)}；${esc(p.time.weekend)}。${esc(p.time.minimal)}。打勾的進度只存在此瀏覽器。</p></section>
      <section class="panel">
        <div class="row no-print">
          <label for="anchor">D1 的日期</label>
          <input type="date" id="anchor" value="${esc(anchor || "")}">
          <button type="button" class="btn" id="anchor-reset">還原預設</button>
        </div>
        <p class="muted small">${esc(p.anchor_note)}</p>
        <ul class="tight">${p.rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
      </section>
      ${p.stages.map((s) => {
        const total = s.days.length, n = s.days.filter((d) => done[d.d]).length;
        return `<section class="panel stage" id="stage-${esc(s.id)}">
          <header class="stage-head"><h2>${esc(s.title)}</h2><span class="muted">D${s.days[0].d}–D${s.days[total - 1].d} · ${n}／${total}</span></header>
          <p class="muted">${esc(s.goal)}</p>
          <details class="tpl no-print"><summary>每日時間模板</summary><ol>${tpl(s)}</ol></details>
          <div class="print-only tpl"><p class="small"><strong>每日時間模板</strong></p><ol>${tpl(s)}</ol></div>
          <div class="bar"><i style="width:${Math.round((n / total) * 100)}%"></i></div>
          <div class="days">
            ${s.days.map((d) => {
              const iso = anchor ? addDays(anchor, d.d - 1) : "";
              const links = dayLinks(d);
              return `<div class="day ${done[d.d] ? "is-done" : ""} ${iso && isWeekend(iso) ? "is-we" : ""}" data-d="${d.d}">
                <label class="day-check"><input type="checkbox" ${done[d.d] ? "checked" : ""} aria-label="D${d.d} 完成"></label>
                <div class="day-body">
                  <p class="day-line"><span class="day-no">D${d.d}</span>${iso ? `<span class="day-date">${esc(fmtMD(iso))}（星期${weekday(iso)}）</span>` : ""}</p>
                  <p class="day-task">${esc(d.task)}</p>
                  <p class="day-out"><span class="muted">產出：</span>${esc(d.output)}</p>
                  ${links ? `<p class="day-links">${links}</p>` : ""}
                </div>
              </div>`;
            }).join("")}
          </div>
        </section>`;
      }).join("")}
      <section class="panel">
        <h2>${esc(p.maintain.title)}</h2><p class="muted">${esc(p.maintain.daily)}</p>
        <ul class="tight">${p.maintain.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      </section>`;
    $("#anchor").addEventListener("change", (e) => { LS.set(K.anchor, e.target.value || null); viewPlan(); toast("已重錨：D1＝" + e.target.value); });
    $("#anchor-reset").addEventListener("click", () => { LS.set(K.anchor, null); viewPlan(); toast("已還原為 " + p.anchor); });
    const row = view.querySelector('.day[data-d="' + Number(new URLSearchParams(parseHash().query).get("d")) + '"]');
    if (row) {                                      // 從速查地圖的「返回路徑表」帶 ?d= 進來：捲到那一天、閃一下，游標停在核取方塊
      history.replaceState(null, "", "#plan");
      row.classList.add("is-target");
      row.scrollIntoView({ block: "center" });
      const box = row.querySelector("input");
      if (box) box.focus({ preventScroll: true });
      setTimeout(() => { if (row.isConnected) row.classList.remove("is-target"); }, 2600);
    }
  }

  function onPlanToggle(e) {
    const box = e.target.closest(".day-check input");
    if (!box) return;
    const map = planDoneMap();
    const d = Number(box.closest(".day").getAttribute("data-d"));
    if (box.checked) map[d] = 1; else delete map[d];
    LS.set(K.planDone, map);
    viewPlan();
  }

  /* ═══════════ 詞庫 ═══════════ */
  let glQ = "";
  function viewGlossary() {
    setTitle("詞庫");
    const q = glQ.trim().toLowerCase();
    const list = state.glossary.filter((g) => !q || (g.term + " " + g.def + " " + g.ref).toLowerCase().includes(q));
    view.innerHTML = `<div id="writing-mount"></div>
      <section class="hero" id="glossary-top"><h1>詞庫</h1><p class="muted">${state.glossary.length} 個詞的白話解釋。解釋是備考用的整理，不是條文原文；旁邊的條號才是依據。</p></section>
      <div class="toolbar"><input type="search" id="gl-q" placeholder="搜尋詞語，例如：訴願" value="${esc(glQ)}" aria-label="搜尋詞庫"></div>
      <p class="muted small">符合 ${list.length} 個</p>
      <dl class="glossary" id="gl-list">
        ${list.map((g) => `<div class="gl-item" id="gl-${encodeURIComponent(g.term)}"><dt>${esc(g.term)}${g.ref ? `<span class="ref">${esc(g.ref)}</span>` : ""}${g.doc ? `<a class="chip chip-link" href="#doc/${esc(g.doc)}">速查地圖 →</a>` : ""}</dt><dd>${esc(g.def)}</dd></div>`).join("")}
      </dl>`;
    let t = null;
    $("#gl-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { glQ = e.target.value; viewGlossary(); const el = $("#gl-q"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 200); });
    UTM.hooks.glossary.forEach((fn) => fn($("#writing-mount")));     // 公文格式挖空、練習作文
  }

  /* ───── 佈景主題、浮動解釋、頁腳 ───── */
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    const b = $("#theme-btn");
    if (b) { b.textContent = t === "dark" ? "淺色" : "深色"; b.setAttribute("aria-pressed", String(t === "dark")); }
  }
  function renderFoot() {
    const f = $("#foot");
    if (!state.ready) return;
    f.innerHTML = `<span>條號核實日 ${esc(state.meta.verified_on || "")}</span><span>內容是備考用的整理，不是法律意見；有疑問以公報原文為準。</span><span>個人進度只存在此瀏覽器</span>${STATIC ? "<span>網站版（GitHub Pages）：沒有產生列印版和 AI 批改</span>" : ""}`;
    f.hidden = false;
  }

  function boot() {
    const saved = LS.get(K.theme, null);
    applyTheme(saved === "dark" || saved === "light" ? saved : (document.documentElement.getAttribute("data-theme") || "light"));
    $("#theme-btn").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next); LS.set(K.theme, next);
    });
    document.addEventListener("mouseover", (e) => { const el = e.target.closest && e.target.closest(".gl-term"); if (el) showTip(el); });
    document.addEventListener("mouseout", (e) => { const el = e.target.closest && e.target.closest(".gl-term"); if (el) hideTip(); });
    document.addEventListener("focusin", (e) => { const el = e.target.closest && e.target.closest(".gl-term"); if (el) showTip(el); });
    document.addEventListener("focusout", (e) => { const el = e.target.closest && e.target.closest(".gl-term"); if (el) hideTip(); });
    window.addEventListener("scroll", hideTip, true);
    view.addEventListener("change", onPlanToggle);
    window.addEventListener("hashchange", route);
    if (typeof marked !== "undefined") marked.setOptions({ gfm: true, breaks: false });
    route();
  }

  /* 給 drill.js、laws.js、writing.js 用的共用介面（它們在這個檔案之後載入，把分頁登記到 UTM.routes） */
  const UTM = window.UTM = {
    $, $$, esc, escapeRe, shuffle, clamp, LS, K, LAW, LAW_ORDER, SCOPE14, FOLDERS, folderOf, lawTitle, lawHref, state, view,
    static: STATIC, getJson, postJson, toast, setTitle, chip, lawChip, badgeLevel, renderMarkdown, parseHash, hashQuery: () => parseHash().query, planDay, planDocHref, parseRanges, fmtRanges,
    routes: {}, hooks: { glossary: [] }, cleanup: []
  };

  loadAll()
    .then(() => { renderFoot(); route(); })
    .catch((err) => {
      view.innerHTML = `<section class="panel"><h2>無法載入內容</h2><p class="error">${esc(err && err.message ? err.message : err)}</p>
        <p class="muted">${STATIC ? "網站版載入失敗：請重新整理；仍然不行，是建站時的 api/*.json 不完整" : "請確認伺服器正在執行：在專案資料夾執行 ./start.sh"}</p><p><button type="button" class="btn" onclick="location.reload()">重試</button></p></section>`;
    });
  boot();
})();
