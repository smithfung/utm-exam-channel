// browser_check.mjs — 用無頭 Chrome ＋ DevTools 協議把網站每個分頁走一遍（本機版或 GitHub Pages 的靜態版）。
// 用法：node tools/browser_check.mjs <Chrome 的路徑> [網址前綴] [只跑這些名稱（逗號）]
//   例：node tools/browser_check.mjs "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
//       node tools/browser_check.mjs "<Chrome>" https://smithfung.github.io/utm-exam-channel
// 每個情境印出一行 JSON，並記錄主控台錯誤、未處理的例外和失敗的請求（≥400）。
// 有任何一項時以 1 結束：探測式出錯、#view 裡出現非預期的錯誤、有不預期的失敗請求、手機寬度出現橫向溢出、圖片載入失敗。
// 拋棄式 profile，不動到你自己的瀏覽器資料。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [chrome, B = "http://127.0.0.1:8799"] = process.argv.slice(2);
const only = process.argv[4] ? process.argv[4].split(",") : null;
if (!chrome) { console.error("用法：node tools/browser_check.mjs <Chrome 的路徑> [網址前綴] [名稱,名稱]"); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCROLL = "for (let i = 0; i < 40; i++) { const y = window.scrollY; await new Promise((r) => setTimeout(r, 120)); if (y === window.scrollY) break; }";
const HELPERS = `const q = (s) => Array.from(document.querySelectorAll(s)); const t = (s) => (document.querySelector(s) || {}).textContent || ""; const cs = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).display : null; };
const picked = () => q('#view .chip-btn.is-on[data-day]').map((b) => b.getAttribute('data-day')).join(',');          // 定位訓練選了哪些天
const lawCount = (name) => Number(((q('#drill-laws .chip-btn').find((b) => b.textContent.startsWith(name)) || { textContent: "" }).textContent.match(/(\\d+)$/) || [])[1]);   // 定位訓練某部法規的題數
const imgs = (s) => q(s).map((i) => (i.complete && i.naturalWidth > 0 ? "ok" : "bad:" + i.getAttribute("src")));
const base = () => ({ hash: location.hash.replace(/^#\\/?/, "#"), err: (document.querySelector("#view .error") || {}).textContent || null, static: !!(window.UTM && window.UTM.static) });`;
const TYPE_CHECK = `(() => { const x = document.querySelector("#es-text"); x.value = "建議書\\n事由：關於採購文具的建議\\n受文者：行政及財政輔助處處長　閣下\\n\\n財政負擔：由部門費用支付。\\n\\n敬請　閣下批示。\\n\\n申請人　陳大文\\n謹上\\n二零二六年十二月十四日\\n編號：006/UTM-ADJ/2026"; x.dispatchEvent(new Event("input")); document.querySelector("#es-check").click(); })()`;
const PHONE = { w: 390, h: 760, overflow: "docW: document.documentElement.scrollWidth, winW: innerWidth" };
// expect：要成立才算過關的欄位（值完全相等）；errOk：這個情境預期會出現的錯誤（空白分隔的關鍵詞）
const S = [
  { name: "home", url: "/#home", ready: "#exam-date", expect: { tiles: 6 }, probe: "tiles: q('.tile strong').length" },
  { name: "docs", url: "/#docs", ready: ".doc-card", expect: { cards: 26 }, probe: "cards: q('.doc-card').length" },
  { name: "doc-staff", url: "/#doc/utm-staff", ready: "#doc-body table", expect: { mapRows: 122 }, probe: "mapRows: q('#doc-body table tbody tr').length, readBtn: cs('#read-btn')" },
  // 公文骨架（```doc 區塊）：編號在事由同一行的右邊（法令附件三圖二），靠右、置中的部件按位置排，原文的全形空格仍在；官方表格的圖樣載入
  { name: "doc-writing", url: "/#doc/writing-formats", ready: "#doc-body img", wait: 1500, expect: { imgsOk: 4, rows: 27, lr: "編號：XXX/XXX/2026", centre: "建議書", kept: true, noOld: true },
    probe: "imgs: imgs('#doc-body img'), imgsOk: imgs('#doc-body img').filter((x) => x === 'ok').length, rows: q('#doc-body .language-doc > .doc-row').length, lr: (document.querySelector('#doc-body .language-doc .doc-lr .doc-rt') || {}).textContent, centre: (document.querySelector('#doc-body .language-doc .doc-ct') || {}).textContent, kept: q('#doc-body .language-doc .doc-lr').every((r) => /[\\u3000]{4,}/.test(r.textContent)), noOld: !/編號在右上|與版頭同一區/.test(t('#doc-body'))" },
  { name: "doc-models", url: "/#doc/writing-models", ready: "#doc-body .language-doc .doc-lr", wait: 1200, expect: { blocks: 4, lr: 2, right: "編號：XXX/XXX/2026", rightFirst: "事由：關於在橫琴校區設置考試試場的建議" },
    probe: "blocks: q('#doc-body .language-doc').length, lr: q('#doc-body .language-doc .doc-lr').length, right: (document.querySelector('#doc-body .language-doc .doc-lr .doc-rt') || {}).textContent, rightFirst: (document.querySelector('#doc-body .language-doc .doc-lr .doc-lt') || {}).textContent" },
  // 真實範文（課程 23 至 26）：公函頁的 doc 區塊裡，受文者框和署名靠右排、沒有誤排成置中的行；頁頂連到另外三篇
  { name: "doc-samples-letters", url: "/#doc/writing-samples-letters", ready: "#doc-body .language-doc", wait: 800, expect: { blocks: 6, right: 20, centre: 0, links: 3, h1: "真實範文：澳門公函 6 封" },
    probe: "blocks: q('#doc-body .language-doc').length, right: q('#doc-body .language-doc .doc-r').length, centre: q('#doc-body .language-doc .doc-c').length, links: q('#doc-body a[href^=\"#doc/writing-samples\"]').length, h1: t('.doc-head h1')" },
  { name: "doc-samples-notices", url: "/#doc/writing-samples-notices", ready: "#doc-body .language-doc", wait: 800, expect: { blocks: 5, tables: 5, h1: "真實範文：公告、通告與批示" },
    probe: "blocks: q('#doc-body .language-doc').length, tables: q('#doc-body table').length, h1: t('.doc-head h1')" },
  { name: "doc-samples-press", url: "/#doc/writing-samples-press", ready: "#doc-body .language-doc", wait: 800, expect: { blocks: 5, titles: 5, h1: "真實範文：新聞稿與宣傳文案" },
    probe: "blocks: q('#doc-body .language-doc').length, titles: q('#doc-body .language-doc .doc-p').filter((x) => x.textContent.startsWith('【標題】')).length, h1: t('.doc-head h1')" },
  { name: "doc-samples-upward", url: "/#doc/writing-samples-upward", ready: "#doc-body .language-doc", wait: 800, expect: { blocks: 1, centre: 3, links: 7 },
    probe: "blocks: q('#doc-body .language-doc').length, centre: q('#doc-body .language-doc .doc-c').length, links: q('#doc-body a[href^=\"#doc/writing-samples\"]').length" },
  // 練習作文的「真實範文」連結跟著文種走：預設（建議書）→ 課程 26；改選公函 → 課程 23；再改宣傳文案 → 課程 25
  { name: "essay-samples-link", url: "/#glossary", ready: "#es-samples",
    steps: ["(() => { const k = document.querySelector('#es-kind'); k.value = 'letter'; k.dispatchEvent(new Event('change', { bubbles: true })); })()", { wait: 200 }],
    expect: { href: "#doc/writing-samples-letters", text: "真實範文" }, probe: "href: document.querySelector('#es-samples').getAttribute('href'), text: t('#es-samples')",
    then: ["(() => { const k = document.querySelector('#es-kind'); k.value = 'promo'; k.dispatchEvent(new Event('change', { bubbles: true })); })()", { wait: 200 }],
    expect2: { href: "#doc/writing-samples-press" }, probe2: "href: document.querySelector('#es-samples').getAttribute('href')" },
  { name: "doc-exam-card", url: "/#doc/exam-card", ready: "#doc-body table", probe: "h1: t('.doc-head h1')" },
  { name: "doc-cross", url: "/#doc/cross", ready: "#doc-body" },
  { name: "plan", url: "/#plan", ready: ".day[data-d='1']", expect: { days: 38, tplPrint: "none", drillLinks: 29 }, probe: "days: q('.day').length, tpl: cs('details.tpl'), tplPrint: cs('.print-only'), drillLinks: q('.day-links a[href^=\"#drill?days=\"]').length" },
  { name: "cards", url: "/#cards", ready: "#card-list .card", expect: { cards: 700 }, probe: "cards: q('.card').length" },
  { name: "laws", url: "/#laws", ready: ".law-row", expect: { rows: 28 }, probe: "rows: q('.law-row').length, note: ((document.querySelector('#export-panel .exp-note') || {}).textContent || '').slice(0, 12), go: document.querySelector('#exp-go').disabled" },
  { name: "laws-search", url: "/#laws", ready: ".law-row", steps: ["(() => { const i = document.querySelector('#lib-q'); i.value = '輪值津貼'; document.querySelector('#lib-go').click(); })()"], wait: 2500, expect: { hits: 6 }, probe: "hits: q('#lib-hits a.hit').length" },
  { name: "laws-search2", url: "/#laws", ready: ".law-row", steps: ["(() => { const i = document.querySelector('#lib-q'); i.value = '年假 工作日'; document.querySelector('#lib-go').click(); })()"], wait: 3000, expect: { hits: 41 }, probe: "hits: q('#lib-hits a.hit').length" },
  { name: "laws-search-none", url: "/#laws", ready: ".law-row", steps: ["(() => { const i = document.querySelector('#lib-q'); i.value = 'zzzzqqqq不存在'; document.querySelector('#lib-go').click(); })()"], wait: 2000, expect: { hits: 0 }, probe: "hits: q('#lib-hits a.hit').length, box: t('#lib-hits').slice(0, 12)" },
  // 只在本機版跑（網站版的產生按鈕是停用的）：選「考場版」→ 全選 → 產生 → 結果區出現下載連結（已有相同檔案時幾乎即時；首次約 15 秒）
  { name: "laws-export-plain", url: "/#laws", ready: ".law-row", local: true,
    steps: ["(() => { const r = document.querySelector('#ver-exam'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); })()", { wait: 300 },
            "(() => { document.querySelectorAll('[data-pick]').forEach((x) => { x.checked = true; }); document.querySelector('#exp-go').click(); })()"],
    expect: { docxDisabled: true, docxUnchecked: false, pdfChecked: true }, probe: "docxDisabled: document.querySelector('#fmt-docx').disabled, docxUnchecked: document.querySelector('#fmt-docx').checked, pdfChecked: document.querySelector('#fmt-pdf').checked",
    then: ["for (let i = 0; i < 200 && !document.querySelector('#exp-result h3, #exp-result .error'); i++) await new Promise((r) => setTimeout(r, 400));", { wait: 500 }],
    expect2: { h3: "考場版已產生（只有法例原文）", link: true }, probe2: "h3: t('#exp-result h3'), link: /fmt=pdf/.test((document.querySelector('#exp-result a.btn.primary') || {}).href || ''), linkText: ((document.querySelector('#exp-result a.btn.primary') || {}).textContent || '').slice(0, 14), err: (document.querySelector('#exp-result .error') || {}).textContent || null" },
  // 考場版加頁碼：勾「頁底加頁碼」→ 產生 → 結果說明寫明頁底有頁碼
  { name: "laws-export-plain-pages", url: "/#laws", ready: ".law-row", local: true,
    steps: ["(() => { const r = document.querySelector('#ver-exam'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); })()", { wait: 300 },
            "(() => { const c = document.querySelector('#ver-pages'); c.checked = true; document.querySelectorAll('[data-pick]').forEach((x) => { x.checked = true; }); document.querySelector('#exp-go').click(); })()"],
    expect: { pagesEnabled: true, pagesChecked: true, docxDisabled: true }, probe: "pagesEnabled: !document.querySelector('#ver-pages').disabled, pagesChecked: document.querySelector('#ver-pages').checked, docxDisabled: document.querySelector('#fmt-docx').disabled",
    then: ["for (let i = 0; i < 200 && !document.querySelector('#exp-result h3, #exp-result .error'); i++) await new Promise((r) => setTimeout(r, 400));", { wait: 500 }],
    expect2: { h3: "考場版已產生（只有法例原文）", withPages: true }, probe2: "h3: t('#exp-result h3'), withPages: /頁底有頁碼/.test(t('#exp-result li')), err: (document.querySelector('#exp-result .error') || {}).textContent || null" },
  // 四色分夾的一鍵選取：按「紅夾」只勾 14.6、14.7、14.8；按「綠夾」只勾 14.11 至 14.14
  { name: "laws-export-groups", url: "/#laws", ready: ".law-row", local: true,
    steps: ["document.querySelector('[data-sel=\"red\"]').click()", { wait: 200 }],
    expect: { picked: "utm-law,utm-charter,utm-staff" }, probe: "picked: q('[data-pick]').filter((b) => b.checked).map((b) => b.getAttribute('data-pick')).join(',')",
    then: ["document.querySelector('[data-sel=\"green\"]').click()", { wait: 200 }],
    expect2: { picked: "csstatute,career,eval31,eval8" }, probe2: "picked: q('[data-pick]').filter((b) => b.checked).map((b) => b.getAttribute('data-pick')).join(',')" },
  // 切回溫習版：頁碼的選項停用並取消勾選
  { name: "laws-export-study-again", url: "/#laws", ready: ".law-row", local: true,
    steps: ["(() => { const r = document.querySelector('#ver-exam'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); const c = document.querySelector('#ver-pages'); c.checked = true; })()", { wait: 200 },
            "(() => { const r = document.querySelector('#ver-study'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); })()", { wait: 200 }],
    expect: { pagesDisabled: true, pagesUnchecked: false, docxEnabled: true }, probe: "pagesDisabled: document.querySelector('#ver-pages').disabled, pagesUnchecked: document.querySelector('#ver-pages').checked, docxEnabled: !document.querySelector('#fmt-docx').disabled" },
  { name: "law-staff", url: "/#law/utm-staff", ready: "#law-main .law-art", wait: 1200, expect: { arts: 236, imgsOk: 2 }, probe: "arts: q('#law-main .law-art').length, imgs: imgs('#law-main img.law-img'), imgsOk: imgs('#law-main img.law-img').filter((x) => x === 'ok').length" },
  { name: "law-csstatute", url: "/#law/csstatute", ready: "#law-main .law-art", wait: 1200, expect: { arts: 376, imgsOk: 3 }, probe: "arts: q('#law-main .law-art').length, imgsOk: imgs('#law-main img.law-img').filter((x) => x === 'ok').length" },
  { name: "law-constitution", url: "/#law/constitution", ready: "#law-main", wait: 800, expect: { arts: 190 }, probe: "arts: q('#law-main .law-art').length" },
  { name: "law-search", url: "/#law/utm-staff", ready: "#law-main .law-art", steps: ["(() => { const i = document.querySelector('#law-q'); i.value = '缺勤 合理'; document.querySelector('#law-search').click(); })()"], wait: 2000, expect: { hits: 50 }, probe: "hits: q('#law-hits a.hit').length" },
  { name: "law-search-all", url: "/#law/utm-staff", ready: "#law-main .law-art", steps: ["(() => { document.querySelector('#law-all').checked = true; const i = document.querySelector('#law-q'); i.value = '豁免'; document.querySelector('#law-search').click(); })()"], wait: 3500, expect: { hits: 21 }, probe: "hits: q('#law-hits a.hit').length" },
  { name: "law-jump", url: "/#law/cpa?a=79", ready: "#law-main .law-art", steps: ["(() => { const i = document.querySelector('#law-jump'); i.value = '79-E'; document.querySelector('#law-jump-go').click(); })()"], wait: 1200, probe: "target: (document.querySelector('#law-main .is-target') || {}).textContent.slice(0, 30)" },
  { name: "drill", url: "/#drill", ready: "#drill-start", steps: ["document.querySelector('#drill-start').click()"], wait: 1500, probe: "timer: t('.drill-timer')" },
  // 定位訓練按路徑表的天數抽題：從路徑表的「定位練習」帶 ?days=3 進來 → 只選了 D3（人員通則第 72–98 條，20 題）→ 開始 → 翻開答案：條號在範圍內，並有連回路徑表 D3 的標籤
  { name: "drill-days", url: "/#drill?days=3", ready: "#drill-start", wait: 1200, expect: { picked: "3", total: 20, scope: true, staff: 20, cpa: 0, url: "#drill" },
    probe: "picked: picked(), total: Number((t('#drill-scope').match(/符合的題卡\\s*(\\d+)/) || [])[1]), scope: /D3/.test(t('#drill-scope')) && /人員通則 第 72–98 條/.test(t('#drill-scope')), staff: lawCount('人員通則'), cpa: lawCount('行政程序法典'), url: location.hash",
    then: ["document.querySelector('#drill-start').click()", { wait: 700 }, "document.querySelector('#drill-reveal').click()", { wait: 300 }],
    expect2: { inScope: true, link: true, chip: "D3" },
    probe2: "inScope: (() => { const U = window.UTM, c = U.state.cards.find((x) => x.q === t('.drill-q')); return !!c && U.drill.inScope(U.drill.dayScope(3), c); })(), link: !!document.querySelector('.drill-src a[href=\"#plan?d=3\"]'), chip: (document.querySelector('.hero .chip-law') || {}).textContent || ''" },
  // 多選：D1＋D2（33＋6 題）→ 按第二階段的「全選」再加入 D20、D26、D27（其餘是公文、軟件、英語，沒有法例範圍）
  { name: "drill-days-multi", url: "/#drill", ready: "#drill-start", wait: 1000,
    steps: ["document.querySelector('#drill-day-quick [data-days=\"\"]').click()", { wait: 400 }, "document.querySelector('#drill-days-s1 [data-day=\"1\"]').click()", { wait: 400 }, "document.querySelector('#drill-days-s1 [data-day=\"2\"]').click()", { wait: 400 }],
    expect: { picked: "1,2", total: 39, scope: "D1–D2" }, probe: "picked: picked(), total: Number((t('#drill-scope').match(/符合的題卡\\s*(\\d+)/) || [])[1]), scope: (t('#drill-scope').match(/D[\\d、–D]+/) || [''])[0]",
    then: ["document.querySelector('[data-stage=\"s2\"]').click()", { wait: 400 }],
    expect2: { picked: "1,2,20,26,27" }, probe2: "picked: picked(), s2: q('#drill-days-s2 .chip-btn:disabled').map((b) => b.getAttribute('data-day')).join(',')" },
  // 依條號由小到大：D3 的前三題是第 72、72、73 條（隨機抽就不保證順序）
  { name: "drill-order", url: "/#drill?days=3", ready: "#drill-start", wait: 1200,
    steps: ["window.__arts = []; document.querySelector('#drill-order [data-order=\"art\"]').click()", { wait: 500 }, "document.querySelector('#drill-start').click()", { wait: 700 }].concat([0, 1, 2].flatMap((i) => [
      "(() => { const U = window.UTM, c = U.state.cards.find((x) => x.q === document.querySelector('.drill-q').textContent); window.__arts.push(U.drill.refArts(c.ref)[0]); document.querySelector('#drill-reveal').click(); })()", { wait: 300 }].concat(i < 2 ? ["document.querySelector('#drill-next').click()", { wait: 500 }] : []))),
    expect: { arts: "72,72,73", total: "20" }, probe: "arts: window.__arts.join(','), total: (t('.hero').match(/／(\\d+) 題/) || [])[1]" },
  // 只指定重點章的日子（D13 公共採購法第 3、4、6 章）：等到法例的編章結構載入之後，換算成第 18–93、98–120 條，55 題
  { name: "drill-chapter", url: "/#drill?days=13", ready: "#drill-days-s1 [data-day=\"13\"]", wait: 2500, expect: { chip: "D13 55", total: 55, scope: true, laws: 14 },
    probe: "chip: (q('#drill-days-s1 [data-day=\"13\"]')[0] || {}).textContent, total: Number((t('#drill-scope').match(/符合的題卡\\s*(\\d+)/) || [])[1]), scope: /公共採購法 第 3、4、6 章（第 18–93、98–120 條）/.test(t('#drill-scope')), laws: (window.UTM.state.laws || []).length" },
  // 選法規（快篩）：設定頁有快篩的限時和章節選項、練法提示，沒有翻條號的限時；開始後 14 部法規按四色分夾排成按鈕（紅 3、藍 3、綠 4、黃 4），題目看不出所屬法規
  { name: "drill-quick", url: "/#drill", ready: "#drill-scope, #drill-pick-laws", wait: 1200,
    steps: ["document.querySelector('#drill-day-quick [data-days=\"\"]').click()", { wait: 500 }, "(() => { const m = document.querySelector('#drill-mode [data-mode=\"law\"]'); if (m) m.click(); })()", { wait: 500 }],
    expect: { mode: "選法規（快篩）", qsec: "5 秒（預設）", qchap: true, sec: false, tip: true, qmiss: true, missDisabled: true, qbtn: "不限天數" },
    probe: "mode: (document.querySelector('#drill-mode .is-on') || {}).textContent, qsec: (document.querySelector('#drill-qsec .is-on') || {}).textContent, qchap: document.querySelector('#drill-qchap').classList.contains('is-on'), sec: !!document.querySelector('#drill-sec'), tip: /紙本法例夾/.test(t('.drill-tip')), qmiss: !!document.querySelector('#drill-qmiss-panel'), missDisabled: document.querySelector('#drill-start-miss').disabled, qbtn: (document.querySelector('#drill-day-quick .is-on') || {}).textContent",
    then: ["(() => { const b = document.querySelector('#drill-start'); if (b) b.click(); })()", { wait: 400 }],
    expect2: { n: 14, red: 3, blue: 3, green: 4, yellow: 4, h1: "定位訓練 · 選法規（快篩）", hidden: true, noOwn: true },
    probe2: "n: q('#drill-pick-laws .chip-btn').length, red: q('#drill-pick-laws .chip-btn.f-red').length, blue: q('#drill-pick-laws .chip-btn.f-blue').length, green: q('#drill-pick-laws .chip-btn.f-green').length, yellow: q('#drill-pick-laws .chip-btn.f-yellow').length, h1: t('.hero h1'), hidden: document.querySelector('#drill-a').hidden, noOwn: (() => { const U = window.UTM, c = U.drill.current(); return !!c && t('.drill-q').indexOf(U.LAW[c.law].title) < 0; })()" },
  // 快篩逐題：D3 → 點對法規（人員通則）→ 出現 12 章可選 → 點對章節 → 判定和答案（分夾、章、條、在整部法規的位置）→ 下一題點錯法規 → 直接翻開答案，錯的劃掉、對的圈起
  { name: "drill-quick-pick", url: "/#drill?days=3", ready: "#drill-scope, #drill-pick-laws", wait: 1200,
    steps: ["(() => { const m = document.querySelector('#drill-mode [data-mode=\"law\"]'); if (m) m.click(); })()", { wait: 500 },
      "(() => { const b = document.querySelector('#drill-start'); if (b) b.click(); })()", { wait: 400 },
      "(() => { const c = window.UTM.drill.current(); window.__c = c; document.querySelector('#drill-pick-laws [data-pick-law=\"' + c.law + '\"]').click(); })()", { wait: 300 },
      "(() => { const U = window.UTM, c = window.__c, w = U.drill.whereis(c.law, U.drill.refArts(c.ref)[0]); document.querySelector('#drill-pick-chaps [data-pick-chap=\"' + w.ch.b + '\"]').click(); })()", { wait: 300 }],
    expect: { v: true, place: true, pos: true, chaps: 13, right: 2, wrong: 0, aShown: true, next: true },
    probe: "v: /^✓ 選對了：人員通則\\u3000✓ 章節也對：第四章\\u3000提供工作$/.test(t('#drill-v')), place: /^🔴 紅夾人員通則第四章\\u3000提供工作第 \\d+ 條/.test(t('.drill-place')), pos: /^在這部法規的第 \\d+／236 條，約[前中後]三分之一$/.test(t('.drill-pos')), chaps: q('#drill-pick-chaps .chip-btn').length, right: q('.is-right').length, wrong: q('.is-wrong').length, aShown: !document.querySelector('#drill-a').hidden, next: !document.querySelector('#drill-next').hidden",
    then: ["document.querySelector('#drill-next').click()", { wait: 400 },
      "(() => { const c = window.UTM.drill.current(); window.__c = c; const o = Array.from(document.querySelectorAll('#drill-pick-laws .chip-btn')).map((b) => b.getAttribute('data-pick-law')).find((l) => l !== c.law); document.querySelector('#drill-pick-laws [data-pick-law=\"' + o + '\"]').click(); })()", { wait: 300 }],
    expect2: { v: true, struck: 1, right: 1, chapHidden: true, aShown: true, next: true },
    probe2: "v: /^✗ 你選了(?!人員通則).+，正確是人員通則$/.test(t('#drill-v')), struck: q('#drill-pick-laws .is-wrong').length, right: q('#drill-pick-laws .is-right').length, chapHidden: document.querySelector('#drill-chap').hidden, aShown: !document.querySelector('#drill-a').hidden, next: !document.querySelector('#drill-next').hidden" },
  // 快篩逾時：限時 3 秒，不點 → 時間到自動翻開答案並記一次錯；設定頁的「常選錯法規」記了逾時的題（「只練常錯」可按）；最後還原為翻條號、5 秒，並移除快篩的紀錄
  // （步驟裡沒有 q、t 這些助手，只能用 document；也不要在步驟的字串裡寫 // 註解）
  { name: "drill-quick-timeout", url: "/#drill", ready: "#drill-scope, #drill-pick-laws", wait: 1200,
    steps: ["(() => { const m = document.querySelector('#drill-mode [data-mode=\"law\"]'); if (m) m.click(); })()", { wait: 500 },
      "(() => { const b = document.querySelector('#drill-day-quick [data-days=\"\"]'); if (b) b.click(); })()", { wait: 500 },          // 不限天數：從全部題卡抽（上一個情境留下的天數和紀錄不影響這一個）
      "const un = () => Array.from(document.querySelectorAll('[data-unmiss]')).filter((b) => (b.getAttribute('data-unmiss') || '').startsWith('L|')); for (let i = 0; i < 12 && un().length; i++) { un()[0].click(); await new Promise((r) => setTimeout(r, 250)); }",
      "document.querySelector('#drill-qsec [data-qsec=\"3\"]').click()", { wait: 500 },
      "(() => { const b = document.querySelector('#drill-start'); if (b) b.click(); })()", { wait: 3700 }],
    expect: { v: true, low: true, aShown: true, next: true },
    probe: "v: /^⏰ 時間到，正確是.{2,12}$/.test(t('#drill-v')), low: document.querySelector('#drill-t').classList.contains('is-low'), aShown: !document.querySelector('#drill-a').hidden, next: !document.querySelector('#drill-next').hidden",
    then: ["document.querySelector('#drill-quit').click()", { wait: 500 },
      "(() => { window.__rows = Array.from(document.querySelectorAll('#drill-qmiss-panel tbody tr')).map((r) => r.textContent.replace(/\\s+/g, ' ')); window.__btn = (document.querySelector('#drill-start-miss') || {}).textContent || ''; window.__dis = document.querySelector('#drill-start-miss').disabled; })()",
      "const un = () => Array.from(document.querySelectorAll('[data-unmiss]')).filter((b) => (b.getAttribute('data-unmiss') || '').startsWith('L|')); for (let i = 0; i < 12 && un().length; i++) { un()[0].click(); await new Promise((r) => setTimeout(r, 250)); }",
      "(() => { const s = document.querySelector('#drill-qsec [data-qsec=\"5\"]'); if (s) s.click(); })()", { wait: 400 }, "(() => { const m = document.querySelector('#drill-mode [data-mode=\"art\"]'); if (m) m.click(); })()", { wait: 500 }],
    expect2: { oneTimeoutRow: true, missBtn: true, mode: "翻條號", cleared: true },
    probe2: "oneTimeoutRow: (window.__rows || []).length === 1 && /逾時/.test(window.__rows[0]), missBtn: /^只練常選錯法規的題（\\d+）$/.test(window.__btn) && !window.__dis, mode: (document.querySelector('#drill-mode .is-on') || {}).textContent, cleared: !Object.keys(window.UTM.LS.get('utm.drill.miss.v1', {}) || {}).some((k) => k.startsWith('L|'))" },
  // 翻條號的答案也有位置和混淆提示：D3 依條號順序的第一題是通則第 72、73 條 → 紅夾、第四章 提供工作、第 72／236 條；容易跟公職通則第 80 條（年假權）混淆，可以點過去比對
  { name: "drill-confuse", url: "/#drill?days=3", ready: "#drill-scope", wait: 1200,
    steps: ["(() => { const m = document.querySelector('#drill-mode [data-mode=\"art\"]'); if (m) m.click(); })()", { wait: 500 }, "(() => { const b = document.querySelector('#drill-order [data-order=\"art\"]'); if (b) b.click(); })()", { wait: 500 },
      "(() => { const b = document.querySelector('#drill-start'); if (b) b.click(); })()", { wait: 400 },
      "(() => { const i = document.querySelector('#drill-art'); i.value = '72'; document.querySelector('#drill-reveal').click(); })()", { wait: 300 }],
    expect: { ref: "通則 72①、73②", place: true, conf: true, link: true, v: "✓ 翻對了：第 72 條" },
    probe: "ref: t('.drill-ref'), place: /^🔴 紅夾人員通則第四章\\u3000提供工作第 72 條、第 73 條（年假權）在這部法規的第 72／236 條，約前三分之一$/.test(t('.drill-place')), conf: /^⚠ 容易混淆 公職通則 第 80 條（年假權）\\u3000兩邊講的是同一件事，條號和細節未必相同/.test(t('.drill-confuse')), link: !!document.querySelector('.drill-confuse a[href=\"#law/csstatute?a=80\"]'), v: t('#drill-v')" },
  { name: "glossary-check", url: "/#glossary", ready: "#es-check", steps: ["(() => { const k = document.querySelector('#es-kind'); k.value = 'advice'; k.dispatchEvent(new Event('change')); })()", { wait: 300 }, TYPE_CHECK, { wait: 1500 }], expect: { score: "100／100", sampleHref: "#doc/writing-samples-upward" }, probe: "score: t('#es-out').replace(/\\s+/g, ' ').slice(0, 7), aiDisabled: document.querySelector('#es-grade').disabled, sampleHref: document.querySelector('#es-samples').getAttribute('href')" },
  { name: "cloze", url: "/#glossary", ready: "#cz-start", steps: ["document.querySelector('#cz-start').click()"], wait: 2500, expect: { quiz: 1 }, probe: "quiz: Math.min(q('#cz-opts button').length + (document.querySelector('#cz-ok') ? 1 : 0), 1)" },   // 選擇題有 4 個選項，填充題有「確定」按鈕
  { name: "flow-d3", url: "/#plan", ready: ".day[data-d='3']", steps: ["document.querySelector(\".day[data-d='3'] .day-links a\").click()", { wait: 1800 }], expect: { hlRows: 1 }, probe: "bar: t('.range-bar .range-text').replace(/\\s+/g, ' ').slice(0, 20), hlRows: q('.hl-row').length",
    then: ["document.querySelector('.range-bar a.btn:not(.amber)').click()", { wait: 2000 }], expect2: { inRange: 27, marks: 2 }, probe2: "inRange: q('#law-main .law-art.in-range').length, marks: q('#law-main .range-start, #law-main .range-end').length" },
  { name: "mobile-map", url: "/#doc/utm-staff?day=6&r=45-60,183-192,220-225", ...PHONE, ready: "#doc-body table.tbl-map", expect: { thead: "none", hlRows: 4, winW: 390, docW: 390 }, probe: "thead: cs('#doc-body table.tbl-map thead'), hlRows: q('.hl-row').length, " + PHONE.overflow },
  { name: "bad-law", url: "/#law/nope-zzz", ready: "#view", wait: 1500, errOk: "沒有這部法例 HTTP 404", probe: "err: ((document.querySelector('#view .error') || {}).textContent || '').slice(0, 30)" },
];
for (const [name, url, ready] of [["home", "/#home", "#exam-date"], ["plan", "/#plan", ".day[data-d='1']"], ["laws", "/#laws", ".law-row"], ["law", "/#law/utm-staff", "#law-main .law-art"], ["cards", "/#cards", "#card-list .card"], ["drill", "/#drill", "#drill-start"], ["glossary", "/#glossary", "#es-check"], ["docs", "/#docs", ".doc-card"], ["doc-writing", "/#doc/writing-formats", "#doc-body img"], ["doc-models", "/#doc/writing-models", "#doc-body .language-doc .doc-lr"], ["doc-samples-letters", "/#doc/writing-samples-letters", "#doc-body .language-doc"], ["doc-samples-notices", "/#doc/writing-samples-notices", "#doc-body .language-doc"], ["doc-samples-press", "/#doc/writing-samples-press", "#doc-body .language-doc"]]) {
  S.push({ name: "m-" + name, url, ...PHONE, ready, wait: 1200, expect: { winW: 390, docW: 390 }, probe: PHONE.overflow });
}

const prof = mkdtempSync(join(tmpdir(), "utm-cdp-"));
const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
  "--remote-debugging-port=0", "--user-data-dir=" + prof, "--window-size=1280,820", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let port;
for (let i = 0; i < 100 && !port; i++) { await sleep(100); const f = join(prof, "DevToolsActivePort"); if (existsSync(f)) port = Number(readFileSync(f, "utf8").split("\n")[0]); }
if (!port) { console.error("Chrome 沒有開啟除錯端口"); proc.kill(); process.exit(2); }
const page = (await (await fetch("http://127.0.0.1:" + port + "/json/list")).json()).find((x) => x.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map(); const logs = []; const reqUrl = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") logs.push("EXCEPTION " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split("\n")[0]); else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") logs.push("CONSOLE " + m.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 200)); else if (m.method === "Network.requestWillBeSent") reqUrl.set(m.params.requestId, m.params.request.url); else if (m.method === "Network.loadingFailed" && !m.params.canceled) logs.push("REQFAIL " + m.params.errorText + " " + (reqUrl.get(m.params.requestId) || m.params.requestId).replace(B, "")); else if (m.method === "Network.responseReceived" && m.params.response.status >= 400) logs.push("HTTP" + m.params.response.status + " " + m.params.response.url.replace(B, "")); };
// 每次 CDP 呼叫限時 60 秒：Chrome 中途關掉時，等待的承諾不會永遠吊住。開啟網址（Page.navigate）限時 45 秒，逾時交給 navigate() 重試。
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); if (method === "Page.navigate") r({ timedOut: true }); else { console.error("逾時：" + method); process.exit(3); } } }, method === "Page.navigate" ? 45000 : 60000); });
// 網絡時斷時續時，開啟網址可能一直沒有回應：最多試 3 次，都不行就把這個情境記為失敗，繼續跑其餘的
const navigate = async (url) => { for (let i = 0; i < 3; i++) { if (!(await send("Page.navigate", { url })).timedOut) return true; } return false; };
const evaluate = async (expr) => { const r = await send("Runtime.evaluate", { expression: "(async () => { " + expr + " })()", returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return "EXCEPTION " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text).split("\n")[0]; return r.result?.result?.value; };
const waitReady = async (sel) => { for (let i = 0; i < 60; i++) { if (await evaluate("return !!document.querySelector(" + JSON.stringify(sel) + ")")) break; await sleep(100); } };
const run = async (steps) => { for (const st of steps || []) { if (typeof st === "string") await evaluate(st); else await sleep(st.wait); } };

let failed = 0;
for (const s of S) {
  if (only && !only.includes(s.name)) continue;
  if (s.local && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(B)) continue;   // 只在本機版跑的情境
  await send("Emulation.setDeviceMetricsOverride", { width: s.w || 1280, height: s.h || 820, deviceScaleFactor: 1, mobile: (s.w || 1280) < 600 });
  await send("Emulation.setEmulatedMedia", { media: "", features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Page.navigate", { url: "about:blank" }); await sleep(200);
  logs.length = 0;
  await send("Network.enable");
  const loaded = await navigate(B + s.url);
  await waitReady(s.ready);
  await sleep(s.wait || 700);
  const out = {};
  await run(s.steps);
  if (s.steps) { await waitReady(s.ready); await sleep(s.wait || 500); }
  if (s.probe) out.probe = await evaluate(HELPERS + SCROLL + "; return Object.assign(base(), { " + s.probe + " });");
  if (s.then) { await run(s.then); await waitReady(s.ready); await sleep(800); out.probe2 = await evaluate(HELPERS + SCROLL + "; return Object.assign(base(), { " + s.probe2 + " });"); }
  const problems = [];
  if (!loaded) problems.push("網頁載入逾時（試了 3 次）");
  const check = (obj, expect, tag) => {
    if (typeof obj === "string") { problems.push(obj); return; }
    for (const [k, want] of Object.entries(expect || {})) if (obj[k] !== want) problems.push("%s：%s 不是 %s（得到 %s）".replace("%s", tag).replace("%s", k).replace("%s", JSON.stringify(want)).replace("%s", JSON.stringify(obj[k])));
    if (obj.err && !(s.errOk || "").split(" ").some((w) => obj.err.includes(w))) problems.push(tag + " 錯誤：" + obj.err);
    if (!obj.err && s.errOk) problems.push(tag + "：預期出現錯誤（" + s.errOk + "），但沒有");
    for (const x of obj.imgs || []) if (x !== "ok") problems.push(tag + " 圖片載入失敗：" + x);
  };
  if (out.probe !== undefined) check(out.probe, s.expect, "probe");
  if (out.probe2 !== undefined) check(out.probe2, s.expect2, "probe2");
  if (out.probe === undefined && s.expect) problems.push("probe：沒有探測結果");
  if (out.probe2 === undefined && s.expect2) problems.push("probe2：沒有探測結果");
  for (const l of logs) { if (/^HTTP404 \/api\/law(\?id=nope-zzz|\/nope-zzz\.json)$/.test(l) || /favicon\.ico$/.test(l)) continue;   /* bad-law 預期的 404 */ problems.push(l); }
  if (problems.length) failed++;
  console.log((problems.length ? "✗ " : "✓ ") + s.name + "  " + (problems.length ? problems.join("；") : JSON.stringify(Object.assign(out.probe || {}, out.probe2 ? { then: out.probe2 } : {}))));
}
ws.close(); proc.kill();
await sleep(300);
rmSync(prof, { recursive: true, force: true });
console.log(failed ? "✗ %d 個情境有問題".replace("%d", failed) : "✓ 全部情境通過");
process.exit(failed ? 1 : 0);
