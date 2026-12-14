/* Verifies the probe stage's first five scope-and-boundary questions:
 * prompt rules + per-question context, progress bar, scope-kind cards (ungraded),
 * scope summary in lh-probe-done, persistence, and injection into planning. */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";
const OUT = "/tmp/probe-scope";

const Q1 = `先确认一下目标：你学自由落体，最想能做到什么？

${F}lh-question
{"kind":"scope","node":"scope-destination","prompt":"这次学自由落体，你最想能做到什么？","format":"single","options":["能独立解相关的计算题","能用能量观点解释现象，顺便会做题","只需要直观理解，不追求解题"],"explain":"这会决定讲解的深度与终点。"}
${F}`;

const Q2 = `明白了。接下来定一下这次的内容范围。

${F}lh-question
{"kind":"scope","node":"scope-included","prompt":"这次要包含下面哪些内容？（可多选）","format":"multiple","options":["自由落体速度与高度的关系","能量守恒视角的解释","空气阻力与终端速度","用微积分推导运动方程"],"explain":"没选的会算在范围之外。"}
${F}`;

const Q3 = `范围收到了。那要学到什么程度，你才会觉得这次值了？

${F}lh-question
{"kind":"scope","node":"scope-depth","prompt":"用你自己的话说：学到什么程度算“学会了”？","format":"text","explain":"这决定后面讲到哪一层为止。"}
${F}`;

const Q4 = `再确认起点：下面这些前置内容，你目前的状态更接近哪一种？

${F}lh-question
{"kind":"scope","node":"scope-baseline","prompt":"关于前置知识，哪一项最符合你？","format":"single","options":["会运动学公式，没学过做功和能量","学过做功和能量，但不太会用","两样都熟，只是没把它们连起来"],"explain":"起点决定计划的地基放在哪。"}
${F}`;

const Q5 = `最后一个问题：这次有哪些内容明确先不学？

${F}lh-question
{"kind":"scope","node":"scope-excluded","prompt":"下面哪些这次先不学？（可多选）","format":"multiple","options":["空气阻力与终端速度","微积分推导","变质量或相对论情形"],"explain":"这些会被排除在计划和教学之外。"}
${F}`;

const PROBE_DONE = `范围与边界就定到这里：这次从能量视角理解自由落体，能解释现象并解基础题；不碰空气阻力和微积分推导；起点是运动学公式，做功与能量从零讲起。还有要补充的吗？

${F}lh-probe-done
{"scope":{"included":["自由落体速度与高度的关系","能量守恒视角的解释"],"excluded":["空气阻力与终端速度","用微积分推导运动方程"],"depth":"能用能量观点解释现象，并解决基础计算题","start":"会运动学公式 v=at，没学过做功与能量"},"assessment":"他能把重力与速度变化联系起来，但对“功”和“能量”没有定量模型；可以从能量守恒这一条地基开始。"}
${F}`;

const PLAN_REPLY = `范围收到，路线按能量守恒这条地基展开。

${F}lh-plan
{"approach":"从能量守恒出发，先建立势能动能换算，再用它得到自由落体速度与高度的关系。","nodes":[{"id":"energy","title":"能量转换与守恒","deps":[]},{"id":"free-fall","title":"自由落体速度与高度","deps":["energy"]}]}
${F}`;

const SETTINGS = { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false };
const emptyState = () => ({
  settings: SETTINGS, sessions: [],
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} }, creator: { messages: [] }, activeId: null, view: "home"
});
const mkState = (sessions) => Object.assign(emptyState(), { sessions });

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
    window.__replyQueue = [];
    (function(){
      const real = window.fetch.bind(window);
      window.fetch = function(url, opts){
        const u = String(url);
        if (u.indexOf("https://api.deepseek.com") !== 0) return real(url, opts);
        const body = JSON.parse((opts && opts.body) || "{}");
        if (body.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 }));
        window.__reqs.push(body);
        const reply = window.__replyQueue.length ? window.__replyQueue.shift() : "好的。";
        const sse = "data: " + JSON.stringify({ choices: [{ delta: { content: reply } }] }) + "\\n\\ndata: [DONE]\\n\\n";
        return new Promise(res => setTimeout(() => res(new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } })), 60));
      };
    })();
  `});
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" }); await sleep(600);

  const load = async (state) => {
    await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(state))}); 1`);
    await send("Page.reload", { ignoreCache: true }); await sleep(900);
    await ev(`document.documentElement.dataset.theme="light"; 1`);
  };
  const probeInfo = async () => await ev(`(()=>{ const b=document.querySelector("#probebar"); if(!b) return JSON.stringify({exists:false});
    const steps=[...b.querySelectorAll(".probe-step")].map(s=>({t:s.textContent.trim(), cls:s.className.replace("probe-step","").trim()}));
    return JSON.stringify({vis:!b.classList.contains("hidden") && getComputedStyle(b).display!=="none", count:(b.querySelector(".probe-count")||{}).textContent||"", desc:(b.querySelector(".probe-desc")||{}).textContent||"", title:(b.querySelector(".probe-title")||{}).textContent||"", steps}); })()`);
  const cardInfo = async (which) => await ev(`(()=>{const cs=[...document.querySelectorAll(".card")]; const c=cs[${which === "first" ? "0" : "cs.length-1"}]; if(!c) return null; const note=c.querySelector("[data-note]")||c.querySelector(".card-note"); return JSON.stringify({head:(c.querySelector(".card-head")||{}).textContent||"", fmt:[...c.querySelectorAll(".card-head .pill")].map(x=>x.textContent), hasReveal:!!c.querySelector("[data-reveal]"), hasConf:!!c.querySelector(".conf"), hasOpts:!!c.querySelector(".opts"), opts:[...c.querySelectorAll(".opt")].map(o=>o.textContent.trim().slice(0,22)), note:note?note.textContent.trim().slice(0,40):null, verdict:(c.querySelector(".verdict")||{}).textContent||"", ansKey:!!c.querySelector(".ans-key"), prompt:(c.querySelector(".q")||{}).textContent||""});})()`);
  const reqInfo = async (i) => await ev(`(()=>{const b=window.__reqs[${i}]; if(!b) return null; const sys=b.messages[0].content; const users=b.messages.filter(m=>m.role==="user"); return JSON.stringify({sysLen:sys.length, probeRule:sys.indexOf("The first five questions — scope and boundaries")>=0, scopeKind:sys.indexOf('"kind":"scope"')>=0, fiveDims:["Destination","Included content","Depth standard","Starting point","Exclusions & constraints"].every(x=>sys.indexOf(x)>=0), progress:(sys.match(/\\*\\*Probe scope progress:\\*\\*[^\\n]*/)||[""])[0], scopeCtx:(sys.match(/\\*\\*Agreed scope & boundaries[^\\n]*\\n(?:- [^\\n]*\\n?)*/)||[""])[0].trim(), lastUser:users.length?users[users.length-1].content:""});})()`);

  /* ---------- A) fresh target: first request carries the 5-question scope protocol ---------- */
  await load(emptyState());
  await ev(`document.querySelector("#newBtn").click(); 1`); await sleep(350);
  await ev(`(()=>{document.querySelector("#goal").value="理解自由落体"; document.querySelector("#bg").value="会基础运动学"; window.__replyQueue.push(${JSON.stringify(Q1)}); return 1;})()`);
  await ev(`document.querySelector("#startBtn").click(); 1`);
  await waitFor(`window.__reqs.length >= 1 && document.querySelector(".card [data-submit]") && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("A1) initial request prompt:", await ev(`(()=>{const b=window.__reqs[0]; const sys=b.messages[0].content; return JSON.stringify({probeRule:sys.indexOf("The first five questions — scope and boundaries")>=0, scopeKind:sys.indexOf('"kind":"scope"')>=0, noAnswerRule:sys.indexOf("omit for text and for scope questions")>=0, fiveDims:["Destination","Included content","Depth standard","Starting point","Exclusions & constraints"].every(x=>sys.indexOf(x)>=0), progress:(sys.match(/\\*\\*Probe scope progress:\\*\\*[^\\n]*/)||[""])[0], phaseLine:(sys.match(/\\*\\*Phase:\\*\\*[^\\n]*/)||[""])[0]});})()`));
  console.log("A2) probebar @q1:", await probeInfo());
  console.log("A3) q1 card:", await cardInfo());
  await shot("01-probe-q1");

  /* ---------- B) scope card is ungraded and sends 【范围】 ---------- */
  await ev(`window.__replyQueue.push(${JSON.stringify(Q2)}); 1`);
  await ev(`(()=>{const c=[...document.querySelectorAll(".card")].pop(); c.querySelectorAll(".opt")[1].click(); c.querySelector(".think textarea").value="想真的理解，不想死记公式"; c.querySelector("[data-submit]").click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 2 && document.querySelectorAll(".card").length >= 2 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("B1) after q1 submit req:", await reqInfo(1));
  console.log("B2) answered q1 card:", await cardInfo("first"));
  console.log("B3) user chip:", await ev(`(()=>{const c=[...document.querySelectorAll(".answer-chip")].pop(); return c?JSON.stringify({head:c.querySelector(".ahead").textContent.trim(), verdict:c.querySelector(".verdict")?c.querySelector(".verdict").textContent:"", conf:!!c.querySelector(".aconf"), body:c.querySelector(".abody").textContent.trim(), hasThink:!!c.querySelector(".ath")}):null;})()`));
  console.log("B4) probebar @q2:", await probeInfo());

  /* ---------- C) multiple-choice scope question ---------- */
  console.log("C1) q2 card:", await cardInfo());
  await ev(`window.__replyQueue.push(${JSON.stringify(Q3)}); 1`);
  await ev(`(()=>{const c=[...document.querySelectorAll(".card")].pop(); const o=c.querySelectorAll(".opt"); o[0].click(); o[1].click(); c.querySelector(".think textarea").value="这两项是核心"; c.querySelector("[data-submit]").click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 3 && document.querySelectorAll(".card").length >= 3 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("C2) q2 submit line:", await ev(`(()=>{const b=window.__reqs[2]; const u=b.messages.filter(m=>m.role==="user").pop().content; return JSON.stringify(u.slice(0, 120));})()`));
  console.log("C3) probebar @q3:", await probeInfo());
  console.log("C4) q3 card:", await cardInfo());

  /* ---------- D) text scope question ---------- */
  await ev(`window.__replyQueue.push(${JSON.stringify(Q4)}); 1`);
  await ev(`(()=>{const c=[...document.querySelectorAll(".card")].pop(); c.querySelector(".think textarea").value="能用能量守恒解释现象，并做出基础计算题"; c.querySelector("[data-submit]").click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 4 && document.querySelectorAll(".card").length >= 4 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("D1) q3 submit line:", await ev(`(()=>{const b=window.__reqs[3]; const u=b.messages.filter(m=>m.role==="user").pop().content; return JSON.stringify(u.slice(0, 110));})()`));
  console.log("D2) probebar @q4:", await probeInfo());

  /* ---------- E) baseline + exclusions, then probe-done with structured scope ---------- */
  await ev(`window.__replyQueue.push(${JSON.stringify(Q5)}); 1`);
  await ev(`(()=>{const c=[...document.querySelectorAll(".card")].pop(); c.querySelectorAll(".opt")[0].click(); c.querySelector("[data-submit]").click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 5 && document.querySelectorAll(".card").length >= 5 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("E1) probebar @q5:", await probeInfo());
  console.log("E2) req for q5 context:", await reqInfo(4));

  await ev(`window.__replyQueue.push(${JSON.stringify(PROBE_DONE)}); 1`);
  await ev(`(()=>{const c=[...document.querySelectorAll(".card")].pop(); const o=c.querySelectorAll(".opt"); o[0].click(); o[1].click(); c.querySelector("[data-submit]").click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 6 && !!document.querySelector(".scope-box") && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(400);
  console.log("E3) req after 5 answers context:", await reqInfo(5));

  /* ---------- F) scope summary card ---------- */
  console.log("F1) scope box:", await ev(`(()=>{const b=document.querySelector(".scope-box"); if(!b) return null; return JSON.stringify({title:b.querySelector(".scope-h").textContent, rows:[...b.querySelectorAll(".scope-row")].map(r=>({k:r.querySelector(".scope-k").textContent, v:r.querySelector(".scope-v").textContent.trim(), chips:r.querySelectorAll(".scope-chip").length, off:r.querySelectorAll(".scope-chip.off").length}))});})()`));
  console.log("F2) probebar accepted:", await probeInfo());
  console.log("F3) stored scope:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; return JSON.stringify({probeScope:s.probeScope, probeDone:!!s.probeDone, phase:s.phase});})()`));
  await shot("02-probe-done");
  await ev(`document.documentElement.dataset.theme="dark"; 1`); await sleep(250);
  await shot("03-dark-probe-done");
  await ev(`document.documentElement.dataset.theme="light"; 1`); await sleep(150);

  /* ---------- G) reload keeps scope card & bar ---------- */
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(500);
  console.log("G1) after reload:", JSON.stringify({ scopeRows: await ev(`document.querySelectorAll(".scope-box .scope-row").length`), bar: await probeInfo() }));

  /* ---------- H) plan generation carries the agreed scope ---------- */
  await ev(`window.__replyQueue.push(${JSON.stringify(PLAN_REPLY)}); 1`);
  await ev(`document.querySelector("[data-go=plan]").click(); 1`);
  await waitFor(`window.__reqs.length >= 1 && !document.querySelector("#sendBtn").disabled && !!document.querySelector(".card .tnode, .card .tree")`, 8000);
  await sleep(350);
  console.log("H1) plan request:", await reqInfo(0));
  console.log("H2) plan probebar:", await probeInfo());
  console.log("H3) plan phase stored:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; return JSON.stringify({phase:s.phase, scope:!!s.probeScope, planNodes:(s.plan&&s.plan.nodes||[]).length});})()`));
  await ev(`(()=>{const i=document.querySelector("#input"); i.value="就按这个计划来"; document.querySelector("#sendBtn").click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 2 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(300);
  console.log("H4) later plan request keeps scope:", await ev(`(()=>{const sys=window.__reqs[1].messages[0].content; return JSON.stringify({agreed:sys.indexOf("**Agreed scope & boundaries")>=0, included:sys.indexOf("自由落体速度与高度的关系; 能量守恒视角的解释")>=0, excluded:sys.indexOf("Excluded (do not teach): 空气阻力与终端速度")>=0});})()`));
  await shot("04-plan");

  /* ---------- I) focus mode folds the probe bar (probe session) ---------- */
  const probeSession = {
    id: "p9", goal: "理解自由落体", background: "", title: "理解自由落体", phase: "probe", pace: "standard",
    plan: null, probeDone: null,
    graph: { concepts: [], edges: [] },
    threads: { learn: [
      { id: "u1", role: "user", createdAt: "2026-12-14T12:00:00Z", text: "我想学会：理解自由落体" },
      { id: "a1", role: "assistant", createdAt: "2026-12-14T12:01:00Z", text: Q1 }
    ], practice: [] },
    attachments: [], createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T12:01:00Z"
  };
  await load(mkState([probeSession]));
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(450);
  console.log("I1) probe bar visible before focus:", await ev(`(()=>{const b=document.querySelector("#probebar"); return b && !b.classList.contains("hidden") && getComputedStyle(b).display!=="none";})()`));
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(300);
  console.log("I2) probe bar in focus:", await ev(`(()=>{const b=document.querySelector("#probebar"); return JSON.stringify({display:getComputedStyle(b).display, focus:document.body.classList.contains("focus-mode")});})()`));
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(200);

  /* ---------- J) backward compatibility + alias tolerance ---------- */
  const oldSession = {
    id: "old", goal: "旧会话", background: "", title: "旧会话", phase: "probe", pace: "standard",
    plan: null, probeDone: "旧格式评估", graph: { concepts: [], edges: [] },
    threads: { learn: [
      { id: "u1", role: "user", createdAt: "2026-12-14T12:00:00Z", text: "我想学会：旧会话" },
      { id: "a1", role: "assistant", createdAt: "2026-12-14T12:01:00Z", text: "探测完成。\n\n" + F + "lh-probe-done\n{\"assessment\":\"旧格式评估\"}\n" + F }
    ], practice: [] },
    attachments: [], createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T12:01:00Z"
  };
  await load(mkState([oldSession]));
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(450);
  console.log("J1) old probe-done (no scope):", JSON.stringify({ card: await ev(`!!document.querySelector(".card")`), scopeBox: await ev(`!!document.querySelector(".scope-box")`), assessment: await ev(`(document.querySelector(".card .q")||{}).textContent||""`), bar: await probeInfo() }));

  const aliasSession = {
    id: "alias", goal: "代数", background: "", title: "代数", phase: "probe", pace: "standard",
    plan: null, probeDone: "评估", graph: { concepts: [], edges: [] },
    threads: { learn: [
      { id: "u1", role: "user", createdAt: "2026-12-14T12:00:00Z", text: "我想学会：代数" },
      { id: "a1", role: "assistant", createdAt: "2026-12-14T12:01:00Z", text: "探测完成。\n\n" + F + "lh-probe-done\n{\"scope\":{\"included\":\"代数基础与函数概念\",\"exclude\":\"概率统计\",\"starting_point\":[\"会解一元方程\",\"没学过极限\"]},\"assessment\":\"评估\"}\n" + F }
    ], practice: [] },
    attachments: [], createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T12:01:00Z"
  };
  await load(mkState([aliasSession]));
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(450);
  console.log("J2) alias scope:", await ev(`(()=>{const b=document.querySelector(".scope-box"); if(!b) return null; return JSON.stringify({rows:[...b.querySelectorAll(".scope-row")].map(r=>({k:r.querySelector(".scope-k").textContent, v:r.querySelector(".scope-v").textContent.trim()}))});})()`));
  console.log("J3) stored alias scope:", await ev(`JSON.stringify(JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0].probeScope)`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", String(e && e.stack || e).slice(0, 800)); process.exit(1); });
