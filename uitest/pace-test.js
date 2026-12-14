/* Verifies the teaching pace selector (fast / standard / slow):
 * plan-card picker, teach-stage pace bar, prompt injection, stage instructions,
 * live switching, persistence and legacy-session default. */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";
const OUT = "/tmp/pace";

const PLAN_MSG = `计划如下：先把地基打好，再走到目标。

${F}lh-plan
{"approach":"从能量守恒出发，先建立势能与动能的换算，再到自由落体速度。","nodes":[{"id":"energy-exchange","title":"能量转换与守恒","deps":[]},{"id":"free-fall-speed","title":"自由落体速度","deps":["energy-exchange"]}]}
${F}`;

const PLAN_THREAD = [
  { id: "u1", role: "user", createdAt: "2026-12-14T12:00:00Z", text: "【系统】探测结束。请据此给出学习计划。", meta: { system: true, label: "进入规划" } },
  { id: "a1", role: "assistant", createdAt: "2026-12-14T12:01:00Z", text: PLAN_MSG }
];

const mkSession = (id, phase, pace, thread) => {
  const s = {
    id, goal: "理解自由落体", title: "理解自由落体", background: "", phase, probeDone: "ok",
    plan: { approach: "", nodes: [{ id: "energy-exchange", title: "能量转换与守恒", deps: [] }, { id: "free-fall-speed", title: "自由落体速度", deps: ["energy-exchange"] }] },
    graph: { concepts: [], edges: [] },
    threads: { learn: thread, practice: [] },
    attachments: [], createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T12:01:00Z"
  };
  if (pace !== undefined) s.pace = pace;
  return s;
};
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
        const sse = "data: " + JSON.stringify({ choices: [{ delta: { content: "好的，已按当前节奏继续。" } }] }) + "\\n\\ndata: [DONE]\\n\\n";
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

  /* ---------- A) plan card picker + start teaching in FAST ---------- */
  const sPlan = mkSession("p1", "plan", undefined, PLAN_THREAD);
  await load(mkState([sPlan], "p1"));
  await ev(`document.documentElement.dataset.theme="light"; 1`);
  console.log("A1) plan picker:", await ev(`(()=>{const p=document.querySelector("[data-pace-picker]"); return JSON.stringify({exists:!!p, chips:p?[...p.querySelectorAll(".pace-chip")].map(b=>b.textContent+(b.classList.contains("on")?"*":"")):null, desc:p?p.querySelector(".pace-pick-desc").textContent.slice(0,18):"", label:p?p.querySelector(".pace-label").textContent:""});})()`));
  await shot("01-plan-picker");

  await ev(`document.querySelector('[data-pace-picker] [data-pace="fast"]').click(); 1`); await sleep(250);
  console.log("A2) pick fast:", await ev(`(()=>{const p=document.querySelector("[data-pace-picker]"); return JSON.stringify({on:[...p.querySelectorAll(".pace-chip")].filter(b=>b.classList.contains("on")).map(b=>b.dataset.pace), desc:p.querySelector(".pace-pick-desc").textContent.slice(0,20), toast:(document.querySelector("#toast")||{}).textContent||""});})()`));
  await shot("02-plan-fast");

  await ev(`document.querySelector("[data-go=teach]").click(); 1`);
  await waitFor(`window.__reqs.length >= 1 && !document.querySelector("#sendBtn").disabled`, 6000);
  await sleep(350);
  console.log("A3) req after start (fast):", await ev(`(()=>{const b=window.__reqs[0]; const sys=b.messages[0].content; const last=b.messages[b.messages.length-1].content; return JSON.stringify({fastBlock:sys.indexOf("Teaching pace — FAST (small-cycle sprint)")>=0, standardBlock:sys.indexOf("Teaching pace — STANDARD")>=0, ctxFast:sys.indexOf("**Teaching pace (chosen by the learner):** fast")>=0, lastUser:last.slice(0,130)});})()`));
  console.log("A4) teach UI (fast):", await ev(`(()=>{const pb=document.querySelector("#pacebar"); const sub=document.querySelector("#tbSub").textContent; return JSON.stringify({pacebarVisible:pb&&!pb.classList.contains("hidden"), chips:[...pb.querySelectorAll(".pace-chip")].map(b=>b.textContent+(b.classList.contains("on")?"*":"")), kind:pb.querySelector(".pace-kind").textContent, desc:pb.querySelector(".pace-desc").textContent.slice(0,24), sub});})()`));
  await shot("03-teach-fast");
  console.log("A5) old plan card picker hidden in teach:", await ev(`document.querySelectorAll("[data-pace-picker]").length === 0`));

  /* ---------- B) live switch to SLOW in teach ---------- */
  await ev(`document.querySelector('#pacebar [data-pace="slow"]').click(); 1`); await sleep(300);
  console.log("B1) switch slow:", await ev(`(()=>{const pb=document.querySelector("#pacebar"); return JSON.stringify({chips:[...pb.querySelectorAll(".pace-chip")].map(b=>b.textContent+(b.classList.contains("on")?"*":"")), kind:pb.querySelector(".pace-kind").textContent, desc:pb.querySelector(".pace-desc").textContent.slice(0,26), sub:document.querySelector("#tbSub").textContent, toast:(document.querySelector("#toast")||{}).textContent||""});})()`));
  await shot("04-teach-slow");

  await ev(`(()=>{const i=document.querySelector("#input"); i.value="我明白了，继续"; document.querySelector("#sendBtn").click(); return 1})()`);
  await waitFor(`window.__reqs.length >= 2 && !document.querySelector("#sendBtn").disabled`, 6000);
  await sleep(350);
  console.log("B2) req after slow:", await ev(`(()=>{const b=window.__reqs[1]; const sys=b.messages[0].content; const last=b.messages[b.messages.length-1].content; return JSON.stringify({slowBlock:sys.indexOf("Teaching pace — SLOW (big-cycle mastery, one node at a time)")>=0, ctxSlow:sys.indexOf("**Teaching pace (chosen by the learner):** slow")>=0, fastGone:sys.indexOf("FAST (small-cycle sprint)")<0, history:b.messages.length, lastUser:last.slice(0,30)});})()`));

  /* ---------- C) back to STANDARD ---------- */
  await ev(`document.querySelector('#pacebar [data-pace="standard"]').click(); 1`); await sleep(250);
  await ev(`(()=>{const i=document.querySelector("#input"); i.value="继续讲"; document.querySelector("#sendBtn").click(); return 1})()`);
  await waitFor(`window.__reqs.length >= 3 && !document.querySelector("#sendBtn").disabled`, 6000);
  await sleep(300);
  console.log("C1) req after standard:", await ev(`(()=>{const sys=window.__reqs[2].messages[0].content; return JSON.stringify({standardBlock:sys.indexOf("Teaching pace — STANDARD")>=0, ctxStandard:sys.indexOf("**Teaching pace (chosen by the learner):** standard")>=0, sub:document.querySelector("#tbSub").textContent});})()`));

  /* ---------- D) persistence across reload ---------- */
  await ev(`document.querySelector('#pacebar [data-pace="slow"]').click(); 1`); await sleep(500);
  const saved = await ev(`JSON.parse(localStorage.getItem("lh.state.v1")).sessions.find(s=>s.id==="p1").pace`);
  console.log("D1) saved pace:", saved);
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(500);
  console.log("D2) reloaded:", await ev(`(()=>{const pb=document.querySelector("#pacebar"); return JSON.stringify({pacebarVisible:pb&&!pb.classList.contains("hidden"), on:pb?[...pb.querySelectorAll(".pace-chip")].filter(b=>b.classList.contains("on")).map(b=>b.dataset.pace):[], sub:document.querySelector("#tbSub").textContent, keepMsgs:document.querySelectorAll(".msg").length});})()`));

  /* ---------- E) legacy session without pace -> standard; dark theme ---------- */
  const sLegacy = mkSession("p2", "teach", undefined, PLAN_THREAD.concat([
    { id: "a2", role: "assistant", createdAt: "2026-12-14T12:05:00Z", text: "先从第一个节点开始。" }
  ]));
  await load(mkState([sLegacy], "p2"));
  await ev(`document.documentElement.dataset.theme="light"; 1`); await sleep(200);
  console.log("E1) legacy default:", await ev(`(()=>{const pb=document.querySelector("#pacebar"); return JSON.stringify({on:[...pb.querySelectorAll(".pace-chip")].filter(b=>b.classList.contains("on")).map(b=>b.dataset.pace), kind:pb.querySelector(".pace-kind").textContent, sub:document.querySelector("#tbSub").textContent});})()`));
  await ev(`(()=>{const i=document.querySelector("#input"); i.value="继续"; document.querySelector("#sendBtn").click(); return 1})()`);
  await waitFor(`window.__reqs.length >= 1 && !document.querySelector("#sendBtn").disabled`, 6000);
  await sleep(300);
  console.log("E2) legacy req system:", await ev(`(()=>{const sys=window.__reqs[0].messages[0].content; return JSON.stringify({standard:sys.indexOf("Teaching pace — STANDARD")>=0, ctxStandard:sys.indexOf("**Teaching pace (chosen by the learner):** standard")>=0});})()`));
  await ev(`document.documentElement.dataset.theme="dark"; 1`); await sleep(300);
  await shot("05-dark-slow");

  /* ---------- F) plan card sync after switching in teach? plan stage re-open ---------- */
  const sPlan2 = mkSession("p3", "plan", "slow", PLAN_THREAD);
  await load(mkState([sPlan2], "p3"));
  await ev(`document.documentElement.dataset.theme="light"; 1`); await sleep(150);
  console.log("F1) saved slow shown in plan card:", await ev(`(()=>{const p=document.querySelector("[data-pace-picker]"); return JSON.stringify({on:[...p.querySelectorAll(".pace-chip")].filter(b=>b.classList.contains("on")).map(b=>b.dataset.pace), desc:p.querySelector(".pace-pick-desc").textContent.slice(0,22)});})()`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", String(e && e.stack || e).slice(0, 800)); process.exit(1); });
