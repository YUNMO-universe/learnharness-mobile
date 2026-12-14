/* Verifies revisiting probe / plan from the teaching phase (1.3.5):
 * clickable completed phase chips, revision banner, revision-mode prompts,
 * plan revision -> apply & return to teaching, probe revision -> scope update & return,
 * no-change return, persistence across reload, focus mode hides banner, practice origin, legacy state. */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";
const OUT = "/tmp/revisit";

const OLD_NODES = [
  { id: "energy", title: "能量转换与守恒", deps: [] },
  { id: "free-fall", title: "自由落体速度与高度", deps: ["energy"] },
  { id: "air", title: "空气阻力", deps: ["free-fall"] }
];
const NEW_NODES = [
  { id: "energy", title: "能量转换与守恒", deps: [] },
  { id: "free-fall", title: "自由落体速度与高度", deps: ["energy"] },
  { id: "terminal", title: "终端速度与平衡", deps: ["free-fall"] }
];
const SCOPE_OLD = {
  included: ["自由落体速度与高度的关系", "能量守恒视角的解释"],
  excluded: ["空气阻力与终端速度", "用微积分推导运动方程"],
  depth: "能用能量观点解释现象，并解决基础计算题",
  start: "会运动学公式 v=at，没学过做功与能量"
};
const SCOPE_NEW = {
  included: ["自由落体速度与高度的关系", "能量守恒视角的解释", "空气阻力与终端速度"],
  excluded: ["用微积分推导运动方程"],
  depth: "能用能量观点解释现象，并解决基础计算题",
  start: "会运动学公式 v=at，没学过做功与能量"
};

const NEW_PLAN_REPLY = `已按你的要求调整：删掉空气阻力节点，改为更具体的终端速度与平衡，保留前面两个节点。

${F}lh-plan
{"approach":"从能量守恒出发建立势能动能换算，再走到自由落体与终端速度。","nodes":[{"id":"energy","title":"能量转换与守恒","deps":[]},{"id":"free-fall","title":"自由落体速度与高度","deps":["energy"]},{"id":"terminal","title":"终端速度与平衡","deps":["free-fall"]}]}
${F}`;

const REVISED_PROBE_DONE = `范围已更新：把空气阻力与终端速度加入这次要学的内容，仍然不碰微积分推导，深度和起点保持不变。

${F}lh-probe-done
{"scope":{"included":["自由落体速度与高度的关系","能量守恒视角的解释","空气阻力与终端速度"],"excluded":["用微积分推导运动方程"],"depth":"能用能量观点解释现象，并解决基础计算题","start":"会运动学公式 v=at，没学过做功与能量"},"assessment":"边界已扩大：能量视角与空气阻力都纳入，起点仍是能量守恒。"}
${F}`;

const mkLearnThread = (scope) => [
  { id: "u0", role: "user", createdAt: "2026-12-14T11:50:00Z", text: "我想学会自由落体", meta: null },
  {
    id: "a0", role: "assistant", createdAt: "2026-12-14T11:51:00Z",
    text: "范围与边界先定到这里：这次从能量视角理解自由落体。",
    blocks: [
      { type: "md", text: "范围与边界先定到这里：这次从能量视角理解自由落体。" },
      { type: "probe-done", data: { assessment: "他能把重力与速度变化联系起来，但还没有定量的能量模型。", scope } }
    ]
  },
  { id: "u1", role: "user", createdAt: "2026-12-14T11:52:00Z", text: "【系统】探测结束。请据此给出学习计划。", meta: { system: true, label: "进入规划" } },
  {
    id: "a1", role: "assistant", createdAt: "2026-12-14T11:53:00Z",
    text: "路线按能量守恒这条地基展开。",
    blocks: [
      { type: "md", text: "路线按能量守恒这条地基展开。" },
      { type: "plan", data: { approach: "从能量守恒出发，先建立势能动能换算，再用它得到自由落体速度与高度的关系。", nodes: OLD_NODES } }
    ]
  },
  { id: "u2", role: "user", createdAt: "2026-12-14T11:54:00Z", text: "【系统】计划已确认，开始教学。", meta: { system: true, label: "开始教学" } },
  {
    id: "a2", role: "assistant", createdAt: "2026-12-14T11:55:00Z",
    text: "先预测一下：一个方块从 1 m 高处自由落下，落地前一瞬间速度大约多少？",
    blocks: [{ type: "md", text: "先预测一下：一个方块从 1 m 高处自由落下，落地前一瞬间速度大约多少？" }]
  }
];

const mkSession = (id, phase, opts) => {
  const o = opts || {};
  const learn = o.learn || mkLearnThread(o.scope === undefined ? SCOPE_OLD : o.scope);
  const s = {
    id, goal: "理解自由落体", title: "理解自由落体", background: "", phase,
    probeDone: o.scope === null ? "旧探测记录" : "他能把重力与速度变化联系起来。",
    probeScope: o.scope === undefined ? SCOPE_OLD : o.scope,
    plan: { approach: "从能量守恒出发。", nodes: o.nodes || OLD_NODES, updatedAt: "2026-12-14T11:53:00Z" },
    graph: { concepts: [{ id: "energy", title: "能量守恒", summary: "总量不变" }], edges: [] },
    threads: { learn, practice: o.practice || [] },
    attachments: [], pace: "standard",
    createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T11:55:00Z"
  };
  if (o.revisit !== undefined) s.revisit = o.revisit;
  return s;
};
const SETTINGS = { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false };
const mkState = (sessions, activeId, view) => ({
  settings: SETTINGS, sessions,
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} }, creator: { messages: [] },
  activeId: activeId || null, view: view || "session"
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
    window.__replyQueue = [];
    (function(){
      const real = window.fetch.bind(window);
      window.fetch = function(url, opts){
        const u = String(url);
        if (u.indexOf("https://api.deepseek.com") !== 0) return real(url, opts);
        const body = JSON.parse((opts && opts.body) || "{}");
        if (body.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 }));
        window.__reqs.push(body);
        const reply = window.__replyQueue.length ? window.__replyQueue.shift() : "好的，继续下一步。";
        const sse = "data: " + JSON.stringify({ choices: [{ delta: { content: reply } }] }) + "\\n\\ndata: [DONE]\\n\\n";
        return new Promise(res => setTimeout(() => res(new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } })), 60));
      };
    })();
  `});
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" }); await sleep(600);

  const load = async (state) => {
    await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(state))}); 1`);
    await send("Page.reload", { ignoreCache: true }); await sleep(900);
    await ev(`document.querySelector(".sess").click(); 1`); await sleep(500);
    await ev(`document.documentElement.dataset.theme="light"; 1`);
  };
  const phaseInfo = async () => await ev(`(()=>{
    const chips=[...document.querySelectorAll("#phasebar .pchip")].map(c=>({t:c.textContent.replace(/\\s+/g," ").trim(), cls:c.className.replace("pchip","").trim(), tag:c.tagName, revisit:c.dataset.revisit||null, edit:!!c.querySelector(".pchip-edit")}));
    const b=document.querySelector("#revisitbar");
    const banner = b && !b.classList.contains("hidden") ? {phase:b.querySelector(".revisit-bar").dataset.revisitPhase, tag:b.querySelector(".revisit-tag").textContent, title:b.querySelector(".revisit-title").textContent, desc:b.querySelector(".revisit-desc").textContent, hint:b.querySelector(".revisit-hint").textContent, hasBack:!!b.querySelector("[data-revisit-back]"), visible:getComputedStyle(b).display!=="none"} : null;
    const pb=document.querySelector("#probebar");
    const probe = pb && !pb.classList.contains("hidden") ? {title:(pb.querySelector(".probe-title")||{}).textContent||"", count:(pb.querySelector(".probe-count")||{}).textContent||"", desc:(pb.querySelector(".probe-desc")||{}).textContent||""} : null;
    const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0];
    return JSON.stringify({chips, banner, probe, phase:s.phase, revisit:s.revisit?{to:s.revisit.to, basePlan:s.revisit.basePlan}:null, placeholder:document.querySelector("#input").placeholder, reqs:window.__reqs.length});
  })()`);
  const reqInfo = async (i) => await ev(`(()=>{const b=window.__reqs[${i}]; if(!b) return null; const sys=b.messages[0].content; const us=b.messages.filter(m=>m.role==="user"); return JSON.stringify({
    phase:(sys.match(/\\*\\*Phase:\\*\\*([^\\n]*)/)||[])[1]||"",
    revPlan:sys.indexOf("Revision mode — plan (mid-lesson)")>=0,
    revProbe:sys.indexOf("Revision mode — scope & boundaries (mid-lesson)")>=0,
    preserve:sys.indexOf("Preserve that progress")>=0,
    noFive:sys.indexOf("Do not re-ask the five scope questions")>=0,
    ctxRev:sys.indexOf("**Revision mode:**")>=0,
    progress:(sys.match(/\\*\\*Probe scope progress:\\*\\*[^\\n]*/)||[""])[0],
    planMap:sys.indexOf("**Current plan map**")>=0,
    scopeCtx:sys.indexOf("**Agreed scope & boundaries")>=0,
    lastUser: us.length?us[us.length-1].content:""
  });})()`);
  const cardInfo = async () => await ev(`(()=>{
    const plan=[...document.querySelectorAll(".card")].filter(c=>c.querySelector(".plan-approach"));
    const lp=plan[plan.length-1];
    const pd=[...document.querySelectorAll(".card")].filter(c=>/探测完成/.test((c.querySelector(".card-head")||{}).textContent||""));
    const lpd=pd[pd.length-1];
    return JSON.stringify({
      cards:document.querySelectorAll(".card").length,
      planCount:plan.length,
      planBtn: lp?lp.querySelector("[data-go=teach]").textContent:"",
      planApproach: lp?(lp.querySelector(".plan-approach")||{}).textContent||"":"",
      planNodes: lp?[...lp.querySelectorAll(".tnode")].map(n=>n.querySelector(".t").textContent.trim()):[],
      probeCount:pd.length,
      probeHead: lpd?(lpd.querySelector(".card-head")||{}).textContent.trim():"",
      probeChips: lpd?[...lpd.querySelectorAll(".scope-chip")].map(x=>x.textContent):[],
      probeBtns: lpd?[...lpd.querySelectorAll(".card-actions .btn")].map(x=>x.textContent):[],
      probeBox: lpd?!!lpd.querySelector(".scope-box"):false
    });
  })()`);
  const sysBubbles = async () => await ev(`JSON.stringify([...document.querySelectorAll(".msg.sys")].map(x=>x.textContent.trim()))`);
  const countCards = async () => await ev(`document.querySelectorAll(".card").length`);

  /* ---------- A) teaching view: probe & plan chips become revisitable ---------- */
  await load(mkState([mkSession("s1", "teach")], "s1", "session"));
  console.log("A1) teach phasebar:", await phaseInfo());
  console.log("A2) cards initially:", await cardInfo());

  /* ---------- B) click "规划" chip -> revision mode, no request sent yet ---------- */
  await ev(`document.querySelector('#phasebar [data-revisit="plan"]').click(); 1`); await sleep(300);
  console.log("B1) after click plan:", await phaseInfo());
  console.log("B2) cards in plan revision:", await cardInfo());
  await shot("01-plan-revision");

  /* ---------- C) send revision request -> new lh-plan updates session.plan ---------- */
  await ev(`window.__replyQueue.push(${JSON.stringify(NEW_PLAN_REPLY)}); document.querySelector("#input").value="把空气阻力那个节点删掉，换成终端速度与平衡"; 1`);
  await ev(`document.querySelector("#sendBtn").click(); 1`);
  await waitFor(`window.__reqs.length >= 1 && document.querySelectorAll(".card").length >= 3 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("C1) plan-revision request:", await reqInfo(0));
  console.log("C2) state after revised plan:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; return JSON.stringify({phase:s.phase, nodes:s.plan.nodes.map(n=>n.id+":"+n.title), revisitTo:s.revisit&&s.revisit.to, baseUntouched: JSON.parse(s.revisit.basePlan).map(n=>n.id).join(",")});})()`));
  console.log("C3) UI after revised plan:", await phaseInfo());
  console.log("C4) cards after revised plan:", await cardInfo());

  /* ---------- D) apply revised plan and return to teaching ---------- */
  await ev(`window.__replyQueue.push("好，按新计划继续：第一步仍然是能量守恒。"); (()=>{const b=[...document.querySelectorAll("[data-go=teach]")].pop(); b.click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 2 && JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0].phase === "teach" && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("D1) return request (plan):", await reqInfo(1));
  console.log("D2) UI after return:", await phaseInfo());
  console.log("D3) sys bubbles:", await sysBubbles());
  await shot("02-after-return");

  /* ---------- E) click "探测" chip -> probe revision view ---------- */
  await ev(`document.querySelector('#phasebar [data-revisit="probe"]').click(); 1`); await sleep(300);
  console.log("E1) after click probe:", await phaseInfo());
  console.log("E2) cards in probe revision:", await cardInfo());
  await shot("03-probe-revision");

  /* ---------- F) send probe revision -> updated probeScope & new probe-done card ---------- */
  await ev(`window.__replyQueue.push(${JSON.stringify(REVISED_PROBE_DONE)}); document.querySelector("#input").value="把空气阻力与终端速度加入这次要学的内容"; 1`);
  await ev(`document.querySelector("#sendBtn").click(); 1`);
  await waitFor(`window.__reqs.length >= 3 && document.querySelectorAll(".card").length >= 4 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("F1) probe-revision request:", await reqInfo(2));
  console.log("F2) state after revised scope:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; return JSON.stringify({phase:s.phase, included:s.probeScope.included, excluded:s.probeScope.excluded, revisitTo:s.revisit&&s.revisit.to});})()`));
  console.log("F3) UI after revised scope:", await phaseInfo());
  console.log("F4) cards after revised scope:", await cardInfo());

  /* ---------- G) return to teaching after scope change ---------- */
  await ev(`window.__replyQueue.push("好，范围加上空气阻力后，我们后面会走到终端速度。先接着刚才的预测。"); document.querySelector("#revisitbar [data-revisit-back]").click(); 1`);
  await waitFor(`window.__reqs.length >= 4 && JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0].phase === "teach" && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(350);
  console.log("G1) return request (probe):", await reqInfo(3));
  console.log("G2) UI after return:", await phaseInfo());
  console.log("G3) sys bubbles:", await sysBubbles());

  /* ---------- H) no-change return ---------- */
  await ev(`document.querySelector('#phasebar [data-revisit="plan"]').click(); 1`); await sleep(250);
  await ev(`window.__replyQueue.push("继续。"); document.querySelector("#revisitbar [data-revisit-back]").click(); 1`);
  await waitFor(`window.__reqs.length >= 5 && JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0].phase === "teach" && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(300);
  console.log("H1) no-change return:", await reqInfo(4));

  /* ---------- I) persistence + focus mode hides banner ---------- */
  await ev(`document.querySelector('#phasebar [data-revisit="probe"]').click(); 1`); await sleep(250);
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`document.querySelector(".sess").click(); 1`); await sleep(500);
  console.log("I1) after reload:", await phaseInfo());
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(250);
  console.log("I2) focus hides banner:", await ev(`JSON.stringify({focus:document.body.classList.contains("focus-mode"), bannerDisplay:getComputedStyle(document.querySelector("#revisitbar")).display})`));
  await ev(`document.querySelector("#focusFab").click(); 1`); await sleep(200);

  /* ---------- J) practice origin also allows probing/planning revision ---------- */
  const practiceThread = [{ id: "p1", role: "user", createdAt: "2026-12-14T12:10:00Z", text: "【系统】进入练习环节。", meta: { system: true, label: "进入练习" } }];
  await load(mkState([mkSession("s1", "practice", { practice: practiceThread })], "s1", "session"));
  console.log("J1) practice phasebar:", await phaseInfo());
  await ev(`document.querySelector('#phasebar [data-revisit="plan"]').click(); 1`); await sleep(300);
  console.log("J2) plan revision from practice:", await phaseInfo());
  console.log("J3) thread shows learn history:", await ev(`document.querySelector("#thread").textContent.indexOf("先预测一下") >= 0`));

  /* ---------- K) legacy state (no revisit field, no probeScope) ---------- */
  const legacy = mkSession("s1", "teach", { scope: null });
  delete legacy.revisit;
  await load(mkState([legacy], "s1", "session"));
  await ev(`document.querySelector('#phasebar [data-revisit="probe"]').click(); 1`); await sleep(300);
  console.log("K1) legacy probe revision:", await phaseInfo());
  /* ---------- L) probe revision -> "按新范围重新规划" -> apply -> return ---------- */
  await load(mkState([mkSession("s1", "teach")], "s1", "session"));
  await ev(`document.querySelector('#phasebar [data-revisit="probe"]').click(); 1`); await sleep(250);
  await ev(`window.__replyQueue.push(${JSON.stringify(REVISED_PROBE_DONE)}); document.querySelector("#input").value="把空气阻力也加进要学的内容"; 1`);
  await ev(`document.querySelector("#sendBtn").click(); 1`);
  await waitFor(`window.__reqs.length >= 1 && document.querySelectorAll(".card").length >= 3 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(300);
  await ev(`window.__replyQueue.push(${JSON.stringify(NEW_PLAN_REPLY)}); (()=>{const pd=[...document.querySelectorAll(".card")].filter(c=>/探测完成/.test((c.querySelector(".card-head")||{}).textContent||"")); const b=[...pd.pop().querySelectorAll("[data-go=plan]")][0]; b.click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 2 && document.querySelectorAll(".card").length >= 4 && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(300);
  console.log("L1) replan request:", await reqInfo(1));
  console.log("L2) UI after replan:", await phaseInfo());
  console.log("L3) cards after replan:", await cardInfo());
  await shot("05-probe-replan");
  await ev(`window.__replyQueue.push("继续，从终端速度开始。"); (()=>{const b=[...document.querySelectorAll(".card")].filter(c=>c.querySelector(".plan-approach")).pop().querySelector("[data-go=teach]"); b.click(); return 1;})()`);
  await waitFor(`window.__reqs.length >= 3 && JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0].phase === "teach" && !document.querySelector("#sendBtn").disabled`, 8000);
  await sleep(300);
  console.log("L4) return after replan:", await reqInfo(2));

  await load(mkState([mkSession("s1", "teach")], "s1", "session"));
  await ev(`document.querySelector('#phasebar [data-revisit="plan"]').click(); 1`); await sleep(300);
  await ev(`document.documentElement.dataset.theme="dark"; 1`); await sleep(250);
  await shot("04-dark-plan-revision");
  await ev(`document.documentElement.dataset.theme="light"; 1`);

  console.log("JS errors:", errs.length ? errs : "none");
  const fail = errs.length > 0;
  if (fail) process.exitCode = 1;
  ws.close();
})();
