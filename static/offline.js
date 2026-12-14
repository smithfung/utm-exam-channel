/* UTM 備考頻道 — 靜態版的資料層（沒有 Python 伺服器時使用，例如 GitHub Pages）
   資料是 tools/build_static.py 建站時寫好的 api/*.json；全庫搜尋和公文格式檢查改在瀏覽器裡做，
   規則跟 server.py 的 _search、tools/writing.py 的 check 相同（tools/verify_offline.py 核對兩邊的結果一致）。
   沒有的功能：產生列印版、AI 批改。 */
(function (root) {
  "use strict";
  const cache = new Map();                       // 已載入的 JSON（法例目錄、各部全文）
  const SAFE = /^[A-Za-z0-9_-]{1,64}$/;
  const SIMPLE = ["meta", "docs", "cards", "plan", "glossary", "cloze", "laws", "ai", "health"];
  const KINDS = { advice: "建議書", report: "報告書", letter: "公函", promo: "宣傳文案" };

  /* ───── 讀建站時寫好的 JSON ───── */
  function read(rel) {
    if (!cache.has(rel)) {
      cache.set(rel, root.fetch(rel, { cache: "no-cache" }).then(async (res) => {
        let data = null;
        try { data = await res.json(); } catch (e) { data = null; }
        if (!res.ok || !data || data.ok !== true) throw new Error((data && data.error) || "HTTP " + res.status + "（" + rel + "）");
        return data;
      }).catch((err) => { cache.delete(rel); throw err; }));
    }
    return cache.get(rel);
  }
  const name = (url) => new URL(url, "http://x").pathname.replace("/api/", "");

  async function get(url) {
    const n = name(url), q = new URL(url, "http://x").searchParams;
    if (n === "doc" || n === "law") {
      const id = q.get("id") || "";
      if (!SAFE.test(id)) throw new Error(n + " not found");
      return read("api/" + n + "/" + id + ".json");
    }
    if (n === "search") {
      const qs = (q.get("q") || "").slice(0, 120), lawId = q.get("law") || "";
      return Object.assign({ ok: true, q: qs }, await search(qs, lawId));
    }
    if (SIMPLE.indexOf(n) >= 0) return read("api/" + n + ".json");
    throw new Error("網站版沒有這個功能：" + n);
  }

  async function post(url, body) {
    const n = name(url);
    if (n === "check") { const data = body || {}; return { ok: true, check: check(data.kind, data.text || "") }; }
    if (n === "grade") throw new Error("網站版沒有 AI 批改：請在電腦上的本機版使用");
    if (n === "export") throw new Error("網站版不能產生列印版：請在電腦上的本機版使用");
    throw new Error("網站版沒有這個功能：" + n);
  }

  /* ───── 全庫搜尋（server.py 的 _search）─────
     多個詞以空格分隔，要全部出現在同一區塊才算，但可以把該區塊所屬的條號、條的主題和章節一起算進去；
     其中至少一個詞要出現在區塊自己的文字裡。編者註和頁面目錄不搜。 */
  function chapText(l, b) {
    const chaps = l.chaps || [];
    if (b.ci === undefined || b.ci === null || b.ci < 0 || b.ci >= chaps.length) return "";
    return (chaps[b.ci].path || []).join(" › ");
  }
  function searchIn(all, q, lawId, limit) {
    const terms = q.trim().split(/[\s\u3000]+/).filter(Boolean);
    const hits = [], counts = {};
    if (!terms.length || terms.length > 6) return { terms: terms, hits: hits, total: 0, counts: counts };
    const low = terms.map((t) => t.toLowerCase());
    for (const l of all) {
      if (lawId && l.id !== lawId) continue;
      const arts = l.arts || [];
      let ctx = "", path = [];                     // ctx：所在條的條號和主題；path：章節
      (l.blocks || []).forEach((b, bi) => {
        if (b.t === "note" || b.t === "nav" || b.t === "hr" || b.t === "img") return;
        if (b.t === "art") ctx = b.x + (b.tp ? " " + b.tp : "");
        else if (b.t === "chap") {
          const lv = b.lv === undefined || b.lv === null ? 2 : b.lv;
          path = path.filter((p) => p[0] < lv);
          path.push([lv, b.x + (b.tp ? " " + b.tp : "")]);
        }
        const around = (ctx + " " + path.map((p) => p[1]).join(" ") + " ").toLowerCase();
        const texts = [];
        if (b.t === "table") (b.rows || []).forEach((row, ri) => row.forEach((c, ci) => texts.push([c.x, [ri, ci]])));
        else texts.push([b.x || "", null]);
        for (const pair of texts) {
          const text = pair[0], cell = pair[1], lt = text.toLowerCase();
          if (!low.some((t) => lt.includes(t))) continue;
          if (!low.every((t) => lt.includes(t) || around.includes(t))) continue;
          let a = b.ai !== undefined && b.ai !== null && b.ai < arts.length ? arts[b.ai] : null;
          if (b.t === "art") a = arts.find((x) => x.b === bi) || null;
          if (hits.length >= limit || (counts[l.id] || 0) >= 150) break;
          const first = low.find((t) => lt.includes(t));       // 摘要圍繞段落裡出現的第一個詞
          let start = 0;
          for (;;) {
            const i = lt.indexOf(first, start);
            if (i < 0) break;
            start = i + first.length;
            hits.push({ law: l.id, b: bi, cell: cell || null,
              n: a ? a.n : null, suf: a ? (a.suf === undefined || a.suf === null ? "" : a.suf) : "", a: a ? a.x : "", tp: a ? a.tp : "",
              sec: a ? a.sec : 0, c: chapText(l, b),
              pre: text.slice(Math.max(0, i - 26), i), m: text.slice(i, i + first.length), post: text.slice(i + first.length, i + first.length + 30) });
            counts[l.id] = (counts[l.id] || 0) + 1;
            if ((counts[l.id] || 0) >= 150 || hits.length >= limit) break;
          }
        }
      });
    }
    return { terms: terms, hits: hits, total: hits.length, counts: counts };
  }
  async function search(q, lawId) {
    const list = ((await read("api/laws.json")).laws || []).map((l) => l.id).filter((id) => !lawId || id === lawId);
    const all = await Promise.all(list.map((id) => read("api/law/" + id + ".json").then((d) => d.law)));
    return searchIn(all, q, lawId, 400);
  }

  /* ───── 公文格式檢查（tools/writing.py 的 check）───── */
  const HONORIFIC = /(?:閣下|台端|貴局|貴校|貴公司|貴部門|貴處|貴會|貴機構)/g;
  const CN_DATE = /[二〇零一二三四五六七八九]{4}\s*年\s*[一二三四五六七八九十]{1,3}\s*月\s*[一二三四五六七八九十]{1,3}\s*日/;
  const AR_DATE = /(?:19|20)[0-9]{2}\s*年\s*[0-9０-９]{1,2}\s*月\s*[0-9０-９]{1,2}\s*日/;
  const MONEY_BAD = /澳門元\s*[0-9,，]+/;
  const MONEY_OK = /澳門元[零一二三四五六七八九十百千萬]+(?:元)?\s*[（(]\s*\$?\s*[0-9,]+(?:\.[0-9]+)?\s*[)）]/;
  const REF_NO = /(?:^|[^A-Za-z0-9])(?:[0-9]{2,4}|[Xx]{2,4})(?:\/[A-Za-z0-9.\-]+){2,3}(?![A-Za-z0-9])/;   // 006/UTM-ADJ/2026、447/SAFP-…/OFC/2026、XXX/XXX/2026
  const UPPER = /^\s*[^\s：:]{2,30}(?:[\s\u3000]閣下)?[：:]$/;
  const rule = (key, label, ok, detail, weight) => ({ key: key, label: label, ok: !!ok, detail: detail || "", weight: weight || 1 });
  const noWS = (text) => text.replace(/\s+/g, "");
  function pyRound(x) {                           // Python 的 round：恰好一半時取偶數
    const f = Math.floor(x), d = x - f;
    return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 ? f + 1 : f);
  }
  /* 挪抬核對：每一個敬稱前面（不在行首時）都要有空白 */
  function nt(text) {
    const bad = [];
    let total = 0;
    for (const m of text.matchAll(HONORIFIC)) {
      const i = m.index;
      if (i === 0 || text[i - 1] === "\n") continue;
      total += 1;
      if (!/[ \t\u3000]/.test(text[i - 1])) bad.push(text.slice(Math.max(0, i - 6), i + m[0].length).split("\n").join("⏎"));
    }
    return { bad: bad, total: total };
  }
  function check_date_cn(text) {
    const m = text.match(AR_DATE);
    return rule("date", "日期用中文數字", !m, m ? "發現阿拉伯數字日期：" + m[0] : "");
  }
  function check_money(text) {
    if (!text.includes("澳門元")) return null;
    const bad = text.match(MONEY_BAD), good = text.match(MONEY_OK);
    return rule("money", "金額：中文數字在前、阿拉伯數字括號在後", !!good && !bad,
      good ? "範例：" + good[0] : (bad ? "只寫了阿拉伯數字：" + bad[0] : "沒有括號內的阿拉伯數字"));
  }
  function common(text, needRef) {
    const rules = [check_date_cn(text)];
    const m = check_money(text);
    if (m) rules.push(m);
    if (needRef) rules.push(rule("ref", "有編號（流水號／部門代號／年份）", REF_NO.test(text)));
    return rules;
  }
  function space_rule(text) {
    const r = nt(text);
    return rule("space", "敬稱前挪抬（閣下、貴局、貴校、貴公司、台端前空一格）", !r.bad.length && r.total > 0,
      r.bad.length ? "漏空：" + r.bad.slice(0, 4).join("、") : (r.total ? r.total + " 處都有空格" : "全文沒有出現敬稱"), 2);
  }
  /* 「敬請　閣下批示」一類：語句要有，而且敬稱前要空一格 */
  function closing_space(text, phrase) {
    const has = noWS(text).includes(noWS(phrase));
    const spaced = new RegExp(phrase.split("閣下").join("[\\s\\u3000]閣下")).test(text);
    return rule("closing", "結尾用語「" + phrase + "」（閣下前空一格）", has && spaced, has && spaced ? "" : (has ? "「閣下」前沒有空一格" : "缺這句結尾用語"));
  }
  function check(kind, text) {
    text = text.split("\r").join("");
    const hit = (w) => text.includes(w);
    const r = [];
    const lines = text.split("\n").map((l) => l.replace(/\s+$/, ""));
    if (kind === "advice") {
      r.push.apply(r, common(text, true));
      r.push(rule("title", "標題「建議書」", hit("建議書")));
      r.push(rule("subject", "「事由：關於……的建議」", /事由[：:][^\n]{0,40}建議/.test(text)));
      r.push(rule("addressee", "「受文者：XX　閣下」", /受文者[：:]/.test(text)));
      r.push(closing_space(text, "敬請閣下批示"));
      r.push(space_rule(text));
      r.push(rule("finance", "有「財政負擔」一段", hit("財政")));
      r.push(rule("sign", "落款有「謹上」", hit("謹上"), "", 1));
      const bad = ["敬啟者", "順頌", "台祺", "台安"].filter(hit);
      r.push(rule("no_mix", "上行文不用公函用語（敬啟者、順頌、台祺）", !bad.length, bad.length ? "出現了：" + bad.join("、") : ""));
    } else if (kind === "report") {
      r.push.apply(r, common(text, true));
      r.push(rule("title", "標題「報告書」", hit("報告書")));
      r.push(rule("subject", "「事由：關於……的報告」", /事由[：:][^\n]{0,40}報告/.test(text)));
      r.push(rule("addressee", "「受文者：XX　閣下」", /受文者[：:]/.test(text)));
      const plain = noWS(text), ending = plain.includes("謹此報告") || plain.includes("敬請閣下閱悉");
      r.push(rule("closing", "結尾用報告語（謹此報告／敬請　閣下閱悉）", ending));
      r.push(space_rule(text));
      r.push(rule("sign", "落款有「謹上」", hit("謹上")));
      const bad = ["敬啟者", "順頌", "台祺", "台安"].filter(hit), asks = plain.includes("敬請閣下批示");
      r.push(rule("no_mix", "報告書只報告、不請批准，也不用公函用語", !bad.length && !asks,
        [bad.length ? "出現了：" + bad.join("、") : "", asks ? "報告書不應寫「敬請　閣下批示」" : ""].filter(Boolean).join("；")));
    } else if (kind === "letter") {
      r.push.apply(r, common(text, true));
      r.push(rule("addressee", "受文者框用「台啟」", hit("台啟")));
      const bad = ["台鑒", "尊敬的", "大人"].filter(hit);
      r.push(rule("no_mix", "受文者框不寫「台鑒」「尊敬的」「大人」", !bad.length, bad.length ? "出現了：" + bad.join("、") : ""));
      r.push(rule("ref", "有「發函編號」", /(?:發函|來函)?編號[：:]/.test(text)));
      r.push(rule("subject", "有「事由：」", /事由[：:]/.test(text)));
      const sal = lines.filter((l) => UPPER.test(l) && !l.includes("敬啟者") && !l.includes("事由") && !l.includes("編號"));
      r.push(rule("upper", "有事由之下的上款（XX公司：／XXX局長　閣下：）", sal.length > 0));
      r.push(space_rule(text));
      const m = text.match(/^([ \t\u3000]*)耑此[，,]\s*順頌/m);
      r.push(rule("zun", "「耑此，順頌」縮兩格", !!(m && m[1]), !m ? "缺「耑此，順頌」" : (m[1] ? "" : "要縮兩格"), 2));
      const luck = lines.filter((l) => /台[祺安]/.test(l));
      const luck_ok = (luck.length > 0 && luck[0] === "台祺") || (luck.length > 0 && luck[0] === "台安");
      r.push(rule("luck", "「台祺」另起一行、頂格、不加標點", luck_ok, !luck.length ? "缺「台祺」" : (luck_ok ? "" : "要頂格而且不加標點，現在是：" + luck[0].trim().slice(0, 12)), 2));
      r.push(rule("sign", "落款有職銜加姓名", /(處長|局長|主任|校長|院長|經理|主管|秘書|廳長|司長)[\s\u3000]*[\u4e00-\u9fffA-Za-z]{2,}/.test(text)));
      r.push(rule("date", "有中文數字日期", CN_DATE.test(text)));
      r.push(rule("no_ask", "平行文不寫「敬請　閣下批示」", !noWS(text).includes("敬請閣下批示")));
    } else if (kind === "promo") {
      r.push(check_date_cn(text));
      const mm = check_money(text);
      if (mm) r.push(mm);
      r.push(rule("title", "標題頂格，機構名用【】括住", /【[^】]{2,20}】/.test(text)));
      r.push(rule("lead", "有導語（一句講清目的、日期、地點）", /(訊[：:]|謹定於|謹訂於|現定於)/.test(text)));
      r.push(rule("points", "有「活動亮點」", hit("亮點")));
      r.push(rule("detail", "有「活動詳情」", hit("詳情")));
      const all = ["日期", "時間", "地點", "對象"], items = all.filter((w) => new RegExp(w + "[：:]").test(text));
      r.push(rule("items", "詳情逐項列出（日期、時間、地點、對象）", items.length >= 4, items.length < 4 ? "缺：" + all.filter((w) => !items.includes(w)).join("、") : "", 2));
      r.push(rule("call", "結尾有呼籲（歡迎……踴躍報名）", hit("踴躍報名") || hit("歡迎")));
      r.push(rule("query", "有查詢電話", hit("查詢") && /電話|致電/.test(text)));
      r.push(rule("sign", "落款：機構名加中文日期", CN_DATE.test(text)));
      const bad = ["閣下", "台端", "敬啟者", "台祺", "台啟"].filter(hit);
      r.push(rule("no_honor", "對公眾的文案不設敬稱、不挪抬", !bad.length, bad.length ? "出現了：" + bad.join("、") : ""));
    } else {
      throw new Error("不認識的文種：" + kind);
    }
    const passed = r.filter((x) => x.ok).reduce((n, x) => n + x.weight, 0), total = r.reduce((n, x) => n + x.weight, 0);
    return { kind: kind, kind_name: KINDS[kind] || kind, score: total ? pyRound(100 * passed / total) : 0, passed: passed, total: total, rules: r,
      words: Array.from(noWS(text)).length,
      note: "這是機械核對，只看格式要素；結構、語體和內容要看 AI 批改或範文。" };
  }

  root.UTMOffline = { get: get, post: post, search: search, searchIn: searchIn, check: check };
})(typeof window !== "undefined" ? window : globalThis);
