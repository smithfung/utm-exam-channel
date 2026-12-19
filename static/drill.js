/* UTM 備考頻道 — 定位訓練
   拿著紙本法例盲翻：題目出現 → 倒數（預設 45 秒）→ 翻到後填條號（可留空）→ 顯示答案與條號 → 自動記下常錯的條號。
   題庫是 state.cards（14 部法例的題卡）；一開始不顯示題目屬於哪部法規，翻開答案才顯示。
   可以按路徑表的天數（D1、D2……）抽題，也可以多選幾天一起複習；每一天的條號範圍見 dayScope。 */
(function () {
  "use strict";
  const U = window.UTM;
  const { $, esc, LS, K, LAW, SCOPE14, state, view, toast, setTitle, chip, lawChip, lawTitle, planDay, fmtRanges } = U;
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

  const ui = Object.assign({ laws: SCOPE14.slice(), n: 20, sec: 45, types: [], showLaw: false, days: [], order: "random" }, LS.get(K_UI, {}) || {});
  ui.laws = ui.laws.filter((l) => SCOPE14.includes(l));
  if (!ui.laws.length) ui.laws = SCOPE14.slice();
  const saveUi = () => LS.set(K_UI, ui);

  let drill = null, tick = null;      // drill = { queue, i, items, revealed, scope }
  U.cleanup.push(() => { clearInterval(tick); tick = null; drill = null; });

  /* ───── 題卡的條號 ─────
     refArts：題卡 ref 裡屬於這部法例的條號們（「通則 34⑪、39②」→ ["34", "39"]；翻到其中任何一條都算對）。
     不算的是：法律或批示的編號（「第 207/2026 號行政長官批示」）、款項（「第 2 款」）、括號裡的說明，以及「；」之後別的法規（「；章程 21①」）。
     沒有條號的題卡（「通則表二」「基本法 附件一」）回傳空陣列：沒辦法填條號，不抽進定位訓練（數字卡分頁仍然有）。 */
  function refArts(ref) {
    let s = String(ref || "");
    s = s.replace(/第\s*[\dA-Za-z]+(?:\s*[\/／\-–—]\s*[\dA-Za-z]+)+\s*號\s*(?:行政長官批示|行政法規|法律|法令|批示|訓令)/g, "");
    s = s.replace(/[（(][^）)]*[）)]/g, "").replace(/第\s*\d+\s*[款項段目]/g, "");
    const seg = s.split(/[；;]/).map((x) => x.trim()).find((x) => /\d/.test(x)) || "";
    return seg.match(/\d+(?:-[A-Z])?/g) || [];
  }
  const keyCache = new Map();
  const cardKeys = (c) => (keyCache.has(c.id) ? keyCache.get(c.id) : keyCache.set(c.id, refArts(c.ref)).get(c.id));
  const drillable = (c) => cardKeys(c).length > 0;
  const artNo = (k) => parseInt(k, 10) || 0;
  function parseArt(s) {
    const t = String(s || "").replace(/[\s第條]/g, "").replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 65248)).toUpperCase();
    const all = t.match(/\d+(?:-[A-Z])?/g) || [];
    return all.length ? all[all.length - 1] : "";
  }

  /* ───── 路徑表的天數 → 條號範圍 ─────
     dayScope(n) 回傳 { all: true }（這一天練整個考試範圍：plan.json 的 scope）或 { laws: { 法規: [[起條, 止條], …] } }；null＝這一天沒有法例條號。
     範圍跟路徑表一致：focus 有 ranges 就用 ranges；只有 chapters 就換算成那幾章的條號；
     都沒有（只指定了小節，或整天沒有 focus）就是整部（值是 null）。
     當天讀哪些法規：focus 的每一項 ∪ laws；整天沒有 focus 時，再加上 docs 裡有法例原文的課程。 */
  const lawOf = (id) => (LAW[id] && !LAW[id].doc ? id : SCOPE14.find((k) => LAW[k].doc === id) || null);
  const CN = "零一二三四五六七八九十";
  const cnNum = (n) => n < 10 ? CN[n] : n < 100 ? (n >= 20 ? CN[Math.floor(n / 10)] : "") + "十" + (n % 10 ? CN[n % 10] : "") : String(n);
  function chapterRanges(lawId, chapters) {                       // 第 k 章＝法例裡第 k 個「章」標題（公報的章目錄連續編號）
    const meta = (state.laws || []).find((l) => l.id === lawId);
    if (!meta || !meta.chaps || !meta.arts) return null;
    const heads = meta.chaps.slice().sort((a, b) => a.b - b.b), ch2 = heads.filter((h) => h.lv === 2);
    const spans = chapters.map((k) => ch2.find((h) => h.x === "第" + cnNum(k) + "章") || ch2[k - 1]).filter(Boolean).map((h) => {
      const next = heads.find((x) => x.b > h.b && x.lv <= 2);
      return [h.b, next ? next.b : Infinity];
    });
    if (!spans.length) return null;
    return mergeRanges(meta.arts.filter((a) => spans.some(([lo, hi]) => a.b >= lo && a.b < hi)).map((a) => [a.n, a.n]));
  }
  function mergeRanges(rs) {                                       // [[1, 44], [72, 98], [70, 73]] → [[1, 44], [70, 98]]
    const out = [];
    rs.slice().sort((a, b) => a[0] - b[0]).forEach(([a, b]) => {
      const last = out[out.length - 1];
      if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b); else out.push([a, b]);
    });
    return out;
  }
  const scopeCache = new Map();
  /* 章 → 條號的換算要用法例的編章結構（/api/laws，約 200 KB）。平時不載入，到了定位訓練而且路徑表確實有「只指定重點章」的日子才拿；
     還沒拿到（或拿不到）之前，那幾天先當作整部法規。 */
  let lawsAsked = false;
  function ensureLaws() {
    if (lawsAsked || (state.laws && state.laws.length)) return;
    if (!allDays().some((n) => { const f = planDay(n) && planDay(n).focus; return f && Object.values(f).some((x) => x.chapters && x.chapters.length && !(x.ranges && x.ranges.length)); })) return;
    lawsAsked = true;
    U.getJson("/api/laws").then((d) => {
      state.laws = (d && d.laws) || [];
      scopeCache.clear();
      if ($("#drill-start") && /^#\/?drill(\?|$)/.test(location.hash)) viewDrill();     // 還在設定頁：重畫一次，題數才是換算之後的
    }).catch(() => { lawsAsked = false; });
  }
  function dayScope(n) {
    if (scopeCache.has(n)) return scopeCache.get(n);
    const day = planDay(Number(n));
    let out = null;
    if (day && day.scope === "all") out = { all: true };
    else if (day) {
      const focus = day.focus || {}, fk = Object.keys(focus), laws = {}, chap = {};       // chap：範圍是由哪幾章換算來的，只用在說明文字
      new Set(fk.concat(day.laws || []).map(lawOf).filter(Boolean)).forEach((l) => {
        const f = focus[fk.find((id) => lawOf(id) === l)];
        const rs = f && f.ranges && f.ranges.length ? f.ranges : f && f.chapters && f.chapters.length ? chapterRanges(l, f.chapters) : null;
        if (f && f.chapters && f.chapters.length && rs) chap[l] = f.chapters;
        laws[l] = rs && rs.length ? rs : null;                     // null＝整部
      });
      if (!fk.length) (day.docs || []).forEach((id) => { const l = lawOf(id); if (l) laws[l] = laws[l] || null; });
      if (Object.keys(laws).length) out = { laws, chap };
    }
    scopeCache.set(n, out);
    return out;
  }
  function inScope(sc, c) {
    if (sc.all) return true;
    if (!Object.prototype.hasOwnProperty.call(sc.laws, c.law)) return false;
    const rs = sc.laws[c.law];
    return !rs || cardKeys(c).some((k) => rs.some(([a, b]) => artNo(k) >= a && artNo(k) <= b));
  }
  const scopes = () => ui.days.map(dayScope);
  const inDays = (c) => { const ss = scopes(); return !ss.length || ss.some((s) => inScope(s, c)); };
  function allDays() { return ((state.plan && state.plan.stages) || []).flatMap((s) => s.days.map((d) => d.d)); }
  const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  function scopeText(days) {                                       // 「人員通則 第 1–44、72–98 條；公共採購法 第 3、4、6 章（第 18–93、98–120 條）；高教制度（整部）」
    const per = {}, chap = {};
    days.forEach((n) => {
      const sc = dayScope(n);
      if (!sc) return;
      if (sc.all) SCOPE14.forEach((l) => { per[l] = true; });
      else Object.keys(sc.laws).forEach((l) => {
        if (sc.laws[l] == null) per[l] = true;
        else if (per[l] !== true) { per[l] = (per[l] || []).concat(sc.laws[l]); chap[l] = (chap[l] || []).concat(sc.chap[l] || []); }
      });
    });
    return SCOPE14.filter((l) => per[l]).map((l) => per[l] === true ? lawTitle(l) + "（整部）"
      : lawTitle(l) + (chap[l] && chap[l].length ? " 第 " + Array.from(new Set(chap[l])).sort((a, b) => a - b).join("、") + " 章（" + fmtRanges(mergeRanges(per[l])) + "）" : " " + fmtRanges(mergeRanges(per[l])))).join("；");
  }
  function dayLabel(days) {                                        // [1, 2, 3, 5] → "D1–D3、D5"
    const out = [];
    days.slice().sort((a, b) => a - b).forEach((n) => {
      const last = out[out.length - 1];
      if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]);
    });
    return out.map(([a, b]) => "D" + a + (b > a ? "–D" + b : "")).join("、") || "不限天數";
  }
  function todayNo() {
    const a = state.plan && (LS.get(K.anchor, null) || state.plan.anchor);
    if (!a || !/^\d{4}-\d{2}-\d{2}$/.test(a)) return null;
    const now = new Date();
    return Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(a + "T00:00:00")) / 86400000) + 1;
  }

  const missMap = () => LS.get(K_MISS, {}) || {};
  const missId = (c) => c.law + "|" + cardKeys(c)[0];
  function markMiss(c, ok) {
    const m = missMap(), id = missId(c);
    const row = m[id];
    if (!row) { if (ok) return; m[id] = { m: 1, h: 0, t: Date.now(), q: c.q, ref: c.ref }; }
    else if (ok) { row.h += 1; if (row.m === 0 && row.h >= 2) delete m[id]; }      // 之後連對兩次就移出常錯表
    else { row.m += 1; row.t = Date.now(); row.q = c.q; row.ref = c.ref; }
    LS.set(K_MISS, m);
  }
  /* 條號的算法改過之後（款項、別的法規不再算進去，沒有條號的題卡不抽），舊紀錄裡對不上現在任何題卡的條號就不要了 */
  function missList() {
    const m = missMap(), ids = new Set(state.cards.filter(drillable).map(missId));
    const stale = Object.keys(m).filter((k) => !ids.has(k));
    if (stale.length) { stale.forEach((k) => delete m[k]); LS.set(K_MISS, m); }
    return Object.keys(m).filter((k) => m[k].m > 0)
      .map((k) => Object.assign({ id: k, law: k.split("|")[0], art: k.split("|")[1] }, m[k]))
      .sort((a, b) => b.m - a.m || (a.h / (a.h + a.m)) - (b.h / (b.h + b.m)) || b.t - a.t);   // 錯得多的排前；同樣多次就準確率低的排前
  }
  const missCard = (x) => ({ id: "__miss__" + x.id, law: x.law, ref: x.art });   // 常錯表的一行當成一張題卡來對範圍

  /* 題池：有條號的題卡 ∩ 天數範圍。「只練常錯」另外只要常錯的條號，不受法規和題型篩選限制 */
  function pool(onlyMiss) {
    if (onlyMiss) {
      const ids = new Set(missList().filter((x) => inDays(missCard(x))).map((x) => x.id));
      return state.cards.filter((c) => drillable(c) && ids.has(missId(c)));
    }
    return state.cards.filter((c) => drillable(c) && ui.laws.includes(c.law) && typeOk(c) && inDays(c));
  }

  /* ───── 設定頁 ───── */
  function setupHTML() {
    const cnt = (l) => state.cards.filter((c) => c.law === l && typeOk(c) && drillable(c) && inDays(c)).length;
    const tcnt = (t) => state.cards.filter((c) => ui.laws.includes(c.law) && cardType(c) === t && drillable(c) && inDays(c)).length;
    const misses = missList(), missN = misses.filter((x) => inDays(missCard(x))).length;
    const sel = new Set(ui.days), total = pool(false).length;
    const dayBtn = (n) => {
      const k = state.cards.filter((c) => ui.laws.includes(c.law) && typeOk(c) && drillable(c) && dayScope(n) && inScope(dayScope(n), c)).length;
      const on = sel.has(n), sc = dayScope(n);
      const tip = ((planDay(n) || {}).task || "") + "｜範圍：" + (sc ? scopeText([n]) : "這一天沒有法例條號") + (sc && !k ? "（現在沒有符合的題卡）" : "");
      return lawChip("D" + n + (k ? " " + k : ""), on, `data-day="${n}" aria-pressed="${on}"${k || on ? "" : " disabled"} title="${esc(tip)}"`);
    };
    const same = (days) => ui.days.length === days.length && ui.days.join() === days.slice().sort((a, b) => a - b).join();
    const qbtn = (label, days, tip, any) => lawChip(label, same(days), `data-days="${days.join(",")}" title="${esc(tip)}"${days.length || any ? "" : " disabled"}`);
    const today = todayNo(), last = allDays().length, here = today && today >= 1 && today <= last;
    const upto = today && today >= 1 ? range(1, Math.min(today, last)).filter((n) => dayScope(n)) : [];
    const done = Object.keys(LS.get(K.planDone, {}) || {}).map(Number).filter((n) => dayScope(n)).sort((a, b) => a - b);
    const stages = (state.plan && state.plan.stages) || [];
    return `<section class="panel">
      <h2>設定</h2>
      ${stages.length ? `<p><strong>天數</strong> <span class="muted small">（路徑表每一天要讀的條號範圍；可以多選幾天一起複習。不選就是全部題卡）</span></p>
      <div class="chips" id="drill-day-quick">${qbtn("不限天數", [], "不選天數：從全部題卡抽", true)}${here ? qbtn("今天（D" + today + "）", dayScope(today) ? [today] : [], "只抽今天這一天範圍的題") : ""}${today && today >= 1 ? qbtn(today > last ? "全部天數" : "D1 至今天", upto, "從 D1 到今天讀過的範圍，混在一起抽") : ""}${qbtn("已完成的日（" + done.length + "）", done, "路徑表裡打了勾的那些天")}</div>
      ${stages.map((s) => {
        const ds = s.days.map((d) => d.d), has = ds.filter((n) => dayScope(n));
        return `<p class="drill-stage"><span class="muted small">${esc(s.short)}　D${ds[0]}–D${ds[ds.length - 1]}</span> <button type="button" class="chip-btn" data-stage="${esc(s.id)}" ${has.length ? "" : "disabled"} title="全選或取消這一階段有法例範圍的日子">全選</button></p>
          <div class="chips" id="drill-days-${esc(s.id)}">${ds.map(dayBtn).join("")}</div>`;
      }).join("")}
      <p class="small drill-scope" id="drill-scope"><strong>範圍：</strong>${ui.days.length ? esc(dayLabel(ui.days)) + "　" + esc(scopeText(ui.days)) : "不限天數（全部題卡）"}<br>符合的題卡 <strong>${total}</strong> 題${ui.days.length && !total ? "：跟法規或題型的篩選沒有交集，調整一下再開始" : ""}</p>` : ""}
      <p><strong>法規</strong> <span class="muted small">（括號內是題數）</span></p>
      <div class="chips" id="drill-laws">${SCOPE14.map((l) => lawChip(LAW[l].title + " " + cnt(l), ui.laws.includes(l), `data-law="${l}" aria-pressed="${ui.laws.includes(l)}"`)).join("")}</div>
      <div class="row"><button type="button" class="chip-btn" id="drill-law-all">全選</button><button type="button" class="chip-btn" id="drill-law-none">清除</button></div>
      <p><strong>題型</strong> <span class="muted small">（不選就是全部）</span></p>
      <div class="chips" id="drill-types">${lawChip("全部題型", !ui.types.length, 'data-type=""')}${TYPES.map((t) => lawChip(t + " " + tcnt(t), ui.types.includes(t), `data-type="${t}" aria-pressed="${ui.types.includes(t)}"`)).join("")}</div>
      <p><strong>題數、順序與限時</strong></p>
      <div class="chips" id="drill-n">${[[10, "10 題"], [20, "20 題"], [30, "30 題"], [50, "50 題"], [0, "全部"]].map(([n, label]) => lawChip(label, ui.n === n, `data-n="${n}"`)).join("")}</div>
      <div class="chips" id="drill-order">${lawChip("隨機抽", ui.order !== "art", 'data-order="random" title="每一題隨機"')}${lawChip("依條號由小到大", ui.order === "art", 'data-order="art" title="同一部法規裡，條號小的先出；適合把一章的條文從頭到尾翻一遍"')}</div>
      <div class="chips" id="drill-sec">${[[30, "30 秒"], [45, "45 秒（預設）"], [60, "60 秒"], [90, "90 秒"], [0, "不限時"]].map(([s, label]) => lawChip(label, ui.sec === s, `data-sec="${s}"`)).join("")}</div>
      <p class="row"><button type="button" class="chip-btn ${ui.showLaw ? "is-on" : ""}" id="drill-showlaw" aria-pressed="${ui.showLaw}">一開始就顯示所屬法規</button>
        <span class="muted small">預設隱藏出處：先自己判斷該翻哪一部，翻開答案才顯示法規和條號。</span></p>
      <p><button type="button" class="btn primary" id="drill-start">開始</button>
        <button type="button" class="btn" id="drill-start-miss" ${missN ? "" : "disabled"}>只練常錯條號（${missN}）</button>
        <span class="muted small">目標：45 秒內翻到。時間到會自動翻開答案，並記一次錯。</span></p>
    </section>
    <section class="panel" id="drill-miss-panel">
      <h2>常錯條號 <span class="muted small">（答錯、逾時各記一次；之後連對兩次自動移出）</span></h2>
      ${misses.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>法規</th><th>條號</th><th>錯／答</th><th>準確率</th><th>最近錯的題目</th><th></th></tr></thead><tbody>
        ${misses.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(lawTitle(x.law))}</td><td><strong>第 ${esc(x.art)} 條</strong><br><span class="ref">${esc(x.ref || "")}</span></td><td>${x.m}／${x.m + x.h}</td><td>${Math.round((100 * x.h) / (x.h + x.m))}%</td><td class="small">${esc(x.q || "")}</td><td><button type="button" class="btn small" data-unmiss="${esc(x.id)}">移除</button></td></tr>`).join("")}
      </tbody></table></div><p class="muted small">「只練常錯條號」會從這些條號抽題，不受上面法規和題型篩選限制；選了天數，就只抽那些天範圍內的。</p>` : `<p class="muted">還沒有紀錄。練習時填上你翻到的條號，答錯或逾時的就會出現在這裡。</p>`}
    </section>`;
  }
  function historyHTML() {
    const hist = (LS.get(K_HIST, []) || []).slice(-10).reverse();
    if (!hist.length) return "";
    return `<section class="panel"><h2>最近紀錄</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>日期</th><th>範圍</th><th>題數</th><th>答對</th><th>逾時</th><th>平均</th><th>最慢</th></tr></thead><tbody>
      ${hist.map((h) => `<tr><td>${esc(h.date)}</td><td>${esc(h.scope || "—")}</td><td>${h.n}</td><td>${h.hit == null ? "—" : h.hit + "／" + (h.hit + h.miss + (h.timeout || 0))}</td><td>${h.timeout == null ? "—" : h.timeout}</td><td>${h.avg} 秒</td><td>${h.max} 秒</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  function viewDrill() {
    clearInterval(tick); drill = null;
    ensureLaws();
    const qs = U.hashQuery();                    // 從路徑表的「定位練習」帶 ?days=3 或 ?days=1-5 進來：選好天數，再把網址還原
    if (qs) {
      const want = String(new URLSearchParams(qs).get("days") || "");
      if (want) {
        ui.days = Array.from(new Set(want.split(/[,，\s]+/).flatMap((x) => { const m = x.match(/^(\d+)(?:-(\d+))?$/); return m ? range(+m[1], +(m[2] || m[1])) : []; }))).filter((n) => dayScope(n)).sort((a, b) => a - b);
        saveUi();
      }
      history.replaceState(null, "", "#drill");
    }
    setTitle("定位訓練");
    view.innerHTML = `<section class="hero"><h1>定位訓練</h1><p class="muted">考場上的核心能力：看到題目，在紙本法例文本裡翻到條文。先自己判斷是哪部法規、第幾條。可以按路徑表的天數選範圍，複習某幾天讀過的條文。</p></section>
      ${setupHTML()}${historyHTML()}`;
    const setDays = (days) => { ui.days = Array.from(new Set(days)).filter((n) => dayScope(n)).sort((a, b) => a - b); saveUi(); viewDrill(); };
    const stageDays = (id) => { const s = (state.plan.stages.find((x) => x.id === id)); return s ? s.days.map((d) => d.d).filter((n) => dayScope(n)) : []; };
    view.querySelector("section.panel").addEventListener("click", (e) => {       // 天數的按鈕：快捷鍵、每一天、每一階段的全選（這一節每次重畫，不會重複掛上）
      const b = e.target.closest("[data-days],[data-day],[data-stage]"); if (!b || b.disabled) return;
      if (b.hasAttribute("data-days")) setDays(b.getAttribute("data-days").split(",").filter(Boolean).map(Number));
      else if (b.hasAttribute("data-day")) { const n = Number(b.getAttribute("data-day")); setDays(ui.days.includes(n) ? ui.days.filter((x) => x !== n) : ui.days.concat(n)); }
      else { const ds = stageDays(b.getAttribute("data-stage")); setDays(ds.every((n) => ui.days.includes(n)) ? ui.days.filter((n) => !ds.includes(n)) : ui.days.concat(ds)); }
    });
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
    $("#drill-order").addEventListener("click", (e) => { const b = e.target.closest("[data-order]"); if (!b) return; ui.order = b.getAttribute("data-order"); saveUi(); viewDrill(); });
    $("#drill-sec").addEventListener("click", (e) => { const b = e.target.closest("[data-sec]"); if (!b) return; ui.sec = Number(b.getAttribute("data-sec")); saveUi(); viewDrill(); });
    $("#drill-showlaw").addEventListener("click", (e) => { ui.showLaw = !ui.showLaw; saveUi(); e.currentTarget.classList.toggle("is-on", ui.showLaw); e.currentTarget.setAttribute("aria-pressed", String(ui.showLaw)); });
    $("#drill-start").addEventListener("click", () => startDrill(false));
    $("#drill-start-miss").addEventListener("click", () => startDrill(true));
    $("#drill-miss-panel").addEventListener("click", (e) => { const b = e.target.closest("[data-unmiss]"); if (!b) return; const m = missMap(); delete m[b.getAttribute("data-unmiss")]; LS.set(K_MISS, m); viewDrill(); toast("已移除"); });
  }

  function startDrill(onlyMiss) {
    const p = pool(onlyMiss);
    if (!p.length) { toast(onlyMiss ? "沒有符合的常錯條號" : ui.days.length ? "所選天數跟法規或題型的篩選沒有交集，調整一下再開始" : "先選至少一部法規和題型"); return; }
    const num = (c) => artNo(cardKeys(c)[0]);
    const queue = ui.order === "art" ? p.slice().sort((a, b) => SCOPE14.indexOf(a.law) - SCOPE14.indexOf(b.law) || num(a) - num(b) || a.id.localeCompare(b.id)) : U.shuffle(p.slice());
    drill = { queue: queue.slice(0, ui.n || queue.length), i: 0, items: [], revealed: false, scope: onlyMiss ? "常錯條號" + (ui.days.length ? "（" + dayLabel(ui.days) + "）" : "") : dayLabel(ui.days) };
    saveUi();
    renderDrillQuestion();
  }
  /* 翻開答案時標出這張題卡屬於路徑表的哪幾天：有選天數就是所選的之中包含它的；沒選就只列範圍是具體條號的那幾天（最多 4 個） */
  function daysForCard(c) {
    const all = allDays().filter((n) => { const sc = dayScope(n); return sc && inScope(sc, c); });
    if (ui.days.length) return all.filter((n) => ui.days.includes(n));
    const precise = all.filter((n) => { const sc = dayScope(n); return !sc.all && Object.values(sc.laws).some(Array.isArray); });
    return (precise.length ? precise : all).slice(0, 4);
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
      <section class="hero"><h1>定位訓練</h1><p class="muted">第 ${drill.i + 1}／${drill.queue.length} 題 ${chip(cardType(c))}${drill.scope !== "不限天數" ? chip(drill.scope, "chip-law") : ""}</p></section>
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
      const keys = cardKeys(c), key = keys[0], typed = parseArt(input.value);
      const r = timeout ? "timeout" : typed ? (keys.includes(typed) ? "hit" : "miss") : "";      // 題卡提到的任何一條都算對
      const item = { id: c.id, t: sec, r, typed };
      drill.items.push(item);
      el.textContent = sec.toFixed(1) + " 秒";
      el.classList.toggle("is-low", timeout);
      const law = LAW[c.law] || {};
      const href = law.doc ? "#doc/" + law.doc : "#law/" + c.law + (key ? "?a=" + encodeURIComponent(key) : "");
      const ds = daysForCard(c).map((n) => `<a class="chip chip-link" href="#plan?d=${n}" title="到路徑表看這一天的任務和範圍">D${n}</a>`).join("");
      $("#drill-a").innerHTML = `<p class="drill-ref">${esc(c.ref)}</p><p>${esc(c.a)}</p>${c.quote ? `<p class="quote">“${esc(c.quote)}”</p>` : ""}
        <p class="drill-src">${chip(lawTitle(c.law), "chip-law")}${chip(c.cat)} ${ds ? `<span class="muted small">路徑表</span>${ds}` : ""} <a href="${esc(href)}" target="_blank" rel="noopener">${law.doc ? "另開分頁看速查地圖" : "另開分頁看法例原文"} ↗</a></p>`;
      $("#drill-a").hidden = false;
      const v = $("#drill-v");
      v.hidden = false;
      v.className = "drill-verdict " + (r === "hit" ? "is-ok" : "is-no");
      v.textContent = r === "hit" ? "✓ 翻對了：第 " + typed + " 條"
        : r === "miss" ? "✗ 你翻到第 " + typed + " 條，正確是第 " + keys.join("、") + " 條" + (keys.length > 1 ? "（任何一條都算對）" : "")
        : r === "timeout" ? "⏰ 時間到，正確是第 " + keys.join("、") + " 條（記一次錯）" : "";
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
    const scope = (drill && drill.scope) || "不限天數";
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
        laws, scope, n: items.length, avg, max, hit, miss, timeout: to });
      LS.set(K_HIST, hist.slice(-30));
    }
    const wrong = items.filter((x) => x.r === "miss" || x.r === "timeout");
    const verdict = !judged ? "這一組沒有判定條號" : to || avg > 45 ? "未達標，繼續練" : hit / judged >= 0.9 ? "達標" : "平均達標，條號還要練";
    setTitle("定位訓練 · 結果");
    view.innerHTML = `
      <section class="hero"><h1>定位訓練 · 結果</h1></section>
      <section class="panel">
        <p class="muted small">範圍：${esc(scope)}</p>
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

  U.drill = { refArts, dayScope, inScope, daysForCard };            // 給瀏覽器檢查核對範圍換算
  U.routes.drill = () => viewDrill();
})();
