/* UTM 備考頻道 — 定位訓練
   拿著紙本法例盲翻：題目出現 → 倒數（預設 45 秒）→ 翻到後填條號（可留空）→ 顯示答案與條號 → 自動記下常錯的條號。
   題庫是 state.cards（14 部法例的題卡）；一開始不顯示題目屬於哪部法規，翻開答案才顯示。 */
(function () {
  "use strict";
  const U = window.UTM;
  const { $, esc, LS, LAW, SCOPE14, state, view, toast, setTitle, chip, lawChip, lawTitle } = U;
  const K_UI = "utm.drill.ui.v2", K_HIST = "utm.drill.v1", K_MISS = "utm.drill.miss.v1";
  const TYPES = ["期限", "門檻金額", "比例", "程序", "其他"];
  const TIME_RE = /多久|幾日|幾年|幾個月|多少日|多少年|多少個月|日內|年內|期限|幾時|何時|多少時間|多少小時|多少次/;

  /* 題型：由題卡的分類和題目用字推斷，只用來篩選 */
  function cardType(c) {
    const q = c.q || "";
    if (["期限", "期間", "天數"].includes(c.cat) || TIME_RE.test(q)) return "期限";
    if (c.cat === "比例" || /百分|%/.test(q + c.a)) return "比例";
    if (["門檻", "擔保", "薪酬福利"].includes(c.cat) || /金額|澳門元|薪俸點|多少點|多少元|罰款|報酬|津貼|上限|下限/.test(q)) return "門檻金額";
    if (["程序", "行政行為", "申訴", "合同", "判給", "紀律", "晉升評核", "開考"].includes(c.cat) || /程序|步驟|如何|怎樣|須經|須由|方可|哪種方式/.test(q)) return "程序";
    return "其他";
  }
  const typeOk = (c) => !ui.types.length || ui.types.includes(cardType(c));

  /* 隱藏出處時，題目開頭的法規名稱也不顯示（《憲法》規定，…… → ……），由自己判斷該翻哪一部 */
  function drillQ(c) {
    let q = String(c.q || "");
    if (ui.showLaw) return q;
    q = q.replace(/^《[^》]{2,24}》(規定，)?/, "");
    return q.replace(/^根據[^，附]{1,20}(附件[^，]+)，/, "根據$1，");
  }

  const ui = Object.assign({ laws: SCOPE14.slice(), n: 20, sec: 45, types: [], showLaw: false }, LS.get(K_UI, {}) || {});
  ui.laws = ui.laws.filter((l) => SCOPE14.includes(l));
  if (!ui.laws.length) ui.laws = SCOPE14.slice();
  const saveUi = () => LS.set(K_UI, ui);

  let drill = null, tick = null;      // drill = { queue, i, items, revealed }
  U.cleanup.push(() => { clearInterval(tick); tick = null; drill = null; });

  /* 條號：題卡 ref 裡最後一個數字（可帶 -A 這類附加條字母）；「通則表二」這類沒有數字的用題卡 id 代替 */
  function artKey(c) {
    const all = String(c.ref || "").match(/\d+(?:-[A-Z])?/g) || [];
    return all.length ? all[all.length - 1].replace(/\s/g, "") : "";
  }
  function parseArt(s) {
    const t = String(s || "").replace(/[\s第條]/g, "").replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 65248)).toUpperCase();
    const all = t.match(/\d+(?:-[A-Z])?/g) || [];
    return all.length ? all[all.length - 1] : "";
  }
  const missMap = () => LS.get(K_MISS, {}) || {};
  const missId = (c) => c.law + "|" + (artKey(c) || ("#" + c.id));
  function markMiss(c, ok) {
    const m = missMap(), id = missId(c);
    const row = m[id];
    if (!row) { if (ok) return; m[id] = { m: 1, h: 0, t: Date.now(), q: c.q, ref: c.ref }; }
    else if (ok) { row.h += 1; if (row.m === 0 && row.h >= 2) delete m[id]; }      // 之後連對兩次就移出常錯表
    else { row.m += 1; row.t = Date.now(); row.q = c.q; row.ref = c.ref; }
    LS.set(K_MISS, m);
  }
  function missList() {
    const m = missMap();
    return Object.keys(m).filter((k) => m[k].m > 0)
      .map((k) => Object.assign({ id: k, law: k.split("|")[0], art: k.split("|")[1] }, m[k]))
      .sort((a, b) => b.m - a.m || (a.h / (a.h + a.m)) - (b.h / (b.h + b.m)) || b.t - a.t);   // 錯得多的排前；同樣多次就準確率低的排前
  }

  function pool(onlyMiss) {
    const ids = new Set(missList().map((x) => x.id));
    return state.cards.filter((c) => (!onlyMiss || ids.has(missId(c))) && ui.laws.includes(c.law) && typeOk(c));
  }

  /* ───── 設定頁 ───── */
  function setupHTML() {
    const inLaws = (c) => ui.laws.includes(c.law);
    const cnt = (l) => state.cards.filter((c) => c.law === l && typeOk(c)).length;
    const tcnt = (t) => state.cards.filter((c) => inLaws(c) && cardType(c) === t).length;
    const misses = missList();
    return `<section class="panel">
      <h2>設定</h2>
      <p><strong>法規</strong> <span class="muted small">（括號內是題數）</span></p>
      <div class="chips" id="drill-laws">${SCOPE14.map((l) => lawChip(LAW[l].title + " " + cnt(l), ui.laws.includes(l), `data-law="${l}" aria-pressed="${ui.laws.includes(l)}"`)).join("")}</div>
      <div class="row"><button type="button" class="chip-btn" id="drill-law-all">全選</button><button type="button" class="chip-btn" id="drill-law-none">清除</button></div>
      <p><strong>題型</strong> <span class="muted small">（不選就是全部）</span></p>
      <div class="chips" id="drill-types">${lawChip("全部題型", !ui.types.length, 'data-type=""')}${TYPES.map((t) => lawChip(t + " " + tcnt(t), ui.types.includes(t), `data-type="${t}" aria-pressed="${ui.types.includes(t)}"`)).join("")}</div>
      <p><strong>題數與限時</strong></p>
      <div class="chips" id="drill-n">${[10, 20, 30, 50].map((n) => lawChip(n + " 題", ui.n === n, `data-n="${n}"`)).join("")}</div>
      <div class="chips" id="drill-sec">${[[30, "30 秒"], [45, "45 秒（預設）"], [60, "60 秒"], [90, "90 秒"], [0, "不限時"]].map(([s, label]) => lawChip(label, ui.sec === s, `data-sec="${s}"`)).join("")}</div>
      <p class="row"><button type="button" class="chip-btn ${ui.showLaw ? "is-on" : ""}" id="drill-showlaw" aria-pressed="${ui.showLaw}">一開始就顯示所屬法規</button>
        <span class="muted small">預設隱藏出處：先自己判斷該翻哪一部，翻開答案才顯示法規和條號。</span></p>
      <p><button type="button" class="btn primary" id="drill-start">開始</button>
        <button type="button" class="btn" id="drill-start-miss" ${misses.length ? "" : "disabled"}>只練常錯條號（${misses.length}）</button>
        <span class="muted small">目標：45 秒內翻到。時間到會自動翻開答案，並記一次錯。</span></p>
    </section>
    <section class="panel" id="drill-miss-panel">
      <h2>常錯條號 <span class="muted small">（答錯、逾時各記一次；之後連對兩次自動移出）</span></h2>
      ${misses.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>法規</th><th>條號</th><th>錯／答</th><th>準確率</th><th>最近錯的題目</th><th></th></tr></thead><tbody>
        ${misses.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(lawTitle(x.law))}</td><td><strong>第 ${esc(x.art)} 條</strong><br><span class="ref">${esc(x.ref || "")}</span></td><td>${x.m}／${x.m + x.h}</td><td>${Math.round((100 * x.h) / (x.h + x.m))}%</td><td class="small">${esc(x.q || "")}</td><td><button type="button" class="btn small" data-unmiss="${esc(x.id)}">移除</button></td></tr>`).join("")}
      </tbody></table></div><p class="muted small">「只練常錯條號」會從這些條號抽題，不受上面法規和題型篩選限制。</p>` : `<p class="muted">還沒有紀錄。練習時填上你翻到的條號，答錯或逾時的就會出現在這裡。</p>`}
    </section>`;
  }
  function historyHTML() {
    const hist = (LS.get(K_HIST, []) || []).slice(-10).reverse();
    if (!hist.length) return "";
    return `<section class="panel"><h2>最近紀錄</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>日期</th><th>題數</th><th>答對</th><th>逾時</th><th>平均</th><th>最慢</th></tr></thead><tbody>
      ${hist.map((h) => `<tr><td>${esc(h.date)}</td><td>${h.n}</td><td>${h.hit == null ? "—" : h.hit + "／" + (h.hit + h.miss + (h.timeout || 0))}</td><td>${h.timeout == null ? "—" : h.timeout}</td><td>${h.avg} 秒</td><td>${h.max} 秒</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  function viewDrill() {
    clearInterval(tick); drill = null;
    setTitle("定位訓練");
    view.innerHTML = `<section class="hero"><h1>定位訓練</h1><p class="muted">考場上的核心能力：看到題目，在紙本法例文本裡翻到條文。先自己判斷是哪部法規、第幾條。</p></section>
      ${setupHTML()}${historyHTML()}`;
    $("#drill-laws").addEventListener("click", (e) => { const b = e.target.closest("[data-law]"); if (!b) return; const l = b.getAttribute("data-law"); const i = ui.laws.indexOf(l); if (i >= 0) ui.laws.splice(i, 1); else ui.laws.push(l); saveUi(); viewDrill(); });
    $("#drill-law-all").addEventListener("click", () => { ui.laws = SCOPE14.slice(); saveUi(); viewDrill(); });
    $("#drill-law-none").addEventListener("click", () => { ui.laws = []; saveUi(); viewDrill(); });
    $("#drill-types").addEventListener("click", (e) => {
      const b = e.target.closest("[data-type]"); if (!b) return;
      const t = b.getAttribute("data-type");
      if (!t) ui.types = []; else { const i = ui.types.indexOf(t); if (i >= 0) ui.types.splice(i, 1); else ui.types.push(t); }
      saveUi(); viewDrill();
    });
    $("#drill-n").addEventListener("click", (e) => { const b = e.target.closest("[data-n]"); if (!b) return; ui.n = Number(b.getAttribute("data-n")); saveUi(); viewDrill(); });
    $("#drill-sec").addEventListener("click", (e) => { const b = e.target.closest("[data-sec]"); if (!b) return; ui.sec = Number(b.getAttribute("data-sec")); saveUi(); viewDrill(); });
    $("#drill-showlaw").addEventListener("click", (e) => { ui.showLaw = !ui.showLaw; saveUi(); e.currentTarget.classList.toggle("is-on", ui.showLaw); e.currentTarget.setAttribute("aria-pressed", String(ui.showLaw)); });
    $("#drill-start").addEventListener("click", () => startDrill(false));
    $("#drill-start-miss").addEventListener("click", () => startDrill(true));
    const mp = $("#drill-miss-panel");
    mp.addEventListener("click", (e) => { const b = e.target.closest("[data-unmiss]"); if (!b) return; const m = missMap(); delete m[b.getAttribute("data-unmiss")]; LS.set(K_MISS, m); viewDrill(); toast("已移除"); });
  }

  function startDrill(onlyMiss) {
    const p = pool(onlyMiss);
    if (!p.length) { toast(onlyMiss ? "沒有符合的常錯條號" : "先選至少一部法規和題型"); return; }
    drill = { queue: U.shuffle(p.slice()).slice(0, ui.n), i: 0, items: [], revealed: false };
    saveUi();
    renderDrillQuestion();
  }

  /* ───── 逐題 ───── */
  function renderDrillQuestion() {
    if (!drill) return;
    if (drill.i >= drill.queue.length) { renderDrillSummary(); return; }
    const c = drill.queue[drill.i];
    const limit = Number(ui.sec) || 0;
    drill.revealed = false;
    setTitle("定位訓練");
    view.innerHTML = `
      <section class="hero"><h1>定位訓練</h1><p class="muted">第 ${drill.i + 1}／${drill.queue.length} 題 ${chip(cardType(c))}</p></section>
      <div class="bar big"><i style="width:${Math.round((drill.i / drill.queue.length) * 100)}%"></i></div>
      <section class="panel drill">
        <p class="drill-timer" id="drill-t">${limit ? limit + " 秒" : "不限時"}</p>
        ${ui.showLaw ? `<p class="drill-law">${chip(lawTitle(c.law), "chip-law")}${chip(c.cat)}</p>` : ""}
        <p class="drill-q">${esc(drillQ(c))}</p>
        <p class="muted small">拿著紙本法例翻到條文，把翻到的條號填在下面（可以留空），再按「顯示答案」。按 Enter 也一樣。</p>
        <div class="drill-find">
          <input id="drill-art" placeholder="翻到的條號，例如 79-E" autocomplete="off" spellcheck="false" aria-label="你翻到的條號">
          <button type="button" class="btn primary" id="drill-reveal">顯示答案與條號</button>
        </div>
        <div class="drill-a" id="drill-a" hidden></div>
        <p class="drill-verdict" id="drill-v" hidden></p>
        <p class="drill-acts">
          <button type="button" class="btn" id="drill-self-ok" hidden>我翻對了</button>
          <button type="button" class="btn" id="drill-self-no" hidden>翻錯了／沒找到</button>
          <button type="button" class="btn primary" id="drill-next" hidden>${drill.i + 1 >= drill.queue.length ? "看結果" : "下一題"}</button>
          <button type="button" class="btn" id="drill-quit">中止</button>
        </p>
      </section>`;
    const t0 = performance.now();
    const el = $("#drill-t"), input = $("#drill-art");
    clearInterval(tick);
    const left = () => limit - (performance.now() - t0) / 1000;
    const paint = () => { const s = Math.max(0, Math.ceil(left())); el.textContent = s + " 秒"; el.classList.toggle("is-low", s <= 10); };
    if (limit) { paint(); tick = setInterval(() => { if (!drill || drill.revealed) return; if (left() <= 0) reveal(true); else paint(); }, 100); }
    input.focus();

    function finish(item) {                       // 判定之後：顯示下一題按鈕
      markMiss(c, item.r === "hit");
      $("#drill-self-ok").hidden = true; $("#drill-self-no").hidden = true;
      const nx = $("#drill-next"); nx.hidden = false; nx.focus();
    }
    function reveal(timeout) {
      if (!drill || drill.revealed) return;
      drill.revealed = true;
      clearInterval(tick);
      const sec = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
      const key = artKey(c), typed = parseArt(input.value);
      const r = timeout ? "timeout" : typed ? (typed === key ? "hit" : "miss") : "";
      const item = { id: c.id, t: sec, r, typed };
      drill.items.push(item);
      el.textContent = sec.toFixed(1) + " 秒";
      el.classList.toggle("is-low", timeout);
      const law = LAW[c.law] || {};
      const href = law.doc ? "#doc/" + law.doc : "#law/" + c.law + (key ? "?a=" + encodeURIComponent(key) : "");
      $("#drill-a").innerHTML = `<p class="drill-ref">${esc(c.ref)}</p><p>${esc(c.a)}</p>${c.quote ? `<p class="quote">“${esc(c.quote)}”</p>` : ""}
        <p class="drill-src">${chip(lawTitle(c.law), "chip-law")}${chip(c.cat)} <a href="${esc(href)}" target="_blank" rel="noopener">${law.doc ? "另開分頁看速查地圖" : "另開分頁看法例原文"} ↗</a></p>`;
      $("#drill-a").hidden = false;
      const v = $("#drill-v");
      v.hidden = false;
      v.className = "drill-verdict " + (r === "hit" ? "is-ok" : "is-no");
      v.textContent = r === "hit" ? "✓ 翻對了：第 " + key + " 條"
        : r === "miss" ? "✗ 你翻到第 " + typed + " 條，正確是第 " + key + " 條"
        : r === "timeout" ? "⏰ 時間到，正確是第 " + key + " 條（記一次錯）" : "";
      $("#drill-reveal").hidden = true;
      input.disabled = true;
      if (!r) { $("#drill-self-ok").hidden = false; $("#drill-self-no").hidden = false; $("#drill-self-ok").focus(); }
      else finish(item);
    }
    $("#drill-reveal").addEventListener("click", () => reveal(false));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); reveal(false); } });
    const self = (ok) => { const item = drill.items[drill.items.length - 1]; if (!item || item.r) return; item.r = ok ? "hit" : "miss";
      const v = $("#drill-v"); v.className = "drill-verdict " + (ok ? "is-ok" : "is-no"); v.textContent = ok ? "✓ 記一次對" : "✗ 記一次錯"; finish(item); };
    $("#drill-self-ok").addEventListener("click", () => self(true));
    $("#drill-self-no").addEventListener("click", () => self(false));
    $("#drill-next").addEventListener("click", () => { if (!drill) return; drill.i += 1; renderDrillQuestion(); });
    $("#drill-quit").addEventListener("click", viewDrill);
  }

  /* ───── 結果 ───── */
  function renderDrillSummary() {
    clearInterval(tick);
    const items = (drill && drill.items) || [];
    const card = (id) => state.cards.find((k) => k.id === id) || {};
    const times = items.map((x) => x.t);
    const avg = times.length ? Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 10) / 10 : 0;
    const max = times.length ? Math.max.apply(null, times) : 0;
    const hit = items.filter((x) => x.r === "hit").length, miss = items.filter((x) => x.r === "miss").length, to = items.filter((x) => x.r === "timeout").length;
    const judged = hit + miss + to, skipped = items.length - judged;
    const hist = LS.get(K_HIST, []) || [];
    if (items.length) {
      const now = new Date(), pad = (n) => String(n).padStart(2, "0");
      const laws = Array.from(new Set(items.map((x) => card(x.id).law).filter(Boolean))).map(lawTitle).join("、");
      hist.push({ date: now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()),
        laws, n: items.length, avg, max, hit, miss, timeout: to });
      LS.set(K_HIST, hist.slice(-30));
    }
    const wrong = items.filter((x) => x.r === "miss" || x.r === "timeout");
    const verdict = !judged ? "這一組沒有判定條號" : to || avg > 45 ? "未達標，繼續練" : hit / judged >= 0.9 ? "達標" : "平均達標，條號還要練";
    setTitle("定位訓練 · 結果");
    view.innerHTML = `
      <section class="hero"><h1>定位訓練 · 結果</h1></section>
      <section class="panel">
        <div class="tiles small">
          <div class="tile"><strong>${judged ? hit + "／" + judged : "—"}</strong><span>條號翻對</span></div>
          <div class="tile"><strong>${to}</strong><span>逾時</span></div>
          <div class="tile"><strong>${avg}</strong><span>秒（平均）</span></div>
          <div class="tile"><strong>${max}</strong><span>秒（最慢）</span></div>
          <div class="tile"><strong>${esc(verdict)}</strong><span>對照目標</span></div>
        </div>
        ${skipped ? `<p class="muted small">有 ${skipped} 題沒有判定條號（留空也沒有按「翻對了／翻錯了」），只計了時間。</p>` : ""}
        ${wrong.length ? `<h2>翻錯或逾時的 ${wrong.length} 題</h2><ol class="tight">${wrong.map((x) => { const c = card(x.id); return `<li>${esc(c.q || x.id)}<br><span class="drill-fix">${x.r === "timeout" ? "逾時" : "你翻到第 " + esc(x.typed || "") + " 條"} → 正確是 <strong>${esc(c.ref || "")}</strong></span></li>`; }).join("")}</ol>` : ""}
        <p><button type="button" class="btn primary" id="drill-again">再來一組</button> <button type="button" class="btn" id="drill-back">返回設定</button></p>
      </section>
      ${historyHTML()}`;
    drill = null;
    $("#drill-again").addEventListener("click", () => startDrill(false));
    $("#drill-back").addEventListener("click", viewDrill);
  }

  U.routes.drill = () => viewDrill();
})();
