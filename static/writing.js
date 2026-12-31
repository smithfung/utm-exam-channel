/* UTM 備考頻道 — 公文格式挖空測驗、練習作文與批改（掛在「詞庫」分頁頂部）
   挖空題來自 content/cloze.json（tools/build_cloze.py 逐題對照過課程原文）；
   離線格式檢查和 AI 批改經本機伺服器（/api/check、/api/grade），金鑰只在伺服器的 config/ai.json，不經瀏覽器。 */
(function () {
  "use strict";
  const U = window.UTM;
  const { $, $$, esc, LS, state, toast, chip } = U;
  const K_UI = "utm.cloze.ui.v1", K_STAT = "utm.cloze.stat.v1", K_ESSAY = "utm.essay.v1";
  const KINDS = [["all", "全部文種"], ["advice", "建議書"], ["report", "報告書"], ["letter", "公函"], ["promo", "宣傳文案"], ["any", "通用"]];
  const TAGS = ["版頭", "敬語", "挪抬", "結尾", "結構", "數字"];
  const TOPICS = {
    advice: "你是教務部招生及註冊處的二等技術輔導員，現建議在橫琴校區設置考試試場，呈教務長。",
    report: "你是教務部學生事務處的二等技術輔導員，活動已結束，現向教務長報告執行情況。",
    letter: "你以行政及財政輔助處處長名義，去函供應商邀請就摺疊座椅提供報價。",
    promo: "你以大學名義撰寫新聞稿，宣傳在橫琴校區舉辦的研究生課程招生說明會。"
  };
  const KIND_NAME = { advice: "建議書", report: "報告書", letter: "公函", promo: "宣傳文案" };
  const SAMPLE_DOC = { advice: "writing-samples-upward", report: "writing-samples-upward", letter: "writing-samples-letters", promo: "writing-samples-press" };   // 每個文種對應的真實範文（課程 23 至 26）

  /* ═══════════ 挖空測驗 ═══════════ */
  const ui = Object.assign({ kind: "all", tag: "", n: 10 }, LS.get(K_UI, {}) || {});
  let quiz = null;                      // { queue, i, results: [{ id, ok }], done }
  const stats = () => LS.get(K_STAT, {}) || {};
  const allItems = () => state.cloze || [];
  const wrongIds = () => { const s = stats(); return allItems().filter((x) => s[x.id] && s[x.id].bad > 0 && s[x.id].bad >= s[x.id].ok).map((x) => x.id); };
  function pick(onlyWrong) {
    const bad = new Set(wrongIds());
    return allItems().filter((x) => (!onlyWrong || bad.has(x.id)) && (ui.kind === "all" || x.kind === ui.kind) && (!ui.tag || x.tag === ui.tag));
  }
  const trimNL = (t) => String(t || "").replace(/^\n+|\n+$/g, "");

  function setupHTML() {
    const pool = pick(false), s = stats(), nWrong = wrongIds().length;
    const tagStat = (t) => {
      const rows = allItems().filter((x) => x.tag === t);
      let ok = 0, bad = 0;
      rows.forEach((x) => { if (s[x.id]) { ok += s[x.id].ok; bad += s[x.id].bad; } });
      return rows.length ? `<span class="tagstat">${esc(t)} ${ok + bad ? Math.round((100 * ok) / (ok + bad)) + "%" : "未練"}<span class="muted">（${ok + bad} 次）</span></span>` : "";
    };
    return `<section class="hero" id="cloze-top"><h1>公文格式挖空</h1>
        <p class="muted">考版頭、敬語、挪抬空格、結尾用語、結構和數字寫法，共 ${allItems().length} 題。填空題的空格要自己打出來；挪抬題漏空就算錯。</p></section>
      <section class="panel no-gl">
        <div class="row"><strong>文種</strong><div class="chips" id="cz-kind">${KINDS.map(([k, label]) => U.lawChip(label, ui.kind === k, `data-kind="${k}"`)).join("")}</div></div>
        <div class="row"><strong>考點</strong><div class="chips" id="cz-tag">${U.lawChip("全部考點", !ui.tag, 'data-tag=""')}${TAGS.map((t) => U.lawChip(t, ui.tag === t, `data-tag="${t}"`)).join("")}</div></div>
        <div class="row"><strong>題數</strong><div class="chips" id="cz-n">${[10, 20, 0].map((n) => U.lawChip(n ? n + " 題" : "全部", ui.n === n, `data-n="${n}"`)).join("")}</div>
          <button type="button" class="btn primary" id="cz-start">開始（抽 ${Math.min(ui.n || pool.length, pool.length)} 題）</button>
          <button type="button" class="btn" id="cz-start-wrong" ${nWrong ? "" : "disabled"}>只練錯題（${nWrong}）</button></div>
        <p class="muted small">累計答對率：${TAGS.map(tagStat).join("　")}</p>
      </section>`;
  }
  function bindSetup(root) {
    const rerender = () => { LS.set(K_UI, ui); mount(root); };
    $("#cz-kind").addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (b) { ui.kind = b.getAttribute("data-kind"); rerender(); } });
    $("#cz-tag").addEventListener("click", (e) => { const b = e.target.closest("[data-tag]"); if (b) { ui.tag = b.getAttribute("data-tag"); rerender(); } });
    $("#cz-n").addEventListener("click", (e) => { const b = e.target.closest("[data-n]"); if (b) { ui.n = Number(b.getAttribute("data-n")); rerender(); } });
    $("#cz-start").addEventListener("click", () => start(false));
    $("#cz-start-wrong").addEventListener("click", () => start(true));
  }
  function start(onlyWrong) {
    const p = pick(onlyWrong);
    if (!p.length) { toast(onlyWrong ? "沒有錯題" : "這個篩選下沒有題目"); return; }
    quiz = { queue: U.shuffle(p.slice()).slice(0, ui.n || p.length), i: 0, results: [], done: false, onlyWrong };
    renderQuiz($("#writing-mount"));
    window.scrollTo(0, 0);
  }

  function quizHTML(x) {
    return `<section class="hero"><h1>公文格式挖空</h1><p class="muted">第 ${quiz.i + 1}／${quiz.queue.length} 題 ${chip(x.kind_name)}${chip(x.tag)}</p></section>
      <div class="bar big"><i style="width:${Math.round((quiz.i / quiz.queue.length) * 100)}%"></i></div>
      <section class="panel no-gl cloze">
        ${x.type === "choice"
          ? `<p class="cloze-q">${esc(x.q)}</p><div class="opts" id="cz-opts">${x.opts.map((o, i) => `<button type="button" class="opt" data-i="${i}">${esc(o)}</button>`).join("")}</div>`
          : `<div class="cloze-text" id="cz-text"></div>
             <p class="muted small">${x.strict ? "這一格連空格都算：該空的要空出來。" : "填上缺了的字詞，按 Enter 送出。"}</p>
             <p class="cloze-acts"><button type="button" class="btn primary" id="cz-ok">確定</button><button type="button" class="btn" id="cz-give">不會，看答案</button></p>`}
        <div class="cloze-fb" id="cz-fb" hidden></div>
        <p class="cloze-acts"><button type="button" class="btn" id="cz-quit">中止</button><button type="button" class="btn primary" id="cz-next" hidden>${quiz.i + 1 >= quiz.queue.length ? "看結果" : "下一題"}</button></p>
      </section>`;
  }
  const norm = (s, strict) => (strict ? String(s == null ? "" : s).replace(/[\s\u3000]+/g, "␣") : String(s == null ? "" : s).replace(/[\s\u3000]+/g, ""));

  function renderQuiz(root) {
    const x = quiz.queue[quiz.i];
    root.innerHTML = quizHTML(x) + essayHTML();
    bindEssay(root);
    const judge = (val, picked) => {
      if (quiz.done) return;
      quiz.done = true;
      const good = x.type === "choice" ? picked === x.a : val === -1 ? false : [x.a].concat(x.alts || []).some((a) => norm(val, x.strict) === norm(a, x.strict));
      quiz.results.push({ id: x.id, ok: good });
      const s = stats(), row = s[x.id] || { ok: 0, bad: 0 };
      if (good) row.ok += 1; else row.bad += 1;
      s[x.id] = row;
      LS.set(K_STAT, s);
      const shown = x.type === "choice" ? x.opts[x.a] : x.a;
      if (x.type === "fill") {
        const inp = $("#cz-in"), ans = document.createElement("span");
        ans.className = "cloze-ans" + (x.strict ? " strict" : "");
        ans.textContent = x.a;
        inp.replaceWith(ans);
        $("#cz-ok").hidden = true; $("#cz-give").hidden = true;
      } else {
        $$("#cz-opts .opt").forEach((b) => { b.disabled = true; const i = Number(b.getAttribute("data-i")); b.classList.toggle("is-right", i === x.a); b.classList.toggle("is-wrong", i === picked && !good); });
      }
      const typed = x.type === "fill" && !good && val !== -1 && val
        ? `<span class="muted small">（你填：${esc(val)}${x.strict && /^\s/.test(x.a) && !/^\s/.test(val) ? "，開頭沒有空格" : ""}）</span>` : "";
      const fb = $("#cz-fb");
      fb.hidden = false;
      fb.className = "cloze-fb " + (good ? "is-ok" : "is-no");
      fb.innerHTML = `<p><strong>${good ? "✓ 正確" : x.type === "fill" && val === -1 ? "不會？正確答案是" : "✗ 不對，正確答案是"}</strong> <span class="cloze-ans">${esc(shown)}</span>${typed}</p>
        ${x.why ? `<p>${esc(x.why)}</p>` : ""}<p class="small"><a href="#doc/${esc(x.doc)}">看依據（課程原文）→</a></p>`;
      const nx = $("#cz-next");
      nx.hidden = false;
      nx.focus();
    };
    if (x.type === "fill") {
      const box = $("#cz-text");
      box.appendChild(document.createTextNode(trimNL(x.pre)));
      const inp = document.createElement("input");
      inp.id = "cz-in"; inp.autocomplete = "off"; inp.spellcheck = false;
      inp.placeholder = x.strict ? "連空格一起填" : "填上缺的字詞";
      inp.setAttribute("aria-label", "答案");
      inp.size = Math.max(6, Math.min(18, x.a.length + 2));
      box.appendChild(inp);
      box.appendChild(document.createTextNode(trimNL(x.post)));
      inp.focus();
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); judge(inp.value, -1); } });
      $("#cz-ok").addEventListener("click", () => judge(inp.value, -1));
      $("#cz-give").addEventListener("click", () => judge(-1, -1));
    } else {
      $("#cz-opts").addEventListener("click", (e) => { const b = e.target.closest(".opt"); if (b) judge(-1, Number(b.getAttribute("data-i"))); });
    }
    $("#cz-next").addEventListener("click", () => { quiz.i += 1; quiz.done = false; if (quiz.i >= quiz.queue.length) renderSummary(root); else renderQuiz(root); window.scrollTo(0, 0); });
    $("#cz-quit").addEventListener("click", () => { quiz = null; mount(root); });
  }

  function summaryHTML() {
    const rs = quiz.results, ok = rs.filter((r) => r.ok).length;
    const byTag = {};
    rs.forEach((r) => { const x = allItems().find((i) => i.id === r.id); if (!x) return; const t = (byTag[x.tag] = byTag[x.tag] || { ok: 0, n: 0 }); t.n += 1; if (r.ok) t.ok += 1; });
    const wrong = rs.filter((r) => !r.ok).map((r) => allItems().find((i) => i.id === r.id)).filter(Boolean);
    return `<section class="hero"><h1>公文格式挖空 · 結果</h1></section>
      <section class="panel no-gl">
        <div class="tiles small">
          <div class="tile"><strong>${ok}／${rs.length}</strong><span>答對</span></div>
          <div class="tile"><strong>${rs.length ? Math.round((100 * ok) / rs.length) : 0}%</strong><span>答對率</span></div>
          ${Object.keys(byTag).map((t) => `<div class="tile"><strong>${byTag[t].ok}／${byTag[t].n}</strong><span>${esc(t)}</span></div>`).join("")}
        </div>
        ${wrong.length ? `<h2>錯的 ${wrong.length} 題</h2><ol class="tight">${wrong.map((x) => `<li>${chip(x.kind_name)}${chip(x.tag)}　${esc(x.type === "choice" ? x.q : trimNL(x.pre) + " 【" + x.a + "】 " + trimNL(x.post))}<br><span class="muted small">${esc(x.why || "")} <a href="#doc/${esc(x.doc)}">看依據 →</a></span></li>`).join("")}</ol>` : "<p>全對。</p>"}
        <p><button type="button" class="btn primary" id="cz-again">再來一次</button><button type="button" class="btn" id="cz-wrong-again" ${wrongIds().length ? "" : "disabled"}>只練錯題</button><button type="button" class="btn" id="cz-back">返回設定</button></p>
      </section>`;
  }
  function renderSummary(root) {
    root.innerHTML = summaryHTML() + essayHTML();
    bindEssay(root);
    $("#cz-again").addEventListener("click", () => start(false));
    $("#cz-wrong-again").addEventListener("click", () => start(true));
    $("#cz-back").addEventListener("click", () => { quiz = null; mount(root); });
  }

  /* ═══════════ 練習作文 ═══════════ */
  const essay = Object.assign({ kind: "advice", topic: TOPICS.advice, text: "" }, LS.get(K_ESSAY, {}) || {});
  if (!KIND_NAME[essay.kind]) essay.kind = "advice";
  let lastResult = null;                // { check, ai } 最近一次批改結果
  const essayWords = (t) => String(t || "").replace(/\s/g, "").length;

  function essayHTML() {
    const ai = state.ai || { configured: false, reason: "讀不到 /api/ai" };
    const words = essayWords(essay.text);
    return `<section class="panel no-gl essay" id="essay">
      <h2>練習作文與批改 <span class="muted small">（14.16 閉卷）</span></h2>
      <p class="muted small">在這裡照題目寫一篇。〈離線格式檢查〉只在本機核對版頭、結尾、挪抬、日期和金額寫法；〈AI 批改〉會把這篇作文送到你設定的接口，評分並給修改後的全文。</p>
      <div class="row">
        <label for="es-kind">文種</label>
        <select id="es-kind">${Object.keys(KIND_NAME).map((k) => `<option value="${k}" ${essay.kind === k ? "selected" : ""}>${KIND_NAME[k]}</option>`).join("")}</select>
        <a class="chip chip-link" href="#doc/writing-models">四篇範文</a><a class="chip chip-link" href="#doc/writing-formats">格式積木</a><a class="chip chip-link" href="#doc/writing-sentences">過渡句</a><a class="chip chip-link" id="es-samples" href="#doc/${SAMPLE_DOC[essay.kind]}">真實範文</a>
      </div>
      <label for="es-topic">題目</label>
      <input id="es-topic" class="wide" value="${esc(essay.topic)}" placeholder="貼上或輸入題目">
      <label for="es-text">作文</label>
      <textarea id="es-text" rows="18" placeholder="由版頭開始寫……">${esc(essay.text)}</textarea>
      <p class="muted small"><span id="es-count">${words}</span> 字（不含空白）　<span id="es-save"></span></p>
      <p><button type="button" class="btn" id="es-check">離線格式檢查</button>
        <button type="button" class="btn primary" id="es-grade" ${ai.configured ? "" : "disabled"}>AI 批改</button>
        <span class="muted small" id="es-ai-note">${ai.configured ? `模型 ${esc(ai.model || "")}，接口 ${esc(ai.endpoint || "")}` : `AI 未設定：${esc(ai.reason || "")}。把 <code>config/ai.example.json</code> 複製成 <code>config/ai.json</code> 並填上，重啟伺服器後重新整理。`}</span></p>
      <div id="es-out"></div>
    </section>`;
  }
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function renderCheck(out, chk) {
    const box = el("div", "check");
    const head = el("p", "check-head");
    head.appendChild(el("strong", "score", String(chk.score)));
    head.appendChild(el("span", "muted", "／100　離線格式檢查：" + (chk.passed) + "／" + chk.total + " 項"));
    box.appendChild(head);
    const ul = el("ul", "rules");
    (chk.rules || []).forEach((r) => {
      const li = el("li", r.ok ? "is-ok" : "is-no");
      li.appendChild(el("span", "mark", r.ok ? "✓" : "✗"));
      li.appendChild(el("strong", "", r.label));
      if (r.detail) li.appendChild(el("span", "detail", "　" + r.detail));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    box.appendChild(el("p", "muted small", chk.note || ""));
    out.appendChild(box);
  }
  function renderAi(out, ai) {
    const box = el("div", "ai");
    box.appendChild(el("h3", "", "AI 批改" + (ai.model ? "（" + ai.model + "）" : "")));
    if (!ai.ok) {
      box.appendChild(el("p", "error", "批改失敗：" + (ai.error || "接口沒有回應")));
      if (ai.raw) box.appendChild(el("p", "muted small", "接口回應的原文：" + ai.raw));
      out.appendChild(box);
      return;
    }
    const r = ai.result || {};
    const head = el("p", "check-head");
    head.appendChild(el("strong", "score", r.score == null ? "—" : String(r.score)));
    head.appendChild(el("span", "muted", "／100"));
    box.appendChild(head);
    if (r.summary) box.appendChild(el("p", "", r.summary));
    if (r.strengths && r.strengths.length) {
      box.appendChild(el("h4", "", "做得好"));
      const ul = el("ul", "tight");
      r.strengths.forEach((s) => ul.appendChild(el("li", "", s)));
      box.appendChild(ul);
    }
    if (r.issues && r.issues.length) {
      box.appendChild(el("h4", "", "要改的地方"));
      const ol = el("ol", "tight issues");
      r.issues.forEach((it) => {
        const li = el("li");
        li.appendChild(el("blockquote", "", it.where || ""));
        li.appendChild(el("p", "", "問題：" + (it.problem || "")));
        li.appendChild(el("p", "", "改法：" + (it.fix || "")));
        ol.appendChild(li);
      });
      box.appendChild(ol);
    }
    if (r.revised) {
      box.appendChild(el("h4", "", "修改後的全文"));
      box.appendChild(el("pre", "revised", r.revised));
      const cp = el("button", "btn small", "複製修改後的全文");
      cp.type = "button";
      cp.addEventListener("click", () => {
        navigator.clipboard.writeText(r.revised).then(() => toast("已複製"), () => toast("瀏覽器不允許複製，請手動選取"));
      });
      box.appendChild(cp);
    }
    box.appendChild(el("p", "muted small", "AI 的批改只供參考，分數不是官方評分；格式對錯以離線檢查和課程的格式依據為準。"));
    out.appendChild(box);
  }

  function bindEssay(root) {
    const sec = $("#essay", root);
    if (!sec) return;
    const text = $("#es-text", sec), topic = $("#es-topic", sec), kind = $("#es-kind", sec), out = $("#es-out", sec);
    let timer = null;
    const save = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        LS.set(K_ESSAY, { kind: essay.kind, topic: essay.topic, text: essay.text });
        const n = new Date();
        $("#es-save", sec).textContent = "已儲存 " + String(n.getHours()).padStart(2, "0") + ":" + String(n.getMinutes()).padStart(2, "0");
      }, 400);
    };
    const count = () => { $("#es-count", sec).textContent = String(essayWords(text.value)); };
    text.addEventListener("input", () => { essay.text = text.value; count(); save(); });
    topic.addEventListener("input", () => { essay.topic = topic.value; save(); });
    kind.addEventListener("change", () => {
      const old = essay.kind;
      essay.kind = kind.value;
      if (!topic.value.trim() || Object.values(TOPICS).includes(topic.value.trim())) { essay.topic = topic.value = TOPICS[essay.kind]; }
      if (old !== essay.kind) toast("文種已改為" + KIND_NAME[essay.kind] + "；原有的文字保留");
      $("#es-samples", sec).setAttribute("href", "#doc/" + SAMPLE_DOC[essay.kind]);
      save();
    });
    if (lastResult) { renderCheck(out, lastResult.check); if (lastResult.ai) renderAi(out, lastResult.ai); }
    const busy = (on, label) => { const b = $("#es-grade", sec), c = $("#es-check", sec); b.disabled = on || !(state.ai || {}).configured; c.disabled = on; b.textContent = on ? label : "AI 批改"; };
    $("#es-check", sec).addEventListener("click", async () => {
      if (!text.value.trim()) { toast("先寫一點內容"); return; }
      try { const r = await U.postJson("/api/check", { kind: essay.kind, text: text.value, topic: topic.value }); lastResult = { check: r.check }; out.innerHTML = ""; renderCheck(out, r.check); }
      catch (err) { toast("檢查失敗：" + (err && err.message ? err.message : err)); }
    });
    $("#es-grade", sec).addEventListener("click", async () => {
      if (!text.value.trim()) { toast("先寫一點內容"); return; }
      busy(true, "批改中…");
      out.innerHTML = "";
      try {
        const r = await U.postJson("/api/grade", { kind: essay.kind, text: text.value, topic: topic.value, ai: true });
        lastResult = { check: r.check, ai: r.ai || { ok: false, error: "伺服器沒有回傳批改結果" } };
        renderCheck(out, r.check);
        renderAi(out, lastResult.ai);
      } catch (err) { lastResult = null; out.appendChild(el("p", "error", "批改失敗：" + (err && err.message ? err.message : err))); }
      busy(false);
    });
  }

  function mount(root) {
    if (!root) return;
    if (quiz && quiz.i < quiz.queue.length) renderQuiz(root);
    else if (quiz) renderSummary(root);
    else { root.innerHTML = setupHTML() + essayHTML(); bindSetup(root); bindEssay(root); }
  }
  U.hooks.glossary.push(mount);
})();
