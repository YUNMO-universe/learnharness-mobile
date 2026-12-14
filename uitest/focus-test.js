/* Verifies the teaching-screen focus button (bottom-left):
 * folds chrome (topbar / tabbar / phasebar / pacebar), keeps thread + composer,
 * back key exits focus first, leaving the session resets focus, dark theme, safe area. */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";
const OUT = "/tmp/focus";

const PLAN_MSG = `计划如下：先把地基打好，再走到目标。

${F}lh-plan
{"approach":"从能量守恒出发，先建立势能与动能的换算，再到自由落体速度。","nodes":[{"id":"energy-exchange","title":"能量转换与守恒","deps":[]},{"id":"free-fall-speed","title":"自由落体速度","deps":["energy-exchange"]}]}
${F}`;

const QUESTION_MSG = `先预测一下：小球从同一高度自由落下，速度会怎样变化？

${F}lh-question
{"kind":"predict","question":"自由落体过程中，速度如何变化？","options":[{"key":"A","text":"保持不变"},{"key":"B","text":"均匀增大"},{"key":"C","text":"先增大后减小"}]}
${F}`;

const TEACH_THREAD = [
  { id: "u1", role: "user", createdAt: "2026-12-14T12:00:00Z", text: "【系统】计划已确认，开始教学。", meta: { system: true, label: "开始教学" } },
  { id: "a1", role: "assistant", createdAt: "2026-12-14T12:01:00Z", text: PLAN_MSG },
  { id: "a2", role: "assistant", createdAt: "2026-12-14T12:02:00Z", text: QUESTION_MSG + "\n\n想一想，为什么？" }
];

const mkSession = (id, phase, thread) => ({
  id, goal: "理解自由落体", title: "理解自由落体", background: "", phase, probeDone: "ok",
  plan: { approach: "", nodes: [{ id: "energy-exchange", title: "能量转换与守恒", deps: [] }, { id: "free-fall-speed", title: "自由落体速度", deps: ["energy-exchange"] }] },
  graph: { concepts: [], edges: [] },
  threads: { learn: thread, practice: [] },
  attachments: [], pace: "standard", createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T12:02:00Z"
});
const SETTINGS = { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false };
const mkState = (sessions, activeId) => ({
  settings: SETTINGS, sessions,
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} }, creator: { messages: [] }, activeId, view: "session"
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
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method === "Runtime.exceptionThrown") errs.push(String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("EVAL " + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  };
  const waitFor = async (expr, timeout = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(100); } return false; };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64"));
  };

  await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__reqs = [];
    (function(){
      const real = window.fetch.bind(window);
      window.fetch = function(url, opts){
        const u = String(url);
        if (u.indexOf("https://api.deepseek.com") !== 0) return real(url, opts);
        const body = JSON.parse((opts && opts.body) || "{}");
        if (body.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 }));
        window.__reqs.push(body);
        const sse = "data: " + JSON.stringify({ choices: [{ delta: { content: "很好，继续下一步。" } }] }) + "\\n\\ndata: [DONE]\\n\\n";
        return new Promise(res => setTimeout(() => res(new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } })), 60));
      };
    })();
  `});
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" }); await sleep(600);

  const load = async (state) => {
    await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(state))}); 1`);
    await send("Page.reload", { ignoreCache: true }); await sleep(900);
    await ev(`document.querySelector(".sess").click(); 1`); await sleep(500);
  };
  const vis = (sel) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return "missing"; const s=getComputedStyle(e); const r=e.getBoundingClientRect(); return (s.display!=="none" && s.visibility!=="hidden" && r.width>0 && r.height>0);})()`;
  const layout = async () => await ev(`(()=>{
    const q=s=>document.querySelector(s);
    const rect=e=>{const r=e.getBoundingClientRect(); return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),b:Math.round(r.bottom)};};
    const fab=q("#focusFab"), main=q("#main"), comp=q("#composer"), th=q("#thread");
    return JSON.stringify({
      topbar:(${vis("#topbar")}),
      tabbar:(${vis("#tabbar")}),
      phasebar:(${vis("#phasebar")}),
      pacebar:(${vis("#pacebar")}),
      composer:(${vis("#composer")}),
      thread:(${vis("#thread")}),
      fab: fab ? {vis:(${vis("#focusFab")}), text:fab.textContent.trim(), pressed:fab.getAttribute("aria-pressed"), on:fab.classList.contains("on"), rect:rect(fab)} : null,
      main: rect(main), comp: rect(comp), vh: window.innerHeight,
      bodyClass: document.body.className,
      paddingTop: th ? getComputedStyle(th).paddingTop : null,
      paddingBottom: th ? getComputedStyle(th).paddingBottom : null,
      msgs: document.querySelectorAll(".msg").length,
      card: !!q(".card")
    });
  })()`);

  /* ---------- A) normal session shows the button at bottom-left ---------- */
  await load(mkState([mkSession("s1", "teach", TEACH_THREAD)], "s1"));
  await ev(`document.documentElement.dataset.theme="light"; 1`); await sleep(250);
  console.log("A1) initial layout:", await layout());
  await shot("01-normal");

  /* ---------- B) enter focus mode via button ---------- */
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(350);
  console.log("B1) focus layout:", await layout());
  console.log("B2) fab corner:", await ev(`(()=>{const f=document.querySelector("#focusFab").getBoundingClientRect(); const m=document.querySelector("#main").getBoundingClientRect(); const c=document.querySelector("#composer").getBoundingClientRect(); return JSON.stringify({fromLeft:Math.round(f.left-m.left), fromBottomOfThread:Math.round(c.top-f.bottom), insideMain:f.left>=m.left&&f.bottom<=m.bottom, aboveComposer:f.bottom<=c.top});})()`));
  await shot("02-focus");

  /* ---------- C) send while focused ---------- */
  await ev(`(()=>{const i=document.querySelector("#input"); i.value="因为重力让它加速"; document.querySelector("#sendBtn").click(); return 1})()`);
  await waitFor(`window.__reqs.length >= 1 && !document.querySelector("#sendBtn").disabled`, 6000);
  await sleep(350);
  console.log("C1) send in focus:", await ev(`(()=>{const b=window.__reqs[0]; const last=b.messages[b.messages.length-1].content; return JSON.stringify({focusStill:document.body.classList.contains("focus-mode"), reqs:window.__reqs.length, lastUser:last.slice(0,24), msgs:document.querySelectorAll(".msg").length});})()`));
  console.log("C2) layout after send:", await layout());

  /* ---------- D) hardware back exits focus first ---------- */
  const back1 = await ev(`window.__lhBack()`);
  await sleep(300);
  console.log("D1) back #1:", JSON.stringify({ handled: back1, view: await ev(`document.querySelector("#main").classList.contains("session")`), focusClass: await ev(`document.body.classList.contains("focus-mode")`), homeVisible: await ev(`!!document.querySelector(".hero")`), fabText: await ev(`document.querySelector("#focusFab").textContent.trim()`), topbar: await ev(vis("#topbar")) }));

  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(250);
  const back2 = await ev(`window.__lhBack()`);
  await sleep(200);
  console.log("D2) back exits focus again:", JSON.stringify({ handled: back2, focusClass: await ev(`document.body.classList.contains("focus-mode")`), stillSession: await ev(`document.querySelector("#main").classList.contains("session")`) }));
  const back3 = await ev(`window.__lhBack()`);
  await sleep(350);
  console.log("D3) back from session -> home:", JSON.stringify({ handled: back3, home: await ev(`!!document.querySelector(".hero")`) }));

  /* ---------- E) re-open session: focus is not sticky ---------- */
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(450);
  console.log("E1) reopened:", JSON.stringify({ focusClass: await ev(`document.body.classList.contains("focus-mode")`), fab: await ev(`!!document.querySelector("#focusFab")`), text: await ev(`document.querySelector("#focusFab").textContent.trim()`), topbar: await ev(vis("#topbar")), tabbar: await ev(vis("#tabbar")) }));

  /* ---------- F) leaving session via tab clears focus ---------- */
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(250);
  await ev(`document.querySelector('.tab[data-view="graph"]').click(); 1`); await sleep(450);
  console.log("F1) switched view from focus:", JSON.stringify({ focusClass: await ev(`document.body.classList.contains("focus-mode")`), graph: await ev(`!!document.querySelector(".graph-wrap, .g2-screen")`), fab: await ev(`!!document.querySelector("#focusFab")`), topbar: await ev(vis("#topbar")), tabbar: await ev(vis("#tabbar")) }));

  /* ---------- G) safe-area insets in focus ---------- */
  await ev(`document.querySelector('.tab[data-view="home"]').click(); 1`); await sleep(350);
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(350);
  await ev(`window.__lhInsets(28, 20); 1`); await sleep(150);
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(250);
  console.log("G1) safe area focus paddingTop:", await ev(`getComputedStyle(document.querySelector("#thread")).paddingTop`));
  await shot("03-focus-inset");
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(200);
  console.log("G2) normal thread paddingTop:", await ev(`getComputedStyle(document.querySelector("#thread")).paddingTop`));
  await ev(`window.__lhInsets(0, 0); 1`);

  /* ---------- H) dark theme + practice phase ---------- */
  await ev(`document.documentElement.dataset.theme="dark"; 1`); await sleep(200);
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(250);
  await shot("04-dark-focus");
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(150);

  const sPractice = mkSession("s2", "practice", []);
  sPractice.threads.practice = [
    { id: "u1", role: "user", createdAt: "2026-12-14T12:00:00Z", text: "【系统】进入练习环节。", meta: { system: true, label: "进入练习" } },
    { id: "a1", role: "assistant", createdAt: "2026-12-14T12:01:00Z", text: `${F}lh-problem\n{"statement":"一物体从 20m 高处自由落下，落地速度是多少？","solution":"由 v² = 2gh 得 v = 20 m/s。"}\n${F}` }
  ];
  await load(mkState([sPractice], "s2"));
  await ev(`document.documentElement.dataset.theme="light"; 1`); await sleep(200);
  console.log("H1) practice phase:", JSON.stringify({ fab: await ev(`!!document.querySelector("#focusFab")`), pacebarVis: await ev(vis("#pacebar")), phasebarVis: await ev(vis("#phasebar")) }));
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(300);
  console.log("H2) practice focused:", await layout());

  /* ---------- I) keyboard escape/back no-op; page state persists ---------- */
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(150);
  console.log("I1) saved state intact:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")); return s.sessions.length===1 && !!s.settings.apiKey;})()`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", String(e && e.stack || e).slice(0, 800)); process.exit(1); });
