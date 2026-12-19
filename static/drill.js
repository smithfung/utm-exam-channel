/* UTM 備考頻道 — 定位訓練
   拿著紙本法例盲翻，把「選書」和「翻頁」分開練：
   · 翻條號：題目出現 → 倒數（預設 45 秒）→ 翻到後填條號（可留空）→ 顯示答案 → 自動記下常錯的條號。
   · 選法規（快篩）：題目出現 → 倒數（預設 5 秒）→ 不翻書，點出這題該翻哪一部法規 → 再點出在哪一章 → 顯示答案。
   題庫是 state.cards（14 部法例的題卡）；一開始不顯示題目屬於哪部法規。翻開答案時標出所在的分夾（四色）、章、在整部法規的前中後段，
   並提示容易混淆的條號（CONFUSE）。
   可以按路徑表的天數（D1、D2……）抽題，也可以多選幾天一起複習；每一天的條號範圍見 dayScope。 */
(function () {
  "use strict";
  const U = window.UTM;
  const { $, $$, esc, LS, K, LAW, SCOPE14, state, view, toast, setTitle, chip, lawChip, lawTitle, planDay, fmtRanges } = U;
  const K_UI = "utm.drill.ui.v2", K_HIST = "utm.drill.v1", K_MISS = "utm.drill.miss.v1";
  const QID = "L|";                                   // 快篩（選法規）的常錯紀錄跟條號的放在同一個表，用這個前綴分開
  const TYPES = ["期限", "門檻金額", "比例", "程序", "其他"];
  const TIME_RE = /多久|幾日|幾年|幾個月|多少日|多少年|多少個月|日內|年內|期限|幾時|何時|多少時間|多少小時|多少次/;
  const MODES = { art: "翻條號", law: "選法規（快篩）" };
  const TIP = "考場上是紙本：練的時候螢幕只用來顯示題目和倒數，手上拿著你真正要帶進考場的紙本法例夾去翻，記住每個主題在哪個顏色的分夾、前半本還是後半本。";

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

  /* 隱藏出處時，題目開頭的法規名稱也不顯示（《憲法》規定，…… → ……），由自己判斷該翻哪一部。
     快篩（hideAll）連題目中間提到的所屬法規名稱也遮住（「公共採購法廢止了哪些舊法規？」），不然一眼就看到答案 */
  const ALIAS = { "utm-law": "法律制度", "utm-charter": "章程", "utm-staff": "通則", "proc-law": "採購法", "proc-reg": "細則", cpa: "法典", csstatute: "公職通則", helaw: "高等教育法", career: "職程制度", "eval31": "評核制度" };
  function drillQ(c, hideAll) {
    let q = String(c.q || "");
    if (ui.showLaw && !hideAll) return q;
    q = q.replace(/^《[^》]{2,24}》(規定，)?/, "");
    if (hideAll) [LAW[c.law] ? LAW[c.law].title : "", ALIAS[c.law] || ""].filter(Boolean).sort((a, b) => b.length - a.length)
      .forEach((n) => { q = q.replace(new RegExp(U.escapeRe(n), "g"), "＿＿"); });
    return q.replace(/^根據[^，附]{1,20}(附件[^，]+)，/, "根據$1，");
  }

  const ui = Object.assign({ mode: "art", laws: SCOPE14.slice(), n: 20, sec: 45, qsec: 5, qchap: true, types: [], showLaw: false, days: [], order: "random" }, LS.get(K_UI, {}) || {});
  if (!MODES[ui.mode]) ui.mode = "art";
  ui.laws = ui.laws.filter((l) => SCOPE14.includes(l));
  if (!ui.laws.length) ui.laws = SCOPE14.slice();
  const saveUi = () => LS.set(K_UI, ui);

  let drill = null, tick = null;      // drill = { queue, i, items, revealed, quick, scope }
  U.cleanup.push(() => { clearInterval(tick); tick = null; drill = null; });

  /* ───── 題卡的條號 ─────
     refArts：題卡 ref 裡屬於這部法例的條號們（「通則 34⑪、39②」→ ["34", "39"]；翻到其中任何一條都算對）。
     不算的是：法律或批示的編號（「第 207/2026 號行政長官批示」）、款項（「第 2 款」）、括號裡的說明，以及「；」之後別的法規（「；章程 21①」）。
     沒有條號的題卡（「通則表二」「基本法 附件一」）回傳空陣列：沒有辦法填條號，不抽進定位訓練（數字卡分頁仍然有）。 */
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
    const meta = lawMeta(lawId);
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
  /* 法例的編章結構（/api/laws，約 200 KB）：範圍換算、分夾和章、前中後位置、混淆提示的條目都要用，所以進到定位訓練就拿；
     還沒拿到（或拿不到）之前，只指定重點章的那幾天先當作整部法規，答案裡不顯示章和位置。拿到時還在設定頁就重畫一次（題數才是換算之後的）。 */
  let lawsAsked = false;
  function ensureLaws() {
    if (lawsAsked || (state.laws && state.laws.length)) return;
    lawsAsked = true;
    U.getJson("/api/laws").then((d) => {
      state.laws = (d && d.laws) || [];
      scopeCache.clear();
      if ($("#drill-start") && /^#\/?drill(\?|$)/.test(location.hash)) viewDrill();     // 還在設定頁：重畫一次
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

  /* ───── 這一條在紙本法例夾的哪裡 ─────
     法例的目錄資料裡，每一條有條目（tp）和在正文區塊的起點（b），每一個編、章標題也有起點：排在這一條前面最近的那個「章」就是它所在的章。 */
  const lawMeta = (id) => (state.laws || []).find((l) => l.id === id) || null;
  const tpOf = (a) => String((a && a.tp) || "").replace(/^[（(]|[）)]$/g, "").trim();
  function artMeta(meta, k) {
    k = String(k);
    return meta ? meta.arts.find((a) => String(a.n) + (a.suf ? "-" + a.suf : "") === k) || meta.arts.find((a) => String(a.n) === k) || null : null;   // 附加字母的條：n=30、suf="A" → "30-A"
  }
  const isChap = (h) => h.lv === 2 && /^第.+章$/.test(h.x);
  function whereis(lawId, k) {                                     // { meta, art, part, ch, pos }；拿不到法例結構時回傳 null
    const meta = lawMeta(lawId), art = artMeta(meta, k);
    if (!art) return null;
    const hs = meta.chaps.slice().sort((a, b) => a.b - b.b);
    const ch = hs.filter((h) => isChap(h) && h.b <= art.b).pop() || null;        // 表、附件底下的條目不算章
    const part = hs.filter((h) => h.lv === 1 && h.b <= art.b).pop() || null;
    const i = meta.arts.indexOf(art), t = meta.arts.length;
    return { meta, art, part, ch, pos: { i: i + 1, t, third: i / t < 1 / 3 ? "前" : i / t < 2 / 3 ? "中" : "後" } };
  }
  const chaptersOf = (meta) => (meta ? meta.chaps.filter(isChap).sort((a, b) => a.b - b.b) : []);
  /* 「第三編　服務之提供 › 第二章　年假」：法例分編或部分時，章的名稱要帶上上一層（行政程序法典每個部分都各有第一章） */
  function chapLabel(meta, h) {
    const parent = h.path && h.path.length > 1 ? meta.chaps.find((p) => p.lv === 1 && p.x === h.path[0]) : null;
    return (parent ? parent.x + (parent.tp ? "　" + parent.tp : "") + " › " : "") + h.x + (h.tp ? "　" + h.tp : "");
  }
  function placeHTML(lawId, keys) {                                // 答案最上面的一行：分夾 › 法規 › 章 › 條 › 在整部法規的位置
    const f = U.folderOf(lawId), w = whereis(lawId, keys[0]);
    const out = [f ? chip(f.mark + " " + f.name, "chip-folder f-" + f.id) : "", chip(lawTitle(lawId), "chip-law")];
    if (!w) return out.join("") + chip(keys.map((k) => "第 " + k + " 條").join("、"));
    const chs = [];
    keys.forEach((k) => { const x = whereis(lawId, k); if (x && x.ch && !chs.includes(x.ch)) chs.push(x.ch); });
    chs.forEach((h) => out.push(chip(chapLabel(w.meta, h))));
    out.push(chip(keys.map((k) => "第 " + k + " 條").join("、") + (tpOf(w.art) ? "（" + tpOf(w.art) + "）" : ""), "chip-strong"));
    return out.join("") + `<span class="muted small drill-pos">在這部法規的第 ${w.pos.i}／${w.pos.t} 條，約${w.pos.third}三分之一</span>`;
  }

  /* ───── 易混淆的條號 ─────
     兩部法規裡講同一件事的條文，寫成 [甲, 條, 乙, 條]（條號可帶附加字母，如 30-A）。翻開答案時提示「容易跟哪一部第幾條混淆」，可以點過去比對。
     每一組都對過公報原文：多數兩邊的條目相同（人員通則多處仿照公職通則），其餘是逐對讀過條文、確認講同一件事才列入；
     條號、條目和公報的狀態標示由 tools/verify_confuse.py 逐組核對 content/laws.json。兩邊講的是同一件事，但條號、機關名稱和數字未必相同。 */
  const CONFUSE = [
    // 《人員通則》↔《公職通則》：入職要件、專職、個人檔案、年資
    ["utm-staff", "7", "csstatute", "10"], ["utm-staff", "63", "csstatute", "17"], ["utm-staff", "64", "csstatute", "30-A"], ["utm-staff", "66", "csstatute", "8"], ["utm-staff", "67", "csstatute", "158"],
    // 年假、缺勤、病假、無薪假
    ["utm-staff", "72", "csstatute", "80"], ["utm-staff", "74", "csstatute", "84"], ["utm-staff", "76", "csstatute", "89"], ["utm-staff", "77", "csstatute", "90"],
    ["utm-staff", "78", "csstatute", "91"], ["utm-staff", "79", "csstatute", "92"], ["utm-staff", "80", "csstatute", "93"], ["utm-staff", "81", "csstatute", "94"],
    ["utm-staff", "83", "csstatute", "96"], ["utm-staff", "84", "csstatute", "97"], ["utm-staff", "85", "csstatute", "98"], ["utm-staff", "86", "csstatute", "100"],
    ["utm-staff", "87", "csstatute", "104"], ["utm-staff", "88", "csstatute", "105"], ["utm-staff", "89", "csstatute", "106"], ["utm-staff", "90", "csstatute", "108"],
    ["utm-staff", "91", "csstatute", "109"], ["utm-staff", "92", "csstatute", "134"], ["utm-staff", "94", "csstatute", "133"], ["utm-staff", "96", "csstatute", "139"], ["utm-staff", "97", "csstatute", "137"],
    // 津貼、遺體運送
    ["utm-staff", "126", "csstatute", "213"], ["utm-staff", "127", "csstatute", "214"], ["utm-staff", "128", "csstatute", "245"], ["utm-staff", "129", "csstatute", "249"],
    ["utm-staff", "130", "csstatute", "252"], ["utm-staff", "131", "csstatute", "253"],
    // 紀律責任、處分、紀律程序（公職通則有 5 種處分，通則只有 3 種）
    ["utm-staff", "147", "csstatute", "280"], ["utm-staff", "148", "csstatute", "281"], ["utm-staff", "149", "csstatute", "291"], ["utm-staff", "150", "csstatute", "282"],
    ["utm-staff", "151", "csstatute", "283"], ["utm-staff", "152", "csstatute", "284"], ["utm-staff", "153", "csstatute", "286"], ["utm-staff", "154", "csstatute", "300"],
    ["utm-staff", "155", "csstatute", "301"], ["utm-staff", "156", "csstatute", "302"], ["utm-staff", "159", "csstatute", "316"], ["utm-staff", "160", "csstatute", "325"],
    ["utm-staff", "161", "csstatute", "289"], ["utm-staff", "162", "csstatute", "293"], ["utm-staff", "163", "csstatute", "294"], ["utm-staff", "164", "csstatute", "295"],
    ["utm-staff", "166", "csstatute", "326"], ["utm-staff", "167", "csstatute", "327"], ["utm-staff", "168", "csstatute", "328"], ["utm-staff", "169", "csstatute", "329"],
    ["utm-staff", "170", "csstatute", "330"], ["utm-staff", "171", "csstatute", "331"], ["utm-staff", "172", "csstatute", "332"], ["utm-staff", "173", "csstatute", "333"],
    ["utm-staff", "174", "csstatute", "334"], ["utm-staff", "175", "csstatute", "335"], ["utm-staff", "176", "csstatute", "336"], ["utm-staff", "177", "csstatute", "337"],
    ["utm-staff", "178", "csstatute", "338"], ["utm-staff", "179", "csstatute", "339"], ["utm-staff", "180", "csstatute", "357"], ["utm-staff", "181", "csstatute", "358"],
    // 聲明異議 → 上訴：通則（開考的名單）、行政程序法典、公共採購法各有一套期限，單位也不同（課程「易混淆與交會點」第六節）
    ["utm-staff", "31", "cpa", "149"], ["utm-staff", "31", "proc-law", "136"], ["utm-staff", "32", "cpa", "155"], ["utm-staff", "32", "proc-law", "137"],
    ["cpa", "157", "proc-law", "139"],
    // 迴避的親等：通則（典試委員會）、法典、採購法三部的規定不同；典試委員會的組成由章程授權（同上第二、三節）
    ["utm-staff", "26", "cpa", "46"], ["utm-staff", "26", "cpa", "50"], ["utm-staff", "26", "proc-law", "11"], ["utm-staff", "26", "utm-charter", "21"],
    ["utm-charter", "11", "cpa", "46"], ["utm-charter", "11", "cpa", "50"],
    // 合議機關：典試委員會在遵守法典關於合議機關的規定下開會（法典第 16 至 30 條）
    ["utm-staff", "27", "cpa", "16–30"],
    // 《公共採購法》↔《施行細則》（細則把法律同一件事寫細）↔《行政程序法典》
    ["proc-law", "11", "proc-reg", "12"], ["proc-law", "15", "proc-reg", "9"], ["proc-law", "56", "proc-reg", "14"], ["proc-law", "56", "proc-reg", "31"],
    ["proc-law", "58", "proc-reg", "4"], ["proc-law", "69", "proc-reg", "23"], ["proc-law", "82", "proc-reg", "33"], ["proc-law", "87", "proc-reg", "43"],
    ["proc-law", "88", "proc-reg", "49"], ["proc-law", "90", "proc-reg", "48"], ["proc-law", "144", "proc-reg", "67"], ["proc-law", "145", "proc-reg", "65"],
    ["proc-law", "143", "cpa", "75"], ["proc-law", "67", "cpa", "63"], ["cpa", "169", "proc-law", "25"], ["cpa", "169", "proc-reg", "49"],
    // 大學的三層規範：誰核准、誰決定（課程「易混淆與交會點」第一、四節）
    ["utm-law", "9", "utm-charter", "21"], ["utm-law", "12", "utm-staff", "3"], ["utm-staff", "223", "utm-charter", "16"], ["utm-staff", "224", "utm-charter", "16"],
    // 《高等教育制度》↔《大學法律制度》：前者是所有高等院校的，後者是澳旅大專屬的；自主權、章程、機關、人員、收入兩邊都有
    ["helaw", "6", "utm-law", "2"], ["helaw", "7", "utm-law", "7"], ["helaw", "8", "utm-law", "7"], ["helaw", "9", "utm-law", "7"], ["helaw", "10", "utm-law", "8"],
    ["helaw", "11", "utm-law", "8"], ["helaw", "12", "utm-law", "6"], ["helaw", "13", "utm-law", "12"], ["helaw", "36", "utm-law", "10"],
    // 《職程制度》↔ 通則：開考、入職要件、職務主管和秘書
    ["career", "10", "utm-staff", "9"], ["career", "8", "utm-staff", "13"], ["career", "9", "utm-staff", "14"], ["career", "51", "utm-staff", "191"], ["career", "52", "utm-staff", "192"]
  ];
  const confMap = new Map();                                       // "法規|條" → [{ law, art }]
  const addConf = (a, x, b, y) => { const k = a + "|" + x; if (!confMap.has(k)) confMap.set(k, []); confMap.get(k).push({ law: b, art: y }); };
  CONFUSE.forEach(([a, x, b, y]) => { addConf(a, x, b, y); addConf(b, y, a, x); });
  const confusions = (c) => cardKeys(c).flatMap((k) => confMap.get(c.law + "|" + k) || [])
    .filter((o, i, arr) => arr.findIndex((p) => p.law === o.law && p.art === o.art) === i).slice(0, 4);
  /* 翻開答案時的一行小字：容易跟哪一部第幾條混淆（可點過去比對），以及自己在快篩曾經選錯哪一部 */
  function confuseHTML(c) {
    const cs = confusions(c), row = missMap()[QID + missId(c)];
    const mine = row && row.wrong ? Object.keys(row.wrong).sort((a, b) => row.wrong[b] - row.wrong[a]).map((l) => "《" + esc(lawTitle(l)) + "》" + (row.wrong[l] > 1 ? " ×" + row.wrong[l] : "")).join("、") : "";
    if (!cs.length && !mine) return "";
    const list = cs.map((o) => { const a = whereis(o.law, o.art); return `<a href="#law/${esc(o.law)}?a=${encodeURIComponent(o.art.split(/[–-]/)[0])}" target="_blank" rel="noopener" title="另開分頁看這一條，比對兩邊的寫法">${esc(lawTitle(o.law))} 第 ${esc(o.art)} 條</a>${a && tpOf(a.art) ? `<span class="muted">（${esc(tpOf(a.art))}）</span>` : ""}`; }).join("、");
    return `<p class="drill-confuse">${cs.length ? `<strong>⚠ 容易混淆</strong> ${list}<span class="muted">　兩邊講的是同一件事，條號和細節未必相同</span>` : ""}${cs.length && mine ? "<br>" : ""}${mine ? `<strong>你的紀錄</strong> <span class="muted">快篩時曾選錯：</span>${mine}` : ""}</p>`;
  }

  /* ───── 常錯紀錄 ─────
     同一個表（localStorage）裡有兩種紀錄：翻條號的（「法規|條」）和快篩的（「L|法規|條」，另外記下選了哪一部）。
     答錯或逾時記一次；之後連對兩次就移出。 */
  const missMap = () => LS.get(K_MISS, {}) || {};
  const missId = (c) => c.law + "|" + cardKeys(c)[0];
  function markMiss(c, ok, quick, picked) {
    const m = missMap(), id = (quick ? QID : "") + missId(c);
    let row = m[id];
    if (!row) { if (ok) return; row = m[id] = { m: 1, h: 0, s: 0, t: Date.now(), q: c.q, ref: c.ref }; if (quick) row.wrong = {}; }
    else if (ok) { row.h += 1; row.s = (row.s || 0) + 1; if (row.s >= 2) { delete m[id]; LS.set(K_MISS, m); return; } }      // 之後連對兩次就移出常錯表
    else { row.m += 1; row.s = 0; row.t = Date.now(); row.q = c.q; row.ref = c.ref; }
    if (!ok && picked) { row.wrong = row.wrong || {}; row.wrong[picked] = (row.wrong[picked] || 0) + 1; }
    LS.set(K_MISS, m);
  }
  /* 條號的算法改過之後（款項、別的法規不再算進去，沒有條號的題卡不抽），舊紀錄裡對不上現在任何題卡的條號就不要了 */
  function missList(quick) {
    const m = missMap(), base = state.cards.filter(drillable);
    const ids = new Set(base.map(missId)), qids = new Set(base.map((c) => QID + missId(c)));
    const stale = Object.keys(m).filter((k) => !(k.startsWith(QID) ? qids.has(k) : ids.has(k)));
    if (stale.length) { stale.forEach((k) => delete m[k]); LS.set(K_MISS, m); }
    return Object.keys(m).filter((k) => m[k].m > 0 && k.startsWith(QID) === !!quick)
      .map((k) => { const p = k.split("|"), o = k.startsWith(QID) ? 1 : 0; return Object.assign({ id: k, law: p[o], art: p[o + 1] }, m[k]); })
      .sort((a, b) => b.m - a.m || (a.h / (a.h + a.m)) - (b.h / (b.h + b.m)) || b.t - a.t);   // 錯得多的排前；同樣多次就準確率低的排前
  }
  const missCard = (x) => ({ id: "__miss__" + x.id, law: x.law, ref: x.art });   // 常錯表的一行當成一張題卡來對範圍

  /* 題池：有條號的題卡 ∩ 天數範圍。「只練常錯」另外只要常錯的條號（快篩：常選錯法規的題），不受法規和題型篩選限制 */
  function pool(onlyMiss) {
    if (onlyMiss) {
      const ids = new Set(missList(ui.mode === "law").filter((x) => inDays(missCard(x))).map((x) => x.id.replace(/^\|/, "")));
      return state.cards.filter((c) => drillable(c) && ids.has(missId(c)));
    }
    return state.cards.filter((c) => drillable(c) && ui.laws.includes(c.law) && typeOk(c) && inDays(c));
  }

  /* ───── 設定頁 ───── */
  function setupHTML() {
    const cnt = (l) => state.cards.filter((c) => c.law === l && typeOk(c) && drillable(c) && inDays(c)).length;
    const tcnt = (t) => state.cards.filter((c) => ui.laws.includes(c.law) && cardType(c) === t && drillable(c) && inDays(c)).length;
    const quick = ui.mode === "law";
    const misses = missList(false), qMisses = missList(true);
    const missN = misses.filter((x) => inDays(missCard(x))).length, qMissN = qMisses.filter((x) => inDays(missCard(x))).length;
    const sel = new Set(ui.days), total = pool(false).length;
    const dayBtn = (n) => {
      const k = state.cards.filter((c) => ui.laws.includes(c.law) && typeOk(c) && drillable(c) && dayScope(n) && inScope(dayScope(n), c)).length;
      const on = sel.has(n), sc = dayScope(n);
      const tip = ((planDay(n) || {}).task || "") + "｜範圍：" + (sc ? scopeText([n]) : "這一天沒有法例條號") + (sc && !k ? "（現在沒有符合的題卡）" : "");
      return lawChip("D" + n + (k ? " " + k : ""), on, `data-day="${n}" aria-pressed="${on}"${k || on ? "" : " disabled"} title="${esc(tip)}"`);
    };
    const same = (days) => ui.days.length === days.length && ui.days.join() === days.slice().sort((a, b) => a - b).join();
    const qbtn = (label, days, tip, any) => lawChip(label, days.length ? same(days) : !!any && !ui.days.length, `data-days="${days.join(",")}" title="${esc(tip)}"${days.length || any ? "" : " disabled"}`);   // 沒選天數時只有「不限天數」算選中
    const today = todayNo(), last = allDays().length, here = today && today >= 1 && today <= last;
    const upto = today && today >= 1 ? range(1, Math.min(today, last)).filter((n) => dayScope(n)) : [];
    const done = Object.keys(LS.get(K.planDone, {}) || {}).map(Number).filter((n) => dayScope(n)).sort((a, b) => a - b);
    const stages = (state.plan && state.plan.stages) || [];
    const unmiss = (x) => `<button type="button" class="btn small" data-unmiss="${esc(x.id)}">移除</button>`;
    return `<section class="panel">
      <p class="drill-tip">${esc(TIP)}</p>
      <p><strong>練法</strong></p>
      <div class="chips" id="drill-mode">${lawChip("翻條號", !quick, 'data-mode="art" title="看到題目，在紙本法例裡翻到條文，填上條號"')}${lawChip("選法規（快篩）", quick, 'data-mode="law" title="不翻書：幾秒內點出這題該翻哪一部法規，再點出在哪一章"')}</div>
      ${quick ? `<p class="muted small">快篩練的是「選書」：先認出該翻哪一部（哪個顏色的分夾），再練翻頁。同一件事兩部法規都有規定時，以題卡所屬的法規為準，翻開答案會提示另一部。</p>
      <div class="chips" id="drill-qsec">${[[3, "3 秒"], [5, "5 秒（預設）"], [8, "8 秒"], [12, "12 秒"], [0, "不限時"]].map(([s, label]) => lawChip(label, ui.qsec === s, `data-qsec="${s}"`)).join("")}</div>
      <p class="row"><button type="button" class="chip-btn ${ui.qchap ? "is-on" : ""}" id="drill-qchap" aria-pressed="${ui.qchap}">選對法規後再選章節</button>
        <span class="muted small">選法和選章各自倒數；法規選錯或逾時就直接翻開答案。</span></p>` : ""}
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
      <p><strong>題數與順序${quick ? "" : "、限時"}</strong></p>
      <div class="chips" id="drill-n">${[[10, "10 題"], [20, "20 題"], [30, "30 題"], [50, "50 題"], [0, "全部"]].map(([n, label]) => lawChip(label, ui.n === n, `data-n="${n}"`)).join("")}</div>
      <div class="chips" id="drill-order">${lawChip("隨機抽", ui.order !== "art", 'data-order="random" title="每一題隨機"')}${lawChip("依條號由小到大", ui.order === "art", 'data-order="art" title="同一部法規裡，條號小的先出；適合把一章的條文從頭到尾翻一遍"')}</div>
      ${quick ? "" : `<div class="chips" id="drill-sec">${[[30, "30 秒"], [45, "45 秒（預設）"], [60, "60 秒"], [90, "90 秒"], [0, "不限時"]].map(([s, label]) => lawChip(label, ui.sec === s, `data-sec="${s}"`)).join("")}</div>
      <p class="row"><button type="button" class="chip-btn ${ui.showLaw ? "is-on" : ""}" id="drill-showlaw" aria-pressed="${ui.showLaw}">一開始就顯示所屬法規</button>
        <span class="muted small">預設隱藏出處：先自己判斷該翻哪一部，翻開答案才顯示法規和條號。</span></p>`}
      <p><button type="button" class="btn primary" id="drill-start">開始</button>
        <button type="button" class="btn" id="drill-start-miss" ${(quick ? qMissN : missN) ? "" : "disabled"}>${quick ? "只練常選錯法規的題（" + qMissN + "）" : "只練常錯條號（" + missN + "）"}</button>
        <span class="muted small">${quick ? "目標：5 秒內選出法規。時間到會自動翻開答案，並記一次錯。" : "目標：45 秒內翻到。時間到會自動翻開答案，並記一次錯。"}</span></p>
    </section>
    ${quick ? "" : `<section class="panel" id="drill-miss-panel">
      <h2>常錯條號 <span class="muted small">（答錯、逾時各記一次；之後連對兩次自動移出）</span></h2>
      ${misses.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>法規</th><th>條號</th><th>錯／答</th><th>準確率</th><th>最近錯的題目</th><th></th></tr></thead><tbody>
        ${misses.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(lawTitle(x.law))}</td><td><strong>第 ${esc(x.art)} 條</strong><br><span class="ref">${esc(x.ref || "")}</span></td><td>${x.m}／${x.m + x.h}</td><td>${Math.round((100 * x.h) / (x.h + x.m))}%</td><td class="small">${esc(x.q || "")}</td><td>${unmiss(x)}</td></tr>`).join("")}
      </tbody></table></div><p class="muted small">「只練常錯條號」會從這些條號抽題，不受上面法規和題型篩選限制；選了天數，就只抽那些天範圍內的。</p>` : `<p class="muted">還沒有紀錄。練習時填上你翻到的條號，答錯或逾時的就會出現在這裡。</p>`}</section>`}
    ${quick || qMisses.length ? `<section class="panel" id="drill-qmiss-panel">
      <h2>常選錯法規 <span class="muted small">（快篩：選錯、逾時各記一次；之後連對兩次自動移出）</span></h2>
      ${qMisses.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>題目</th><th>正確是</th><th>錯／答</th><th>你選了</th><th></th></tr></thead><tbody>
        ${qMisses.map((x, i) => `<tr><td>${i + 1}</td><td class="small">${esc(x.q || "")}</td><td><strong>${esc(lawTitle(x.law))}</strong> 第 ${esc(x.art)} 條<br><span class="ref">${esc(x.ref || "")}</span></td><td>${x.m}／${x.m + x.h}</td><td class="small">${Object.keys(x.wrong || {}).sort((a, b) => x.wrong[b] - x.wrong[a]).map((l) => esc(lawTitle(l)) + " ×" + x.wrong[l]).join("、") || "逾時"}</td><td>${unmiss(x)}</td></tr>`).join("")}
      </tbody></table></div><p class="muted small">快篩的「只練常錯」會從這些題抽，不受上面法規和題型篩選限制；選了天數，就只抽那些天範圍內的。</p>`
        : `<p class="muted">還沒有紀錄。快篩時選錯法規或逾時的題會出現在這裡，並記下你選了哪一部。</p>`}</section>` : ""}`;
  }
  function historyHTML() {
    const hist = (LS.get(K_HIST, []) || []).slice(-10).reverse();
    if (!hist.length) return "";
    return `<section class="panel"><h2>最近紀錄</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>日期</th><th>練法</th><th>範圍</th><th>題數</th><th>答對</th><th>章節</th><th>逾時</th><th>平均</th><th>最慢</th></tr></thead><tbody>
      ${hist.map((h) => `<tr><td>${esc(h.date)}</td><td>${esc(MODES[h.mode] || MODES.art)}</td><td>${esc(h.scope || "—")}</td><td>${h.n}</td><td>${h.hit == null ? "—" : h.hit + "／" + (h.hit + h.miss + (h.timeout || 0))}</td><td>${h.chap ? h.chap[0] + "／" + h.chap[1] : "—"}</td><td>${h.timeout == null ? "—" : h.timeout}</td><td>${h.avg} 秒</td><td>${h.max} 秒</td></tr>`).join("")}</tbody></table></div></section>`;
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
    const quick = ui.mode === "law";
    setTitle("定位訓練");
    view.innerHTML = `<section class="hero"><h1>定位訓練</h1><p class="muted">考場上的核心能力：看到題目，在紙本法例文本裡翻到條文。先自己判斷是哪部法規、第幾條。可以按路徑表的天數選範圍，複習某幾天讀過的條文。</p></section>
      ${setupHTML()}${historyHTML()}`;
    const setDays = (days) => { ui.days = Array.from(new Set(days)).filter((n) => dayScope(n)).sort((a, b) => a - b); saveUi(); viewDrill(); };
    const stageDays = (id) => { const s = (state.plan.stages.find((x) => x.id === id)); return s ? s.days.map((d) => d.d).filter((n) => dayScope(n)) : []; };
    view.querySelector("section.panel").addEventListener("click", (e) => {       // 設定這一節的按鈕（這一節每次重畫，不會重複掛上）：天數的快捷鍵、每一天、每一階段的全選
      const b = e.target.closest("[data-days],[data-day],[data-stage]"); if (!b || b.disabled) return;
      if (b.hasAttribute("data-days")) setDays(b.getAttribute("data-days").split(",").filter(Boolean).map(Number));
      else if (b.hasAttribute("data-day")) { const n = Number(b.getAttribute("data-day")); setDays(ui.days.includes(n) ? ui.days.filter((x) => x !== n) : ui.days.concat(n)); }
      else { const ds = stageDays(b.getAttribute("data-stage")); setDays(ds.every((n) => ui.days.includes(n)) ? ui.days.filter((n) => !ds.includes(n)) : ui.days.concat(ds)); }
    });
    $("#drill-mode").addEventListener("click", (e) => { const b = e.target.closest("[data-mode]"); if (!b) return; ui.mode = b.getAttribute("data-mode"); saveUi(); viewDrill(); });
    if (quick) {
      $("#drill-qsec").addEventListener("click", (e) => { const b = e.target.closest("[data-qsec]"); if (!b) return; ui.qsec = Number(b.getAttribute("data-qsec")); saveUi(); viewDrill(); });
      $("#drill-qchap").addEventListener("click", (e) => { ui.qchap = !ui.qchap; saveUi(); e.currentTarget.classList.toggle("is-on", ui.qchap); e.currentTarget.setAttribute("aria-pressed", String(ui.qchap)); });
    }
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
    if (!quick) {
      $("#drill-sec").addEventListener("click", (e) => { const b = e.target.closest("[data-sec]"); if (!b) return; ui.sec = Number(b.getAttribute("data-sec")); saveUi(); viewDrill(); });
      $("#drill-showlaw").addEventListener("click", (e) => { ui.showLaw = !ui.showLaw; saveUi(); e.currentTarget.classList.toggle("is-on", ui.showLaw); e.currentTarget.setAttribute("aria-pressed", String(ui.showLaw)); });
    }
    $("#drill-start").addEventListener("click", () => startDrill(false));
    $("#drill-start-miss").addEventListener("click", () => startDrill(true));
    const unmiss = (e) => { const b = e.target.closest("[data-unmiss]"); if (!b) return; const m = missMap(); delete m[b.getAttribute("data-unmiss")]; LS.set(K_MISS, m); viewDrill(); toast("已移除"); };
    ["#drill-miss-panel", "#drill-qmiss-panel"].forEach((sel) => { const p = $(sel); if (p) p.addEventListener("click", unmiss); });
  }

  function startDrill(onlyMiss) {
    const p = pool(onlyMiss);
    if (!p.length) { toast(onlyMiss ? ui.mode === "law" ? "沒有常選錯法規的題" : "沒有符合的常錯條號" : ui.days.length ? "所選天數跟法規或題型的篩選沒有交集，調整一下再開始" : "先選至少一部法規和題型"); return; }
    const num = (c) => artNo(cardKeys(c)[0]);
    const queue = ui.order === "art" ? p.slice().sort((a, b) => SCOPE14.indexOf(a.law) - SCOPE14.indexOf(b.law) || num(a) - num(b) || a.id.localeCompare(b.id)) : U.shuffle(p.slice());
    const quick = ui.mode === "law";
    drill = { queue: queue.slice(0, ui.n || queue.length), i: 0, items: [], revealed: false, quick,
      scope: onlyMiss ? (quick ? "常選錯法規" : "常錯條號") + (ui.days.length ? "（" + dayLabel(ui.days) + "）" : "") : dayLabel(ui.days) };
    saveUi();
    if (quick) renderQuickQuestion(); else renderDrillQuestion();
  }
  /* 翻開答案時標出這張題卡屬於路徑表的哪幾天：有選天數就是所選的之中包含它的；沒選就只列範圍是具體條號的那幾天（最多 4 個） */
  function daysForCard(c) {
    const all = allDays().filter((n) => { const sc = dayScope(n); return sc && inScope(sc, c); });
    if (ui.days.length) return all.filter((n) => ui.days.includes(n));
    const precise = all.filter((n) => { const sc = dayScope(n); return !sc.all && Object.values(sc.laws).some(Array.isArray); });
    return (precise.length ? precise : all).slice(0, 4);
  }
  /* 答案：在哪裡（分夾、法規、章、條、位置）→ 題卡的答案和原文 → 容易混淆的條號 → 路徑表的標籤和連結 */
  function answerHTML(c) {
    const keys = cardKeys(c), law = LAW[c.law] || {};
    const href = law.doc ? "#doc/" + law.doc : "#law/" + c.law + "?a=" + encodeURIComponent(keys[0]);
    const ds = daysForCard(c).map((n) => `<a class="chip chip-link" href="#plan?d=${n}" title="到路徑表看這一天的任務和範圍">D${n}</a>`).join("");
    return `<p class="drill-place">${placeHTML(c.law, keys)}</p>
      <p class="drill-ref">${esc(c.ref)}</p><p>${esc(c.a)}</p>${c.quote ? `<p class="quote">“${esc(c.quote)}”</p>` : ""}
      ${confuseHTML(c)}
      <p class="drill-src">${chip(lawTitle(c.law), "chip-law")}${chip(c.cat)} ${ds ? `<span class="muted small">路徑表</span>${ds}` : ""} <a href="${esc(href)}" target="_blank" rel="noopener">${law.doc ? "另開分頁看速查地圖" : "另開分頁看法例原文"} ↗</a>${law.doc ? ` <a href="#law/${esc(c.law)}?a=${encodeURIComponent(keys[0])}" target="_blank" rel="noopener">原文第 ${esc(keys[0])} 條 ↗</a>` : ""}</p>`;
  }

  /* ───── 逐題（翻條號） ───── */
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
      const keys = cardKeys(c), typed = parseArt(input.value);
      const r = timeout ? "timeout" : typed ? (keys.includes(typed) ? "hit" : "miss") : "";      // 題卡提到的任何一條都算對
      const item = { id: c.id, t: sec, r, typed };
      drill.items.push(item);
      el.textContent = sec.toFixed(1) + " 秒";
      el.classList.toggle("is-low", timeout);
      $("#drill-a").innerHTML = answerHTML(c);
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

  /* ───── 逐題（快篩） ─────
     兩步各自倒數：先點法規（逾時或選錯就直接翻開答案）；選對了再點這一條在哪一章（可以跳過）。 */
  function renderQuickQuestion() {
    if (!drill) return;
    if (drill.i >= drill.queue.length) { renderDrillSummary(); return; }
    const c = drill.queue[drill.i];
    const limit = Number(ui.qsec) || 0;
    drill.revealed = false;
    setTitle("定位訓練 · 快篩");
    const opts = ui.laws.slice().sort((a, b) => SCOPE14.indexOf(a) - SCOPE14.indexOf(b));
    view.innerHTML = `
      <section class="hero"><h1>定位訓練 · 選法規（快篩）</h1><p class="muted">第 ${drill.i + 1}／${drill.queue.length} 題 ${chip(cardType(c))}${drill.scope !== "不限天數" ? chip(drill.scope, "chip-law") : ""}</p></section>
      <div class="bar big"><i style="width:${Math.round((drill.i / drill.queue.length) * 100)}%"></i></div>
      <section class="panel drill">
        <p class="drill-timer" id="drill-t">${limit ? limit + " 秒" : "不限時"}</p>
        <p class="drill-q">${esc(drillQ(c, true))}</p>
        <p class="muted small" id="drill-step">不翻書${limit ? "，" + limit + " 秒內" : ""}點出這題該翻哪一部法規</p>
        <div class="chips drill-pick" id="drill-pick-laws">${opts.map((l) => { const f = U.folderOf(l); return `<button type="button" class="chip-btn${f ? " f-" + f.id : ""}" data-pick-law="${esc(l)}">${f ? f.mark + " " : ""}${esc(lawTitle(l))}</button>`; }).join("")}</div>
        <p class="drill-verdict" id="drill-v" hidden></p>
        <div id="drill-chap" hidden></div>
        <div class="drill-a" id="drill-a" hidden></div>
        <p class="drill-acts">
          <button type="button" class="btn primary" id="drill-next" hidden>${drill.i + 1 >= drill.queue.length ? "看結果" : "下一題"}</button>
          <button type="button" class="btn" id="drill-quit">中止</button>
        </p>
      </section>`;
    const t0 = performance.now();
    const el = $("#drill-t"), v = $("#drill-v");
    let stage = "law", start = t0, asked = false, pick = { law: "", chap: "", chapOk: false }, tLaw = 0;
    clearInterval(tick);
    const left = () => limit - (performance.now() - start) / 1000;
    const paint = () => { const s = Math.max(0, Math.ceil(left())); el.textContent = s + " 秒"; el.classList.toggle("is-low", s <= Math.min(10, limit / 3)); };
    if (limit) { paint(); tick = setInterval(() => { if (!drill || drill.revealed) return; if (left() <= 0) { if (stage === "law") pickLaw(""); else pickChap(""); } else paint(); }, 100); }
    const say = (cls, text) => { v.hidden = false; v.className = "drill-verdict " + cls; v.textContent = text; };
    const mark = (sel, val, okVal) => $$(sel + " .chip-btn").forEach((b) => { b.disabled = true; if (b.getAttribute(val) === okVal) b.classList.add("is-right"); });

    function pickLaw(l) {
      if (stage !== "law") return;
      pick.law = l;
      tLaw = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
      const right = l === c.law, w = whereis(c.law, cardKeys(c)[0]);
      mark("#drill-pick-laws", "data-pick-law", c.law);
      if (l && !right) $$("#drill-pick-laws .chip-btn").find((b) => b.getAttribute("data-pick-law") === l).classList.add("is-wrong");
      $("#drill-step").textContent = "";
      say(right ? "is-ok" : "is-no", right ? "✓ 選對了：" + lawTitle(c.law) : l ? "✗ 你選了" + lawTitle(l) + "，正確是" + lawTitle(c.law) : "⏰ 時間到，正確是" + lawTitle(c.law));
      if (!right || !ui.qchap || !w || !w.ch) { reveal(); return; }
      stage = "chap"; start = performance.now(); asked = true;
      $("#drill-step").textContent = "再選章節：" + (limit ? limit + " 秒內" : "") + "點出這一條在哪一章（不確定可以跳過）";
      const box = $("#drill-chap");
      box.hidden = false;
      box.innerHTML = `<div class="chips drill-pick" id="drill-pick-chaps">${chaptersOf(w.meta).map((h) => `<button type="button" class="chip-btn" data-pick-chap="${h.b}">${esc(chapLabel(w.meta, h))}</button>`).join("")}<button type="button" class="chip-btn" data-pick-chap="skip">不確定，跳過</button></div>`;
      if (limit) paint();
    }
    function pickChap(x) {
      if (stage !== "chap") return;
      const w = whereis(c.law, cardKeys(c)[0]), right = String(w.ch.b) === x;
      pick.chap = x; pick.chapOk = right;
      mark("#drill-pick-chaps", "data-pick-chap", String(w.ch.b));
      if (x !== "skip" && !right) $$("#drill-pick-chaps .chip-btn").find((b) => b.getAttribute("data-pick-chap") === x).classList.add("is-wrong");
      v.textContent += "　" + (right ? "✓ 章節也對：" + chapLabel(w.meta, w.ch)
        : x === "skip" ? "章節：沒有選，正確是 " + chapLabel(w.meta, w.ch)
        : x ? "✗ 章節選錯了，正確是 " + chapLabel(w.meta, w.ch)
        : "⏰ 章節時間到，正確是 " + chapLabel(w.meta, w.ch));
      reveal();
    }
    function reveal() {
      if (!drill || drill.revealed) return;
      drill.revealed = true;
      clearInterval(tick); stage = "done";
      const r = !pick.law ? "timeout" : pick.law === c.law ? "hit" : "miss";
      const item = { id: c.id, t: tLaw, r, law: pick.law, c: !asked ? "" : !pick.chap ? "timeout" : pick.chap === "skip" ? "skip" : pick.chapOk ? "hit" : "miss" };
      drill.items.push(item);
      markMiss(c, r === "hit", true, pick.law);
      el.textContent = tLaw.toFixed(1) + " 秒";
      el.classList.toggle("is-low", r !== "hit");
      $("#drill-a").innerHTML = answerHTML(c);
      $("#drill-a").hidden = false;
      const nx = $("#drill-next"); nx.hidden = false; nx.focus();
    }
    $("#drill-pick-laws").addEventListener("click", (e) => { const b = e.target.closest("[data-pick-law]"); if (b && !b.disabled) pickLaw(b.getAttribute("data-pick-law")); });
    $("#drill-chap").addEventListener("click", (e) => { const b = e.target.closest("[data-pick-chap]"); if (b && !b.disabled) pickChap(b.getAttribute("data-pick-chap")); });
    $("#drill-next").addEventListener("click", () => { if (!drill) return; drill.i += 1; renderQuickQuestion(); });
    $("#drill-quit").addEventListener("click", viewDrill);
  }

  /* ───── 結果 ───── */
  function renderDrillSummary() {
    clearInterval(tick);
    const items = (drill && drill.items) || [], quick = !!(drill && drill.quick);
    const scope = (drill && drill.scope) || "不限天數";
    const card = (id) => state.cards.find((k) => k.id === id) || {};
    const times = items.map((x) => x.t);
    const avg = times.length ? Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 10) / 10 : 0;
    const max = times.length ? Math.max.apply(null, times) : 0;
    const hit = items.filter((x) => x.r === "hit").length, miss = items.filter((x) => x.r === "miss").length, to = items.filter((x) => x.r === "timeout").length;
    const judged = hit + miss + to, skipped = items.length - judged;
    const cJudged = items.filter((x) => ["hit", "miss", "timeout"].includes(x.c)), cHit = cJudged.filter((x) => x.c === "hit").length;
    const hist = LS.get(K_HIST, []) || [];
    if (items.length) {
      const now = new Date(), pad = (n) => String(n).padStart(2, "0");
      const laws = Array.from(new Set(items.map((x) => card(x.id).law).filter(Boolean))).map(lawTitle).join("、");
      hist.push({ date: now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()),
        mode: quick ? "law" : "art", laws, scope, n: items.length, avg, max, hit, miss, timeout: to, chap: quick ? [cHit, cJudged.length] : undefined });
      LS.set(K_HIST, hist.slice(-30));
    }
    const wrong = items.filter((x) => x.r === "miss" || x.r === "timeout");
    const verdict = !judged ? (quick ? "這一組沒有判定法規" : "這一組沒有判定條號") : quick ? (hit / judged >= 0.9 ? "選書達標" : "選書還要練")
      : to || avg > 45 ? "未達標，繼續練" : hit / judged >= 0.9 ? "達標" : "平均達標，條號還要練";
    const tile = (strong, label) => `<div class="tile"><strong>${strong}</strong><span>${label}</span></div>`;
    setTitle("定位訓練 · 結果");
    view.innerHTML = `
      <section class="hero"><h1>定位訓練 · 結果</h1></section>
      <section class="panel">
        <p class="muted small">練法：${quick ? "選法規（快篩）" : "翻條號"}　範圍：${esc(scope)}</p>
        <div class="tiles small">
          ${quick ? tile(judged ? hit + "／" + judged : "—", "法規選對") + tile(cJudged.length ? cHit + "／" + cJudged.length : "—", "章節選對") : tile(judged ? hit + "／" + judged : "—", "條號翻對")}
          ${tile(to, "逾時")}${tile(avg, "秒（平均" + (quick ? "選法規" : "") + "）")}${tile(max, "秒（最慢）")}${tile(esc(verdict), "對照目標")}
        </div>
        ${skipped ? `<p class="muted small">有 ${skipped} 題沒有判定條號（留空也沒有按「翻對了／翻錯了」），只計了時間。</p>` : ""}
        ${wrong.length ? `<h2>選錯或逾時的 ${wrong.length} 題</h2><ol class="tight">${wrong.map((x) => { const c = card(x.id); return `<li>${esc(c.q || x.id)}<br><span class="drill-fix">${x.r === "timeout" ? "逾時" : quick ? "你選了" + esc(lawTitle(x.law)) : "你翻到第 " + esc(x.typed || "") + " 條"} → 正確是 <strong>${esc(quick ? lawTitle(c.law) + " " + (c.ref || "") : c.ref || "")}</strong>${quick && x.c === "miss" ? "（章節也選錯）" : quick && x.c === "timeout" ? "（章節逾時）" : ""}</span></li>`; }).join("")}</ol>` : ""}
        <p><button type="button" class="btn primary" id="drill-again">再來一組</button> <button type="button" class="btn" id="drill-back">返回設定</button></p>
      </section>
      ${historyHTML()}`;
    drill = null;
    $("#drill-again").addEventListener("click", () => startDrill(false));
    $("#drill-back").addEventListener("click", viewDrill);
  }

  U.drill = { refArts, dayScope, inScope, daysForCard, whereis, confusions, items: () => (drill && drill.items) || [], current: () => (drill && drill.queue[drill.i]) || null };   // 給瀏覽器檢查核對範圍換算、位置、混淆提示和每一題的判定
  U.routes.drill = () => viewDrill();
})();
