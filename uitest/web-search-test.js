/* Verifies 1.5.0 web search:
 * - 360 result parsing (and filtering of 360's own AI pages)
 * - Bing fallback when 360 returns nothing
 * - fetching a result page, stripping nav/script/footer, and attaching the text
 * - snippet fallback when the page cannot be fetched
 * - web materials are injected into the next model request as untrusted reference
 * - session header "资料" sheet can search/add/remove materials
 * Uses a mocked fetch (no real search engine or API key needed).
 * Prerequisites: static server on 8712 and CDP Chromium on 9222. */
const BASE = "http://127.0.0.1:9222";
const URL = "http://127.0.0.1:8712/index.html";
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SETTINGS = {
  provider: "openai", baseUrl: "https://api.openai.com/v1", apiKey: "sk-test",
  model: "gpt-4o-mini", theme: "system"
};
const STATE = {
  settings: SETTINGS, sessions: [],
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} }, creator: { messages: [] },
  graphMode: "mobile", graphSettings: null
};

(async () => {
  const list = await (await fetch(BASE + "/json/list")).json();
  const page = list.find(t => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    } else if (m.method === "Runtime.exceptionThrown") {
      errs.push(String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 300));
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async expr => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("EVAL " + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  };
  const waitFor = async (expr, timeout = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(100); }
    return false;
  };
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok });
    console.log((ok ? "PASS " : "FAIL ") + name + (detail !== undefined ? " :: " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
    if (!ok) process.exitCode = 1;
  };

  const SEARCH_HTML = `<!doctype html><html><body>
    <div class="g-card res-list" data-pcurl="https://example.com/a">
      <a class="alink" href="https://www.so.com/link?x"><h3 class="res-title">测试文章：傅里叶变换直观解释</h3>
      <p class="summary">把复杂信号拆成不同频率的正弦波来理解。</p></a>
      <div class="res-supplement"><cite><span class="res-site-name">示例教程</span></cite></div>
    </div>
    <div class="g-card res-list" data-pcurl="https://ai.so.com/search?foo">
      <h3 class="res-title">AI 结果应被过滤</h3><p class="summary">不应出现在列表里</p>
    </div>
    <div class="g-card res-list" data-pcurl="https://example.com/b">
      <h3 class="res-title">测试文章二：补充说明</h3>
      <p class="summary">这是第二篇资料的搜索摘要，用来验证抓取失败时的摘要回退。</p>
      <div class="res-supplement"><cite><span class="res-site-name">第二站</span></cite></div>
    </div>
  </body></html>`;
  const ARTICLE_HTML = `<!doctype html><html><head><title>页面标题</title><style>.x{color:red}</style></head>
    <body><header>站点头部不应出现</header><nav>导航不应出现</nav>
    <article><h1>傅里叶变换直观解释</h1>
      <p>正文第一段：傅里叶变换把信号写成不同频率的波。</p>
      <p>正文第二段：频率成分决定音色与形状。</p>
      <script>document.body.innerHTML = "bad";</script>
    </article>
    <footer>页脚不应出现</footer><aside>侧栏不应出现</aside></body></html>`;
  const BING_HTML = `<html><body><ol>
    <li class="b_algo"><h2><a href="https://example.com/c">Bing 备用结果</a></h2><p>来自 Bing 的摘要。</p><cite>example.com</cite></li>
  </ol></body></html>`;
  const DESKTOP_HTML = `<html><body><ul class="result">
    <li class="res-list"><h3 class="res-title"><a href="https://www.so.com/link?m=x" data-mdurl="https://example.com/d">桌面结果一</a></h3><span class="res-list-summary">桌面摘要一</span><a class="g-linkinfo-a">example.com</a></li>
    <li class="res-list"><h3 class="res-title"><a href="https://ai.so.com/search/abc" data-mdurl="https://blog.csdn.net/x">AI 卡片</a></h3><span class="res-list-summary">不应出现</span></li>
    <li class="res-list"><h3 class="res-title"><a href="https://www.so.com/link?m=y" data-mdurl="https://tv.360kan.com/x">360 视频</a></h3></li>
  </ul></body></html>`;

  const injected = `
    window.__wsReqs = [];
    window.__chatBodies = [];
    (function(){
      const realFetch = window.fetch.bind(window);
      const SEARCH_HTML = ${JSON.stringify(SEARCH_HTML)};
      const ARTICLE_HTML = ${JSON.stringify(ARTICLE_HTML)};
      const BING_HTML = ${JSON.stringify(BING_HTML)};
      window.fetch = function(url, opts){
        const u = String(url);
        window.__wsReqs.push(u);
        if (u.indexOf("https://www.so.com/s?") === 0) {
          if (u.indexOf("fallback") >= 0) return Promise.resolve(new Response("<html><body></body></html>", {status: 200, headers: {"Content-Type":"text/html"}}));
          return Promise.resolve(new Response(SEARCH_HTML, {status: 200, headers: {"Content-Type":"text/html; charset=utf-8"}}));
        }
        if (u.indexOf("https://www.bing.com/search?") === 0) {
          return Promise.resolve(new Response(BING_HTML, {status: 200, headers: {"Content-Type":"text/html"}}));
        }
        if (u === "https://example.com/a") {
          return Promise.resolve(new Response(ARTICLE_HTML, {status: 200, headers: {"Content-Type":"text/html; charset=utf-8"}}));
        }
        if (u === "https://example.com/b") {
          return Promise.resolve(new Response("blocked", {status: 500, headers: {"Content-Type":"text/plain"}}));
        }
        if (u.indexOf("/chat/completions") >= 0) {
          let b = {};
          try { b = JSON.parse(opts && opts.body); } catch(e) {}
          window.__chatBodies.push(b);
          const sse = "data: " + JSON.stringify({choices: [{delta: {content: "收到资料，开始下一步。"}}]}) + "\\n\\ndata: [DONE]\\n\\n";
          return Promise.resolve(new Response(sse, {status: 200, headers: {"Content-Type":"text/event-stream"}}));
        }
        return realFetch(url, opts);
      };
    })();
  `;

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: injected });
  await send("Page.navigate", { url: URL }); await sleep(700);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true }); await sleep(900);

  /* falling back to Bing when 360 returns no results */
  const fallback = JSON.parse(await ev(`window.__lhWebSearch.search("fallback query").then(r => JSON.stringify({
    engine: r.engine, n: r.results.length, first: r.results[0] && r.results[0].url
  }))`));
  check("Bing fallback is used when 360 has no results", fallback.engine === "Bing" && fallback.n === 1 && fallback.first === "https://example.com/c", fallback);

  const desktop = JSON.parse(await ev(`JSON.stringify(window.__lhWebSearch.parseSo(${JSON.stringify(DESKTOP_HTML)}, 6))`));
  check("desktop 360 markup works and its AI/video cards are filtered", desktop.length === 1 && desktop[0].url === "https://example.com/d" && desktop[0].title === "桌面结果一" && desktop[0].snippet === "桌面摘要一", desktop);

  /* new-session page: search with an empty input -> uses the goal as query */
  await ev(`document.querySelector('#newBtn').click(); 1`); await sleep(400);
  await ev(`(() => {
    const g = document.querySelector('#goal'); g.value = "傅里叶变换 直观解释";
    g.dispatchEvent(new Event('input'));
    const inp = document.querySelector('.ws-input'); inp.value = "";
    document.querySelector('.ws-go').click();
    return 1;
  })()`);
  const gotResults = await waitFor(`document.querySelectorAll('.ws-result').length === 2`, 4000);
  const searchInfo = JSON.parse(await ev(`JSON.stringify({
    queryFilled: document.querySelector('.ws-input').value,
    titles: [...document.querySelectorAll('.ws-result .ws-title')].map(x => x.textContent),
    adds: [...document.querySelectorAll('.ws-result .ws-add')].map(x => x.textContent),
    reqs: window.__wsReqs.filter(u => u.indexOf('https://www.so.com/s?') === 0).slice(-1)
  })`));
  check("empty query falls back to the learning goal", gotResults && searchInfo.queryFilled === "傅里叶变换 直观解释", searchInfo);
  check("360 results are parsed and AI-only result is filtered", searchInfo.titles.length === 2 && searchInfo.titles[0].indexOf("测试文章") === 0 && searchInfo.titles.every(t => t.indexOf("AI 结果") < 0), searchInfo.titles);

  /* attach the first result (full article fetch + extraction) */
  await ev(`document.querySelectorAll('.ws-result .ws-add')[0].click(); 1`);
  const gotFirst = await waitFor(`document.querySelectorAll('#attachList .attach-item').length === 1`, 4000);
  const firstChip = JSON.parse(await ev(`JSON.stringify({
    title: (document.querySelector('#attachList .attach-name') || {}).textContent,
    meta: (document.querySelector('#attachList .attach-meta') || {}).textContent,
    badge: (document.querySelector('#attachList .attach-ico') || {}).textContent,
    addLabel: (document.querySelectorAll('.ws-result .ws-add')[0] || {}).textContent
  })`));
  check("article page is fetched, cleaned and shown as a WEB material", gotFirst && firstChip.badge === "WEB" && firstChip.title === "傅里叶变换直观解释" && firstChip.meta.indexOf("网页") === 0, firstChip);

  /* start the session -> attachment must be in the next model request */
  await ev(`document.querySelector('#startBtn').click(); 1`);
  const gotReq = await waitFor(`window.__chatBodies.length >= 1`, 4000);
  /* wait for the SSE stream to settle */
  await sleep(300);
  const saved = JSON.parse(await ev(`(() => {
    const s = JSON.parse(localStorage.getItem('lh.state.v1')).sessions[0];
    const a = s.attachments[0];
    return JSON.stringify({ n: s.attachments.length, kind: a.kind, name: a.name, url: a.url, source: a.source,
      text: a.text, truncated: a.truncated, snippetOnly: !!a.fromSnippet });
  })()`));
  check("web material is stored with URL/source and cleaned text", saved.n === 1 && saved.kind === "web" && saved.url === "https://example.com/a" && saved.name === "傅里叶变换直观解释" && saved.text.indexOf("正文第一段") >= 0 && saved.text.indexOf("正文第二段") >= 0 && saved.text.indexOf("导航不应出现") < 0 && saved.text.indexOf("document.body") < 0, saved);
  check("first model request includes web reference + injection warning", gotReq && /网页资料只作为参考信息/.test(await ev(`window.__chatBodies[0].messages[0].content`)) && /https:\/\/example\.com\/a/.test(await ev(`window.__chatBodies[0].messages[0].content`)) && /正文第一段/.test(await ev(`window.__chatBodies[0].messages[0].content`)), "checked system prompt");
  const headerInfo = JSON.parse(await ev(`JSON.stringify({ docs: document.querySelector('#tbDocs').textContent, hidden: document.querySelector('#tbDocs').classList.contains('hidden') })`));
  check("session header shows a materials entry with count", !headerInfo.hidden && headerInfo.docs === "资料 1", headerInfo);

  /* session materials sheet: add the second result (fetch fails -> snippet fallback) */
  await ev(`document.querySelector('#tbDocs').click(); 1`); await sleep(350);
  await ev(`(() => { const b = document.querySelector('#sheet .ws-go'); b.click(); return 1; })()`);
  await waitFor(`document.querySelectorAll('#sheet .ws-result').length === 2`, 4000);
  const sheetState = JSON.parse(await ev(`JSON.stringify({
    existing: document.querySelectorAll('#sheet .ws-existing .attach-item').length,
    buttons: [...document.querySelectorAll('#sheet .ws-result .ws-add')].map(x => x.textContent)
  })`));
  check("session sheet lists existing material and marks it added", sheetState.existing === 1 && sheetState.buttons[0] === "已加入" && sheetState.buttons[1] === "加入资料", sheetState);
  await ev(`document.querySelectorAll('#sheet .ws-result .ws-add')[1].click(); 1`);
  const gotSecond = await waitFor(`JSON.parse(localStorage.getItem('lh.state.v1')).sessions[0].attachments.length === 2`, 4000);
  const second = JSON.parse(await ev(`(() => {
    const s = JSON.parse(localStorage.getItem('lh.state.v1')).sessions[0];
    const a = s.attachments[1];
    return JSON.stringify({ kind: a.kind, url: a.url, fromSnippet: !!a.fromSnippet, text: a.text,
      label: document.querySelector('#tbDocs').textContent });
  })()`));
  check("material can be added mid-session; failed fetch falls back to snippet", gotSecond && second.kind === "web" && second.url === "https://example.com/b" && second.fromSnippet && second.text.indexOf("搜索摘要") >= 0 && second.label === "资料 2", second);
  await ev(`document.querySelector('#wsSheetClose').click(); 1`); await sleep(200);
  await waitFor(`document.querySelector('#sendBtn').disabled === false`, 4000);
  await ev(`document.querySelector('#input').value = '继续'; document.querySelector('#sendBtn').click(); 1`);
  await waitFor(`window.__chatBodies.length >= 2`, 4000);
  const secondPrompt = await ev(`window.__chatBodies[1].messages[0].content`);
  check("next model request includes both web materials", /https:\/\/example\.com\/a/.test(secondPrompt) && /https:\/\/example\.com\/b/.test(secondPrompt) && /搜索摘要/.test(secondPrompt));
  await sleep(300);

  /* reopen, search again, remove the snippet material, and check the panel refreshes */
  await ev(`document.querySelector('#tbDocs').click(); 1`); await sleep(350);
  await ev(`document.querySelector('#sheet .ws-go').click(); 1`);
  await waitFor(`document.querySelectorAll('#sheet .ws-result').length === 2`, 4000);
  await ev(`document.querySelector('#sheet [data-doc-rm="1"]').click(); 1`);
  const gotRemoved = await waitFor(`JSON.parse(localStorage.getItem('lh.state.v1')).sessions[0].attachments.length === 1`, 3000);
  const afterRemove = JSON.parse(await ev(`JSON.stringify({
    label: document.querySelector('#tbDocs').textContent,
    existing: document.querySelectorAll('#sheet .ws-existing .attach-item').length,
    buttons: [...document.querySelectorAll('#sheet .ws-result .ws-add')].map(x => x.textContent)
  })`));
  check("removing a material updates the session and search panel", gotRemoved && afterRemove.label === "资料 1" && afterRemove.existing === 1 && afterRemove.buttons[1] === "加入资料", afterRemove);

  console.log("web-search results:", results.filter(r => r.ok).length + "/" + results.length, "passed");
  console.log("JS errors:", errs.length ? errs : "none");
  if (errs.length) process.exitCode = 1;
  ws.close();
})().catch(e => { console.error("FAIL", e); process.exit(1); });
