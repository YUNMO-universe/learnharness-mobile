/* Verifies the 1.4.0 optimisations (still active in later versions):
 * - appearance preference (follow system / light / dark) applies live and survives reload
 * - tablet / landscape layout uses a wide content area with centred reading column
 * - markdown links / images only keep safe schemes
 * - stopping a demo stream settles and re-enables the composer without an error card
 * Requires the same setup as the other uitest scripts (server on 8712, CDP on 9222). */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const PAGE = "http://127.0.0.1:8712/index.html";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = "/tmp/optimize";

const LINK_MD = [
  "[https link](https://example.com) [mail](mailto:a@b.com)",
  "[javascript link](javascript:alert(1)) [file link](file:///etc/passwd)",
  "<a href=\"file:///etc/passwd\">raw file</a> <a href=\"https://example.org\">raw ok</a>",
  "<img src=\"file:///etc/passwd\" alt=\"blocked\">"
].join("\n\n");

const mkSession = (id, phase, learn) => ({
  id, goal: "优化测试", title: "优化测试 " + id, background: "", phase, pace: "standard",
  threads: { learn: learn || [], practice: [] },
  plan: { approach: "", nodes: [{ id: "n1", title: "节点一", deps: [] }], updatedAt: "2026-12-15T00:00:00Z" },
  probeDone: "", probeScope: null, revisit: null,
  graph: { concepts: [], edges: [] }, attachments: [],
  createdAt: "2026-12-15T00:00:00Z", updatedAt: "2026-12-15T00:00:00Z"
});
const mkState = (sessions, settings) => ({
  settings: Object.assign({
    provider: "openai", baseUrl: "https://api.openai.com/v1", apiKey: "sk-test",
    model: "gpt-4o-mini", theme: "system"
  }, settings || {}),
  sessions,
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} }, creator: { messages: [] },
  graphMode: "mobile", graphSettings: null
});

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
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
  const shot = async name => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64"));
  };
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok });
    console.log((ok ? "PASS " : "FAIL ") + name + (detail !== undefined ? " :: " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
    if (!ok) process.exitCode = 1;
  };
  const load = async (state, url) => {
    const target = url || PAGE;
    // Be usable even when this is the first test after Chromium opened about:blank.
    await send("Page.navigate", { url: target });
    await sleep(700);
    await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(state))}); 1`);
    await send("Page.navigate", { url: target });
    await sleep(800);
  };
  const openSettings = async () => {
    await ev(`document.querySelector('.tab[data-view="settings"]').click(); 1`);
    await sleep(250);
  };
  const theme = () => ev(`document.documentElement.dataset.theme`);

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await load(mkState([]));

  /* A. settings: appearance picker + version from the app itself */
  await openSettings();
  const ui = JSON.parse(await ev(`(() => {
    const picker = document.querySelector('#themePicker');
    return JSON.stringify({
      picker: !!picker,
      options: picker ? [...picker.querySelectorAll('[data-theme]')].map(b => b.dataset.theme) : [],
      active: picker ? [...picker.querySelectorAll('.on')].map(b => b.dataset.theme) : [],
      version: (document.querySelector('.form-wrap') || {}).textContent || ''
    });
  })()`));
  check("settings has 3 appearance options", ui.picker && ui.options.join(",") === "system,light,dark", ui.options);
  check("appearance defaults to follow-system", ui.active.join(",") === "system", ui.active);
  check("settings shows version 1.5.0 from appVersion()", /LearnHarness Mobile 1\.5\.0/.test(ui.version));
  await shot("01-settings-appearance");

  await ev(`document.querySelector('#themePicker [data-theme="dark"]').click(); 1`);
  await sleep(450);
  const darkState = JSON.parse(await ev(`JSON.stringify({
    theme: document.documentElement.dataset.theme,
    cached: localStorage.getItem("lh.theme"),
    saved: (JSON.parse(localStorage.getItem("lh.state.v1")).settings || {}).theme
  })`));
  check("choosing dark applies immediately", darkState.theme === "dark", darkState);
  check("dark preference is cached + saved", darkState.cached === "dark" && darkState.saved === "dark", darkState);
  await ev(`document.querySelector('#themePicker [data-theme="light"]').click(); 1`);
  await sleep(150);
  check("choosing light applies immediately", await theme() === "light");
  await ev(`document.querySelector('#themePicker [data-theme="system"]').click(); 1`);
  await sleep(150);
  check("choosing follow-system applies system value", await theme() === "light");

  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await sleep(250);
  check("system dark is followed live", await theme() === "dark");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  await sleep(250);
  check("system light is followed live", await theme() === "light");
  await send("Emulation.setEmulatedMedia", { features: [] });
  await sleep(150);
  await ev(`window.__lhSystemTheme && window.__lhSystemTheme(true); 1`);
  check("native __lhSystemTheme(true) switches to dark", await theme() === "dark");
  await ev(`window.__lhSystemTheme && window.__lhSystemTheme(false); 1`);
  check("native __lhSystemTheme(false) switches to light", await theme() === "light");

  await ev(`document.querySelector('#themePicker [data-theme="dark"]').click(); 1`);
  await sleep(450);
  await send("Page.reload", { ignoreCache: true });
  await sleep(900);
  check("dark preference survives a reload", await theme() === "dark");
  await send("Emulation.setEmulatedMedia", { features: [] });

  /* B. tablet / landscape layout and safe markdown links */
  const linkMsg = {
    id: "a1", role: "assistant", createdAt: "2026-12-15T00:00:00Z",
    text: LINK_MD, blocks: [{ type: "md", text: LINK_MD }]
  };
  const sessions = [
    mkSession("s1", "teach", [linkMsg]),
    mkSession("s2", "probe"), mkSession("s3", "plan"), mkSession("s4", "practice")
  ];
  await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await load(mkState(sessions));
  const home = JSON.parse(await ev(`(() => {
    const list = document.querySelector('#sessList'); const cs = getComputedStyle(list);
    const app = document.querySelector('#app');
    return JSON.stringify({
      display: cs.display,
      cols: cs.gridTemplateColumns.split(' ').filter(Boolean).length,
      appMax: getComputedStyle(app).maxWidth,
      tabJustify: getComputedStyle(document.querySelector('#tabbar')).justifyContent,
      overflow: document.documentElement.scrollWidth <= window.innerWidth
    });
  })()`));
  check("tablet home uses grid with 3 columns at 1024px", home.display === "grid" && home.cols === 3, home);
  check("tablet home is centred instead of edge-to-edge", home.appMax === "1240px", home.appMax);
  check("no horizontal overflow on tablet", home.overflow);
  await shot("02-tablet-home");

  await ev(`document.querySelector('.sess').click(); 1`);
  await sleep(350);
  const conv = JSON.parse(await ev(`(() => {
    const t = document.querySelector('#thread').getBoundingClientRect();
    const m = document.querySelector('#main').getBoundingClientRect();
    const c = document.querySelector('.composer-inner').getBoundingClientRect();
    const app = document.querySelector('#app').getBoundingClientRect();
    const bar = document.querySelector('#tabbar');
    return JSON.stringify({
      threadW: Math.round(t.width),
      threadCentered: Math.abs((t.left + t.width / 2) - (m.left + m.width / 2)) < 2,
      composerW: Math.round(c.width),
      appW: Math.round(app.width), appCentered: Math.abs((app.left + app.width / 2) - window.innerWidth / 2) < 2,
      tabJustify: getComputedStyle(bar).justifyContent
    });
  })()`));
  check("classroom thread is a centred reading column", conv.threadW <= 861 && conv.threadCentered && conv.threadW >= 700, conv);
  check("composer is limited to the reading column", conv.composerW <= 861 && conv.composerW >= 700, conv.composerW);
  check("tablet app column is centred", conv.appCentered && conv.appW <= 1240, conv);
  await shot("03-tablet-classroom");

  const links = JSON.parse(await ev(`JSON.stringify({
    hrefs: [...document.querySelectorAll('.msg.assistant a')].map(a => a.getAttribute('href')),
    imgs: [...document.querySelectorAll('.msg.assistant img')].map(i => i.getAttribute('src'))
  })`));
  const badHrefs = (links.hrefs || []).filter(h => h && !/^(https?:|mailto:|#)/i.test(h));
  const badSrcs = (links.imgs || []).filter(s => s && !/^(https?:|data:image\/)/i.test(s));
  check("unsafe link schemes are stripped from rendered markdown", badHrefs.length === 0 && (links.hrefs || []).some(h => /^https:\/\//.test(h || "")), links);
  check("unsafe image sources are stripped", badSrcs.length === 0 && (links.imgs || []).every(s => s === null || /^(https?:|data:image\/)/i.test(s)), links.imgs);

  /* C. stopping a stream leaves a usable composer and keeps the partial answer */
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  const streamState = mkState([mkSession("s1", "teach", [
    { id: "u0", role: "user", createdAt: "2026-12-15T00:00:00Z", text: "我想学自由落体" }
  ])]);
  await load(streamState, PAGE + "?demo=1");
  await ev(`document.querySelector('.sess').click(); 1`);
  await sleep(300);
  await ev(`document.querySelector('#input').value = "继续讲一步"; 1`);
  await ev(`document.querySelector('#sendBtn').click(); 1`);
  const gotStop = await waitFor(`!!document.querySelector('#stopBtn')`, 3000);
  await sleep(500);
  const mid = JSON.parse(await ev(`JSON.stringify({
    stop: !!document.querySelector('#stopBtn'),
    streamingText: ((document.querySelector('.msg.assistant .md') || {}).textContent || ''),
    sendDisabled: document.querySelector('#sendBtn').disabled
  })`));
  check("demo stream is active before stopping", gotStop && mid.stop && mid.streamingText.length > 0, mid);
  await ev(`(() => { const b = document.querySelector('#stopBtn'); if (b) b.click(); return !!b; })()`);
  await sleep(450);
  const stopped = JSON.parse(await ev(`JSON.stringify({
    sendDisabled: document.querySelector('#sendBtn').disabled,
    hint: (document.querySelector('#composerHint') || {}).textContent || '',
    errorCards: document.querySelectorAll('[data-retry]').length,
    lastRole: (() => { const st = JSON.parse(localStorage.getItem('lh.state.v1')); const th = st.sessions[0].threads.learn; return th[th.length - 1].role; })(),
    lastText: (() => { const st = JSON.parse(localStorage.getItem('lh.state.v1')); const th = st.sessions[0].threads.learn; return th[th.length - 1].text; })(),
    caret: document.querySelectorAll('.caret').length
  })`));
  check("stop re-enables sending and clears the busy hint", stopped.sendDisabled === false && stopped.hint.trim() === "", stopped);
  check("stop keeps partial answer without an error card", stopped.errorCards === 0 && stopped.lastRole === "assistant" && stopped.lastText.length > 0 && stopped.caret === 0, stopped);
  await shot("04-stopped-stream");

  console.log("optimize results:", results.filter(r => r.ok).length + "/" + results.length, "passed");
  console.log("JS errors:", errs.length ? errs : "none");
  if (errs.length) process.exitCode = 1;
  ws.close();
})();
