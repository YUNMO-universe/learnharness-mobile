/* LearnHarness Mobile — web search & page extraction.
 *
 * Search is deliberately keyless: it asks a public search-results page (360,
 * with Bing as fallback), parses the result list locally, and fetches only the
 * page the learner chooses. The extracted text is offered as study material;
 * nothing here sends the user's API key or learning history to the search
 * provider. All fetched text is treated as untrusted reference material by the
 * system prompt (see attachmentsBlock in app.js).
 */
(() => {
"use strict";

window.LHWebSearch = function (api) {
  const $ = api.$, esc = api.esc, toast = api.toast;
  const httpGet = api.httpGet, openUrl = api.openUrl;
  const MAX_RESULTS = 6;
  const MAX_TEXT = 60000;

  /* ---------------- small text / URL helpers ---------------- */
  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function clip(s, n) {
    s = String(s == null ? "" : s);
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }
  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./i, ""); } catch (e) { return ""; }
  }
  function isHttpUrl(url) {
    try {
      const u = new URL(url);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch (e) { return false; }
  }
  function absoluteUrl(raw, base) {
    try { return new URL(String(raw || ""), base).href; } catch (e) { return ""; }
  }
  function resultKey(url) {
    try {
      const u = new URL(url);
      return (u.hostname.replace(/^www\./i, "") + u.pathname.replace(/\/$/, "") + u.search).toLowerCase();
    } catch (e) { return String(url || ""); }
  }
  function isUsefulResult(url) {
    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase();
      // Skip the search engine's own redirects / AI answer pages.
      if (host === "ai.so.com" || host === "www.so.com" || host === "so.com" || host === "m.so.com") return false;
      if (host === "image.so.com" || host === "wenku.so.com") return false;
      if (/(^|\.)360kan\.com$/i.test(host)) return false;
      if (/(^|\.)bing\.com$/i.test(host)) return false;
      return true;
    } catch (e) { return false; }
  }
  function decodeBingLink(href) {
    try {
      const u = new URL(href, "https://www.bing.com/");
      if (/(^|\.)bing\.com$/i.test(u.hostname) && u.pathname === "/ck/a") {
        const p = u.searchParams.get("u");
        if (p && p.indexOf("a1") === 0) {
          let b64 = p.slice(2).replace(/-/g, "+").replace(/_/g, "/");
          while (b64.length % 4) b64 += "=";
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new TextDecoder("utf-8").decode(bytes);
        }
      }
      return u.href;
    } catch (e) { return href; }
  }
  function makeResult(x) {
    return {
      title: clip(clean(x.title) || hostOf(x.url) || "网页", 140),
      url: x.url,
      snippet: clip(clean(x.snippet), 260),
      source: clip(clean(x.source) || hostOf(x.url), 60),
      engine: x.engine || ""
    };
  }

  /* ---------------- search-result parsers ---------------- */
  function parseSo(html, limit) {
    limit = limit || MAX_RESULTS;
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    // 360 serves a mobile page (.g-card.res-list, data-pcurl) to phone UAs and
    // a desktop page (li.res-list, data-mdurl) to desktop UAs. The native web
    // fetch uses a desktop UA, so accept both shapes.
    const cards = doc.querySelectorAll(".res-list");
    const out = [];
    for (let i = 0; i < cards.length && out.length < limit; i++) {
      const card = cards[i];
      const h3 = card.querySelector("h3");
      if (!h3) continue;
      let url = card.getAttribute("data-pcurl") || "";
      const h3a = h3.querySelector("a[href]");
      if (h3a) {
        const rawHref = absoluteUrl(h3a.getAttribute("href") || "", "https://www.so.com/");
        const rawHost = hostOf(rawHref);
        if (rawHost === "ai.so.com") continue;
      }
      if (!url && h3a) url = h3a.getAttribute("data-mdurl") || h3a.getAttribute("href") || "";
      if (!url) {
        const md = card.querySelector("a[data-mdurl]");
        if (md) url = md.getAttribute("data-mdurl") || "";
      }
      if (!url) {
        const link = card.querySelector("a[href]");
        if (link) url = link.getAttribute("href") || "";
      }
      url = absoluteUrl(url, "https://www.so.com/");
      if (!isHttpUrl(url) || !isUsefulResult(url)) continue;
      const title = clean(h3.textContent);
      if (title.length < 4) continue;
      const sumEl = card.querySelector(".res-list-summary") || card.querySelector("p.summary") ||
        card.querySelector(".summary") || card.querySelector(".res-desc");
      const siteEl = card.querySelector(".res-site-name") || card.querySelector(".g-linkinfo-a") ||
        card.querySelector("cite");
      out.push(makeResult({
        title,
        url,
        snippet: sumEl ? sumEl.textContent : "",
        source: siteEl ? siteEl.textContent : hostOf(url),
        engine: "360 搜索"
      }));
    }
    return dedupe(out);
  }

  function parseBing(html, limit) {
    limit = limit || MAX_RESULTS;
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    const items = doc.querySelectorAll("li.b_algo");
    const out = [];
    for (let i = 0; i < items.length && out.length < limit; i++) {
      const item = items[i];
      const h2 = item.querySelector("h2");
      // Bing has used both <h2><a ...> and <a ...><h2>...</h2></a> over time.
      const a = (h2 && h2.closest ? h2.closest("a") : null) ||
        item.querySelector(".b_algoheader a") || item.querySelector("h2 a") ||
        item.querySelector("a[href]");
      if (!a) continue;
      let url = decodeBingLink(a.getAttribute("href") || "");
      if (!isHttpUrl(url) || !isUsefulResult(url)) continue;
      const title = clean(h2 ? h2.textContent : a.textContent);
      if (title.length < 4) continue;
      const ps = item.querySelectorAll("p");
      let snippet = "";
      for (let j = 0; j < ps.length; j++) {
        snippet = clean(ps[j].textContent);
        if (snippet) break;
      }
      const citeEl = item.querySelector("cite");
      out.push(makeResult({
        title,
        url,
        snippet,
        source: citeEl ? citeEl.textContent : hostOf(url),
        engine: "Bing"
      }));
    }
    return dedupe(out);
  }

  function dedupe(list) {
    const seen = {};
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const key = resultKey(list[i].url);
      if (!key || seen[key]) continue;
      seen[key] = 1;
      out.push(list[i]);
    }
    return out;
  }

  const VIDEO_HOSTS = /(^|\.)(bilibili\.com|bilibili\.tv|youtube\.com|youtu\.be|v\.qq\.com|youku\.com|iqiyi\.com|douyin\.com|kuaishou\.com)$/i;
  function preferTextResults(list) {
    const text = [], video = [];
    for (let i = 0; i < list.length; i++) {
      if (VIDEO_HOSTS.test(hostOf(list[i].url))) video.push(list[i]);
      else text.push(list[i]);
    }
    return text.concat(video);
  }

  async function searchWeb(query) {
    const q = clean(query);
    if (!q) throw new Error("先写下想搜索的内容");
    const errors = [];
    const engines = [
      { name: "360 搜索", url: "https://www.so.com/s?q=" + encodeURIComponent(q), parse: parseSo },
      { name: "Bing", url: "https://www.bing.com/search?q=" + encodeURIComponent(q), parse: parseBing }
    ];
    for (let i = 0; i < engines.length; i++) {
      const eng = engines[i];
      try {
        const html = await httpGet(eng.url, true);
        const parsed = preferTextResults(eng.parse(html, 20));
        const results = parsed.slice(0, MAX_RESULTS);
        if (results.length) return { query: q, engine: eng.name, results };
        errors.push(eng.name + "没有返回结果");
      } catch (e) {
        errors.push(eng.name + "：" + ((e && e.message) || "请求失败"));
      }
    }
    throw new Error("没有搜到可用结果（" + clip(errors.join("；"), 160) + "）");
  }

  /* ---------------- readable article extraction ---------------- */
  const SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, SVG: 1, CANVAS: 1, IFRAME: 1,
    OBJECT: 1, EMBED: 1, FORM: 1, BUTTON: 1, INPUT: 1, SELECT: 1, TEXTAREA: 1,
    HEAD: 1, LINK: 1, META: 1
  };
  const BLOCK_TAGS = {
    P: 1, DIV: 1, SECTION: 1, ARTICLE: 1, MAIN: 1, HEADER: 1, FOOTER: 1, ASIDE: 1,
    H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, LI: 1, UL: 1, OL: 1, BLOCKQUOTE: 1,
    PRE: 1, TABLE: 1, TR: 1, BR: 1, HR: 1, DL: 1, DT: 1, DD: 1, FIGCAPTION: 1,
    FIGURE: 1, NAV: 1, TD: 1, TH: 1, CAPTION: 1
  };

  function nodeToText(root) {
    let out = "";
    const walk = (node) => {
      if (node.nodeType === 3) { out += node.nodeValue || ""; return; }
      if (node.nodeType !== 1) return;
      const tag = String(node.nodeName || "").toUpperCase();
      if (SKIP_TAGS[tag]) return;
      if (tag === "BR") { out += "\n"; return; }
      if (BLOCK_TAGS[tag]) out += "\n";
      if (tag === "LI") out += "• ";
      const children = node.childNodes;
      for (let i = 0; i < children.length; i++) walk(children[i]);
      if (BLOCK_TAGS[tag]) out += "\n";
    };
    walk(root);
    return out;
  }

  function tidyText(raw) {
    const lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n").map(l => l.replace(/[ \t]+/g, " ").trim());
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) {
        if (out.length && out[out.length - 1] !== "") out.push("");
        continue;
      }
      if (out.length && out[out.length - 1] === line) continue;
      out.push(line);
    }
    while (out.length && out[out.length - 1] === "") out.pop();
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function extractArticle(html) {
    const src = String(html || "");
    if (!src.trim()) throw new Error("网页内容为空");
    if (/^\s*%PDF-/i.test(src)) throw new Error("这是 PDF 链接，请下载后再作为 PDF 资料添加");
    const doc = new DOMParser().parseFromString(src, "text/html");
    decodeStyleHidden(doc);
    removeNoise(doc);
    // Prefer article-body-like containers; generic `.article` / `.content`
    // wrappers often include sidebars and menus on Chinese tutorial sites.
    const groups = [
      [".article-body", ".article-content", ".markdown-body", ".post-content", ".entry-content", ".rich_media_content"],
      ["article", "main", "[role='main']"],
      [".content", "#content", ".article"]
    ];
    let best = null, bestText = "";
    for (let g = 0; g < groups.length; g++) {
      let groupBest = null, groupText = "";
      for (let s = 0; s < groups[g].length; s++) {
        const nodes = doc.querySelectorAll(groups[g][s]);
        for (let i = 0; i < nodes.length; i++) {
          const t = tidyText(nodeToText(nodes[i]));
          if (t.length > groupText.length) { groupBest = nodes[i]; groupText = t; }
        }
      }
      if (groupText && (!best || groupText.length >= 300)) {
        best = groupBest;
        bestText = groupText;
      }
      if (bestText.length >= 300) break;
    }
    // Many pages wrap the actual body in a div with obfuscated class names.
    // If article/main candidates are tiny, fall back to the cleaned body.
    if ((!best || bestText.length < 200) && doc.body) {
      const bodyText = tidyText(nodeToText(doc.body));
      if (bodyText.length > bestText.length * 1.2) { best = doc.body; bestText = bodyText; }
    }
    if (!bestText) throw new Error("网页没有可提取的正文");
    let h1 = best && best.querySelector ? best.querySelector("h1") : null;
    if (!h1) h1 = doc.querySelector("h1");
    const titleEl = doc.querySelector("title");
    const title = clean(h1 ? h1.textContent : "") || clean(titleEl ? titleEl.textContent : "");
    return { title: clip(title, 160), text: bestText };
  }

  function decodeStyleHidden(doc) {
    const nodes = doc.querySelectorAll("[style]");
    Array.prototype.slice.call(nodes).forEach((n) => {
      const st = String(n.getAttribute("style") || "").toLowerCase();
      if (/display\s*:\s*none|visibility\s*:\s*hidden/.test(st)) {
        try { n.remove(); } catch (e) {}
      }
    });
    const hidden = doc.querySelectorAll("[hidden],[aria-hidden='true']");
    Array.prototype.slice.call(hidden).forEach((n) => {
      try { n.remove(); } catch (e) {}
    });
  }

  function removeNoise(doc) {
    const sel = [
      "script", "style", "noscript", "template", "svg", "canvas", "iframe",
      "object", "embed", "form", "button", "input", "select", "textarea",
      "link", "meta", "nav", "footer", "aside",
      ".comment", ".comments", ".comment-list", ".sidebar", ".side-bar",
      ".share", ".share-bar", ".recommend", ".recommend-list", ".related",
      ".ad", ".ads", ".advert", ".advertisement", ".breadcrumb", ".crumbs",
      ".cookie", ".cookie-notice"
    ].join(",");
    const nodes = doc.querySelectorAll(sel);
    Array.prototype.slice.call(nodes).forEach((n) => {
      try { n.remove(); } catch (e) {}
    });
  }

  async function fetchMaterial(result) {
    if (!result || !isHttpUrl(result.url)) throw new Error("不支持的链接");
    let html = null, why = "";
    try {
      html = await httpGet(result.url, true);
    } catch (e) {
      why = (e && e.message) || "网页请求失败";
    }
    let text = "", title = "";
    if (html) {
      try {
        const article = extractArticle(html);
        text = article.text;
        title = article.title;
      } catch (e) {
        why = (e && e.message) || "网页正文提取失败";
      }
    }
    const snippet = clean(result.snippet || "");
    let fromSnippet = false;
    if (text.length < 120 && snippet.length >= 20) {
      text = snippet;
      fromSnippet = true;
    } else if (text.length < 40) {
      throw new Error(why || "网页正文太少（可能需要登录或由网页脚本生成）");
    }
    let truncated = false;
    if (text.length > MAX_TEXT) { text = text.slice(0, MAX_TEXT); truncated = true; }
    const name = clip(clean(title) || clean(result.title) || hostOf(result.url) || "网页资料", 120);
    return {
      name,
      kind: "web",
      url: result.url,
      source: clip(clean(result.source) || hostOf(result.url), 60),
      text,
      size: text.length,
      truncated,
      fromSnippet,
      engine: result.engine || "",
      snippet
    };
  }

  /* ---------------- search panel UI ---------------- */
  function mount(root, opts) {
    opts = opts || {};
    if (!root) return { refresh: function () {}, focus: function () {} };
    root.innerHTML = `
      <div class="web-search">
        <div class="ws-bar">
          <div class="search-box ws-search-box">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
            <input class="ws-input" placeholder="${esc(opts.placeholder || "搜索概念、教程或案例…")}" autocapitalize="off" autocorrect="off" spellcheck="false">
          </div>
          <button type="button" class="btn small ws-go">搜索</button>
        </div>
        <div class="ws-hint">通过 360 搜索（失败时尝试 Bing）检索公开网页，搜索词会发送给搜索服务，不发送 API Key 或学习记录。选一条后只抓取该网页正文，作为学习资料。</div>
        <div class="ws-status" hidden></div>
        <div class="ws-results"></div>
      </div>`;
    const input = root.querySelector(".ws-input");
    const go = root.querySelector(".ws-go");
    const statusEl = root.querySelector(".ws-status");
    const resultsEl = root.querySelector(".ws-results");
    let seq = 0;
    let lastResults = [];
    let lastEngine = "";

    const setStatus = (text, cls) => {
      if (!statusEl) return;
      if (!text) {
        statusEl.hidden = true;
        statusEl.textContent = "";
        statusEl.className = "ws-status";
        return;
      }
      statusEl.hidden = false;
      statusEl.textContent = text;
      statusEl.className = "ws-status" + (cls ? " " + cls : "");
    };

    function renderResults() {
      if (!resultsEl) return;
      if (!lastResults.length) { resultsEl.innerHTML = ""; return; }
      resultsEl.innerHTML = `<div class="ws-meta">来自 ${esc(lastEngine)} · ${lastResults.length} 条结果</div>` +
        lastResults.map((r, i) => {
          const added = !!(opts.isAdded && opts.isAdded(r.url));
          const host = hostOf(r.url);
          const src = String(r.source || "").replace(/^www\./i, "");
          return `<div class="ws-result${added ? " added" : ""}">
            <div class="ws-result-head">
              <div class="ws-title">${esc(r.title)}</div>
              <button type="button" class="btn small ws-add" data-add="${i}">${added ? "已加入" : "加入资料"}</button>
            </div>
            <div class="ws-source">${esc(!src || src === host ? host : src + " · " + host)}</div>
            ${r.snippet ? `<div class="ws-snippet">${esc(r.snippet)}</div>` : ""}
            <button type="button" class="linkbtn ws-open" data-open="${i}">打开原网页</button>
          </div>`;
        }).join("");
      Array.prototype.forEach.call(resultsEl.querySelectorAll("[data-open]"), (b) => {
        b.onclick = () => { const r = lastResults[Number(b.dataset.open)]; if (r) openUrl(r.url); };
      });
      Array.prototype.forEach.call(resultsEl.querySelectorAll("[data-add]"), (b) => {
        b.onclick = () => addResult(Number(b.dataset.add), b);
      });
    }

    async function addResult(i, btn) {
      const r = lastResults[i];
      if (!r) return;
      if (opts.isAdded && opts.isAdded(r.url)) { toast("这份资料已经加入了"); return; }
      if (opts.checkAdd) {
        const reason = opts.checkAdd();
        if (reason) { toast(reason); return; }
      }
      if (btn && btn.disabled) return;
      if (btn) { btn.disabled = true; btn.textContent = "抓取中…"; }
      try {
        const att = await fetchMaterial(r);
        if (opts.onAdd) await opts.onAdd(att, r);
        if (btn) { btn.disabled = false; btn.textContent = "已加入"; }
        const row = btn && btn.closest ? btn.closest(".ws-result") : null;
        if (row) row.classList.add("added");
        toast(att.fromSnippet ? "网页正文抓取失败，已保存搜索摘要" : "已加入资料");
        if (opts.onChanged) opts.onChanged(att);
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = "加入资料"; }
        toast("加入失败：" + ((e && e.message) || "请求失败"));
      }
    }

    async function runSearch() {
      if (go.disabled) return;
      let q = clean(input ? input.value : "");
      if (!q && opts.fallbackQuery) q = clean(opts.fallbackQuery());
      if (!q) { toast("先写下想搜索的内容"); return; }
      if (input && !clean(input.value)) input.value = q;
      const mine = ++seq;
      go.disabled = true;
      go.textContent = "搜索中…";
      lastResults = [];
      resultsEl.innerHTML = "";
      setStatus("正在联网搜索「" + clip(q, 40) + "」…", "load");
      try {
        const res = await searchWeb(q);
        if (mine !== seq) return;
        lastEngine = res.engine;
        lastResults = res.results;
        setStatus("找到 " + lastResults.length + " 条结果，点击「加入资料」抓取正文。", "");
        renderResults();
      } catch (e) {
        if (mine !== seq) return;
        setStatus("搜索失败：" + ((e && e.message) || "请求失败"), "err");
      } finally {
        if (mine === seq) { go.disabled = false; go.textContent = "搜索"; }
      }
    }

    go.onclick = runSearch;
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); runSearch(); }
      });
    }

    return {
      refresh: renderResults,
      focus: () => { if (input) input.focus(); }
    };
  }

  return {
    search: searchWeb,
    fetchMaterial,
    extractArticle,
    parseSo,
    parseBing,
    mount,
    maxResults: MAX_RESULTS
  };
};
})();
