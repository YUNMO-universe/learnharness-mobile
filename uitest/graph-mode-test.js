/* Verifies the knowledge-graph view switch (concise list view vs desktop-style canvas):
 * mode bar, desktop canvas render (nodes/edges/regions/cluster labels),
 * tap card, search, cluster filter, settings panel, chains overlay, zoom/fit,
 * back key layering, persistence, dark theme, cleanup on leaving, empty state. */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = "/tmp/gmode";

const SETTINGS = { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "", model: "deepseek-flash", deepseekThinking: false };
const S1 = {
  id: "s-mech", goal: "理解牛顿力学", title: "牛顿力学", background: "", phase: "teach", pace: "standard", probeDone: "ok",
  plan: { approach: "", nodes: [] },
  graph: {
    concepts: [
      { id: "inertia", title: "惯性", summary: "物体保持原有运动状态的性质。" },
      { id: "force", title: "力", summary: "改变物体运动状态的原因。" },
      { id: "newton2", title: "牛顿第二定律", summary: "F = ma，合外力决定加速度。" },
      { id: "newton3", title: "作用力与反作用力", summary: "大小相等、方向相反、作用在不同物体上。" },
      { id: "friction", title: "摩擦力", summary: "阻碍相对运动或相对运动趋势的力。" }
    ],
    edges: [
      { from: "force", to: "newton2" }, { from: "inertia", to: "newton2" },
      { from: "newton3", to: "friction" }, { from: "newton2", to: "friction" }
    ]
  },
  threads: { learn: [], practice: [] }, attachments: [],
  createdAt: "2026-12-14T10:00:00Z", updatedAt: "2026-12-14T10:00:00Z"
};
const S2 = {
  id: "s-energy", goal: "理解能量守恒", title: "能量与功", background: "", phase: "teach", pace: "standard", probeDone: "ok",
  plan: { approach: "", nodes: [] },
  graph: {
    concepts: [
      { id: "work", title: "功", summary: "力在位移上的累积效果。" },
      { id: "ke", title: "动能", summary: "物体由于运动而具有的能量。" },
      { id: "pe", title: "势能", summary: "由位置或形变决定的能量。" },
      { id: "mech", title: "机械能守恒", summary: "只有重力或弹力做功时机械能不变。" },
      { id: "energy", title: "能量守恒定律", summary: "能量既不会凭空产生，也不会凭空消失。" }
    ],
    edges: [
      { from: "work", to: "ke" }, { from: "ke", to: "mech" },
      { from: "pe", to: "mech" }, { from: "mech", to: "energy" }
    ]
  },
  threads: { learn: [], practice: [] }, attachments: [],
  createdAt: "2026-12-14T11:00:00Z", updatedAt: "2026-12-14T11:00:00Z"
};
const mkState = (sessions, extra) => Object.assign({
  settings: SETTINGS, sessions,
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} }, creator: { messages: [] }, activeId: null, view: "home"
}, extra || {});

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const list = await (await fetch(BASE + "/json/list")).json();
  const page = list.find(t => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method === "Runtime.exceptionThrown") errs.push(String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("EVAL " + JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result.value;
  };
  const waitFor = async (expr, timeout = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(80); } return false; };
  const shot = async name => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64"));
  };
  const load = async state => {
    await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(state))}); 1`);
    await send("Page.reload", { ignoreCache: true });
    await sleep(800);
  };
  const openGraph = async () => { await ev(`document.querySelector('.tab[data-view="graph"]').click(); 1`); await sleep(600); };

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__errors = []; window.addEventListener("error", e => window.__errors.push(String(e.message || e)));` });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" }); await sleep(600);

  /* ---------- A) default: concise (mobile) mode with view switch ---------- */
  await load(mkState([S1, S2]));
  await openGraph();
  console.log("A1) default mobile:", await ev(`JSON.stringify({
    mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode,
    bar: !!document.querySelector("#gmodeBar"),
    active: (document.querySelector(".gmode-btn.on")||{}).textContent,
    btns: [...document.querySelectorAll(".gmode-btn")].map(b => b.textContent + (b.classList.contains("on") ? "*" : "")),
    svg: !!document.querySelector("#graphCanvas"),
    items: document.querySelectorAll(".gitem").length,
    canvas: !!document.querySelector("#g2Canvas"),
    graphOn: document.querySelector("#main").classList.contains("graph-on"),
    hint: (document.querySelector(".gmode-hint")||{}).textContent
  })`));
  await shot("01-mobile-mode");

  /* ---------- B) switch to desktop mode ---------- */
  await ev(`document.querySelector('.gmode-btn[data-gmode="desktop"]').click(); 1`);
  await sleep(500);
  await waitFor(`window.__lhGraph && window.__lhGraph.info() && window.__lhGraph.info().nodes.length === 10`);
  await sleep(350);
  console.log("B1) desktop shell:", await ev(`(()=>{const i=window.__lhGraph.info(); const st=document.querySelector("#g2Stage").getBoundingClientRect(); return JSON.stringify({
    mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode, nodes: i.nodes.length, edges: i.edges.length, clusters: i.clusters.map(c => c.label),
    canvas: !!document.querySelector("#g2Canvas"), graphOn: document.querySelector("#main").classList.contains("graph-on"),
    stage: { w: Math.round(st.width), h: Math.round(st.height) }, kFit: Math.round(i.kFit * 1000) / 1000,
    bar: !!document.querySelector("#g2Screen") || !!document.querySelector(".g2-screen > #gmodeBar"),
    barInScreen: !!document.querySelector(".g2-screen > #gmodeBar"),
    active: (document.querySelector(".gmode-btn.on")||{}).textContent,
    foot: document.querySelector("#g2Foot").textContent,
    svgGone: !document.querySelector("#graphCanvas"), itemsGone: !document.querySelector(".gitem")
  });})()`));
  console.log("B2) canvas painted:", await ev(`(()=>{const c=document.querySelector("#g2Canvas"); const x=c.getContext("2d"); const d=x.getImageData(0,0,c.width,c.height).data; let n=0; for(let i=3;i<d.length;i+=4) if(d[i]>0) n++; return JSON.stringify({w:c.width,h:c.height,painted:n});})()`));
  await shot("02-desktop-mode");

  /* ---------- C) tap a node → detail card ---------- */
  const tap = await ev(`(()=>{const i=window.__lhGraph.info(); const n=i.nodes.find(n=>n.label==="牛顿第二定律"); const r=i.rect; return JSON.stringify({x:r.left+n.screenX, y:r.top+n.screenY});})()`);
  const tp = JSON.parse(tap);
  await ev(`(()=>{const c=document.querySelector("#g2Canvas"); const o={bubbles:true,clientX:${tp.x},clientY:${tp.y},pointerId:1,pointerType:"touch",isPrimary:true};
    c.dispatchEvent(new PointerEvent("pointerdown",o)); c.dispatchEvent(new PointerEvent("pointerup",o)); return 1;})()`);
  await sleep(250);
  console.log("C1) node card:", await ev(`(()=>{const i=window.__lhGraph.info(); const c=document.querySelector("#g2Card"); return JSON.stringify({
    selected: i.selected, cardOpen: i.cardOpen, hidden: c.classList.contains("hidden"),
    name: (c.querySelector(".g2-card-name")||{}).textContent,
    stmt: (c.querySelector(".g2-card-stmt")||{}).textContent,
    src: (c.querySelector(".g2-card-src span")||{}).textContent,
    inStage: c.getBoundingClientRect().width > 100 && c.getBoundingClientRect().height > 60
  });})()`));
  await shot("03-node-card");

  /* ---------- D) search filter ---------- */
  await ev(`(()=>{const s=document.querySelector("#g2Search"); s.value="能量"; s.dispatchEvent(new Event("input",{bubbles:true})); return 1;})()`);
  await sleep(200);
  console.log("D1) search 能量:", await ev(`JSON.stringify({visible: window.__lhGraph.info().visibleCount, cardOpen: window.__lhGraph.info().cardOpen, clearShown: !document.querySelector("#g2Clear").classList.contains("hidden"), foot: document.querySelector("#g2Foot").textContent})`));
  await shot("04-search");
  await ev(`(()=>{const s=document.querySelector("#g2Search"); s.value="zzzz-no-such"; s.dispatchEvent(new Event("input",{bubbles:true})); return 1;})()`);
  await sleep(200);
  console.log("D2) search none:", await ev(`JSON.stringify({visible: window.__lhGraph.info().visibleCount, noMatch: window.__lhGraph.info().noMatch, hidden: document.querySelector("#g2NoMatch").classList.contains("hidden")})`));
  await ev(`document.querySelector("#g2Clear").click(); 1`); await sleep(200);
  console.log("D3) cleared:", await ev(`JSON.stringify({visible: window.__lhGraph.info().visibleCount, noMatch: window.__lhGraph.info().noMatch, q: document.querySelector("#g2Search").value})`));

  /* ---------- E) cluster chip filter + cluster labels ---------- */
  await ev(`[...document.querySelectorAll(".g2-chip-filter")].find(b => b.dataset.f === "s-energy").click(); 1`);
  await sleep(350);
  console.log("E1) filter s-energy:", await ev(`(()=>{const i=window.__lhGraph.info(); return JSON.stringify({nodes:i.nodes.map(n=>n.label), clusters:i.clusters.map(c=>c.label), chips:[...document.querySelectorAll(".g2-chip-filter")].map(b=>b.textContent.trim()+(b.classList.contains("on")?"*":"")), painted:(()=>{const c=document.querySelector("#g2Canvas"); const x=c.getContext("2d"); const d=x.getImageData(0,0,c.width,c.height).data; let n=0; for(let k=3;k<d.length;k+=4) if(d[k]>0) n++; return n>0;})()});})()`));
  await shot("05-cluster-filter");
  await ev(`[...document.querySelectorAll(".g2-chip-filter")].find(b => b.dataset.f === "all").click(); 1`);
  await sleep(350);
  console.log("E2) back to all:", await ev(`JSON.stringify({nodes: window.__lhGraph.info().nodes.length, clusters: window.__lhGraph.info().clusters.length})`));

  /* ---------- F) settings panel ---------- */
  await ev(`document.querySelector("#g2SettingsBtn").click(); 1`); await sleep(220);
  console.log("F1) panel open:", await ev(`(()=>{const p=document.querySelector("#g2Panel"); return JSON.stringify({panelOpen: window.__lhGraph.info().panelOpen, hidden: p.classList.contains("hidden"), rows: p.querySelectorAll("input[type=range]").length, toggles: p.querySelectorAll("input[type=checkbox]").length, title: (p.querySelector(".g2-set-title")||{}).textContent, visible: p.getBoundingClientRect().width>150});})()`));
  await shot("06-settings");
  await ev(`(()=>{const r=document.querySelector('#g2Panel input[data-set="nodeSize"]'); r.value="3.2"; r.dispatchEvent(new Event("input",{bubbles:true})); return 1;})()`);
  await sleep(300);
  console.log("F2) nodeSize changed:", await ev(`JSON.stringify({val: document.querySelector('#g2Panel [data-val="nodeSize"]').textContent, saved: (JSON.parse(localStorage.getItem("lh.state.v1")).graphSettings || {}).nodeSize})`));
  await shot("07-settings-larger");
  await ev(`(()=>{const r=document.querySelector('#g2Panel input[data-set="labelZoomInv"]'); r.value="1.8"; r.dispatchEvent(new Event("input",{bubbles:true})); return 1;})()`);
  await sleep(450);
  console.log("F3) label zoom:", await ev(`JSON.stringify({text: document.querySelector('#g2Panel [data-val="labelZoom"]').textContent, saved: JSON.parse(localStorage.getItem("lh.state.v1")).graphSettings.labelZoom})`));
  await ev(`(()=>{const c=document.querySelector('#g2Panel input[data-toggle="regions"]'); c.click(); return 1;})()`);
  await sleep(450);
  console.log("F4) regions off:", await ev(`JSON.stringify({saved: JSON.parse(localStorage.getItem("lh.state.v1")).graphSettings.regions})`));
  await ev(`document.querySelector("#g2SetReset").click(); 1`); await sleep(250);
  console.log("F5) reset:", await ev(`JSON.stringify({saved: JSON.parse(localStorage.getItem("lh.state.v1")).graphSettings, nodeSize: document.querySelector('#g2Panel [data-val="nodeSize"]').textContent, regionsChecked: document.querySelector('#g2Panel input[data-toggle="regions"]').checked})`));
  await ev(`document.querySelector("#g2SettingsBtn").click(); 1`); await sleep(150);

  /* ---------- G) chains overlay ---------- */
  await ev(`document.querySelector("#g2ChainsBtn").click(); 1`); await sleep(280);
  console.log("G1) chains open:", await ev(`(()=>{const i=window.__lhGraph.info(); const ov=document.querySelector("#g2ChainsOverlay"); return JSON.stringify({overlayOpen:i.overlayOpen, rows:i.overlayRows, hidden:ov.classList.contains("hidden"), groups:ov.querySelectorAll(".g2-chain-group").length, fullCover: (()=>{const a=ov.getBoundingClientRect(), b=document.querySelector("#g2Stage").getBoundingClientRect(); return a.width>=b.width-1 && a.height>=b.height;})(), propTexts:[...ov.querySelectorAll(".g2-prop")].slice(0,6).map(b=>b.textContent)});})()`));
  await shot("08-chains");
  await ev(`(()=>{const inp=document.querySelector("#g2ChainSearch"); inp.value="动能"; inp.dispatchEvent(new Event("input",{bubbles:true})); return 1;})()`);
  await sleep(200);
  console.log("G2) chain search 动能:", await ev(`JSON.stringify({rows: window.__lhGraph.info().overlayRows, texts: [...document.querySelectorAll(".g2-chain-row")].map(r=>r.textContent.replace(/\\s+/g," ").trim()).slice(0,4)})`));
  await ev(`document.querySelector("#g2ChainsClose").click(); 1`); await sleep(200);
  console.log("G3) chains closed:", await ev(`JSON.stringify({overlayOpen: window.__lhGraph.info().overlayOpen, hidden: document.querySelector("#g2ChainsOverlay").classList.contains("hidden")})`));

  /* ---------- H) camera: wheel zoom, fit button, tap-empty dismiss ---------- */
  const camBefore = JSON.parse(await ev(`JSON.stringify(window.__lhGraph.info().camera)`));
  await ev(`(()=>{const c=document.querySelector("#g2Canvas"); const r=c.getBoundingClientRect(); c.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,deltaY:-600,clientX:r.left+r.width/2,clientY:r.top+r.height/2})); return 1;})()`);
  await sleep(250);
  const camZoom = JSON.parse(await ev(`JSON.stringify(window.__lhGraph.info().camera)`));
  await ev(`document.querySelector("#g2FitBtn").click(); 1`); await sleep(250);
  const camFit = JSON.parse(await ev(`JSON.stringify(window.__lhGraph.info().camera)`));
  const kFitNow = await ev(`window.__lhGraph.info().kFit`);
  const footAfterFit = await ev(`document.querySelector("#g2Foot").textContent`);
  console.log("H1) camera:", JSON.stringify({ zoomed: camZoom.k > camBefore.k * 1.1, fitK: Math.round(camFit.k * 1000) / 1000, kFit: Math.round(kFitNow * 1000) / 1000, fitMatches: Math.abs(camFit.k - kFitNow) < 1e-6, foot: footAfterFit }));

  /* ---------- I) back key layering: card → home ---------- */
  await ev(`(()=>{const i=window.__lhGraph.info(); const n=i.nodes[0]; const r=i.rect; const c=document.querySelector("#g2Canvas"); const o={bubbles:true,clientX:r.left+n.screenX,clientY:r.top+n.screenY,pointerId:2,pointerType:"touch",isPrimary:true}; c.dispatchEvent(new PointerEvent("pointerdown",o)); c.dispatchEvent(new PointerEvent("pointerup",o)); return 1;})()`);
  await sleep(200);
  const b1 = await ev(`JSON.stringify({cardOpen: window.__lhGraph.info().cardOpen, view: document.querySelector(".tab.active").dataset.view})`);
  await ev(`window.__lhBack(); 1`); await sleep(200);
  const b2 = await ev(`JSON.stringify({cardOpen: window.__lhGraph.info() ? window.__lhGraph.info().cardOpen : null, view: document.querySelector(".tab.active").dataset.view, stillDesktop: !!document.querySelector("#g2Canvas")})`);
  await ev(`window.__lhBack(); 1`); await sleep(250);
  const b3 = await ev(`JSON.stringify({view: document.querySelector(".tab.active").dataset.view, graphOn: document.querySelector("#main").classList.contains("graph-on"), canvasGone: !document.querySelector("#g2Canvas")})`);
  console.log("I1) back layering:", JSON.stringify({ b1: JSON.parse(b1), b2: JSON.parse(b2), b3: JSON.parse(b3) }));

  /* ---------- J) persistence across reload + switch back to mobile ---------- */
  await openGraph(); await sleep(500);
  await ev(`document.querySelector('.gmode-btn[data-gmode="desktop"]').click(); 1`); await sleep(500);
  await ev(`(()=>{document.querySelector("#g2SettingsBtn").click(); return 1})()`); await sleep(250);
  await ev(`(()=>{const r=document.querySelector('#g2Panel input[data-set="edgeWidth"]'); r.value="2"; r.dispatchEvent(new Event("input",{bubbles:true})); return 1;})()`);
  await sleep(350);
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  console.log("J0) after reload starts home:", await ev(`JSON.stringify({view: document.querySelector(".tab.active").dataset.view, mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode, edgeWidth: (JSON.parse(localStorage.getItem("lh.state.v1")).graphSettings||{}).edgeWidth})`));
  await openGraph(); await sleep(600);
  console.log("J1) desktop restored:", await ev(`JSON.stringify({mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode, active: (document.querySelector(".gmode-btn.on")||{}).textContent, canvas: !!document.querySelector("#g2Canvas"), nodes: (window.__lhGraph.info()||{}).nodes ? window.__lhGraph.info().nodes.length : 0})`));
  await ev(`document.querySelector('.gmode-btn[data-gmode="mobile"]').click(); 1`); await sleep(500);
  console.log("J2) back to mobile:", await ev(`JSON.stringify({mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode, active: (document.querySelector(".gmode-btn.on")||{}).textContent, svg: !!document.querySelector("#graphCanvas"), items: document.querySelectorAll(".gitem").length, canvasGone: !document.querySelector("#g2Canvas"), graphOn: document.querySelector("#main").classList.contains("graph-on")})`));
  await send("Page.reload", { ignoreCache: true }); await sleep(800); await openGraph();
  console.log("J3) mobile persisted:", await ev(`JSON.stringify({mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode, active: (document.querySelector(".gmode-btn.on")||{}).textContent, svg: !!document.querySelector("#graphCanvas")})`));

  /* ---------- K) dark theme desktop screenshot ---------- */
  await ev(`document.querySelector('.gmode-btn[data-gmode="desktop"]').click(); 1`); await sleep(500);
  await ev(`document.documentElement.dataset.theme="dark"; if (window.__lhGraph) { window.dispatchEvent(new Event("resize")); } 1`);
  await sleep(350);
  await ev(`(()=>{const i=window.__lhGraph.info(); const n=i.nodes.find(n=>n.label==="能量守恒定律"); const r=i.rect; const c=document.querySelector("#g2Canvas"); const o={bubbles:true,clientX:r.left+n.screenX,clientY:r.top+n.screenY,pointerId:3,pointerType:"touch",isPrimary:true}; c.dispatchEvent(new PointerEvent("pointerdown",o)); c.dispatchEvent(new PointerEvent("pointerup",o)); return 1;})()`);
  await sleep(300);
  await shot("09-desktop-dark");
  console.log("K1) dark:", await ev(`JSON.stringify({theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.querySelector(".g2-screen")).backgroundColor, card: getComputedStyle(document.querySelector("#g2Card")).backgroundColor, cardOpen: window.__lhGraph.info().cardOpen})`));

  /* ---------- L) empty graph state (desktop mode persisted) ---------- */
  await load(mkState([], { graphMode: "desktop" }));
  await openGraph(); await sleep(500);
  console.log("L1) empty desktop:", await ev(`JSON.stringify({mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode, empty: !!document.querySelector(".g2-empty"), title: (document.querySelector(".g2-empty-title")||{}).textContent, sub: (document.querySelector(".g2-empty-sub")||{}).textContent.slice(0,12), bar: !!document.querySelector("#gmodeBar"), canvas: !!document.querySelector("#g2Canvas")})`));
  await shot("10-empty");

  /* ---------- M) dirty data: dangling edges / single node / legacy state ---------- */
  const S3 = {
    id: "s-dirty", goal: "脏数据", title: "脏数据", background: "", phase: "teach", probeDone: "ok",
    plan: { approach: "", nodes: [] },
    graph: {
      concepts: [{ id: "a", title: "唯一节点", summary: "" }],
      edges: [{ from: "a", to: "missing" }, { from: "a", to: "a" }]
    },
    threads: { learn: [], practice: [] }, attachments: [],
    createdAt: "2026-12-14T10:00:00Z", updatedAt: "2026-12-14T10:00:00Z"
  };
  await load(mkState([S3], { graphMode: "desktop" }));
  await openGraph(); await sleep(500);
  console.log("M1) dirty:", await ev(`(()=>{const i=window.__lhGraph.info(); return JSON.stringify({nodes:i.nodes.map(n=>n.label), edges:i.edges.length, clusters:i.clusters.length});})()`));

  /* ---------- N) legacy state without graphMode ---------- */
  await load(mkState([S1, S2])); // no graphMode key
  await openGraph(); await sleep(400);
  console.log("N1) legacy default:", await ev(`JSON.stringify({mode: JSON.parse(localStorage.getItem("lh.state.v1")).graphMode, active: (document.querySelector(".gmode-btn.on")||{}).textContent, svg: !!document.querySelector("#graphCanvas")})`));

  console.log("JS errors:", errs.length ? errs : "none");
  console.log("window errors:", await ev(`JSON.stringify(window.__errors || [])`));
  process.exit(0);
})().catch(e => { console.error("FAIL", String(e && e.stack || e).slice(0, 900)); process.exit(1); });
