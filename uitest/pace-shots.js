/* Captures preview screenshots for the teaching pace feature (v1.3.1). */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";

const PLAN_MSG = `计划如下：从能量守恒出发，先建立势能与动能的换算，再走到自由落体速度。

${F}lh-plan
{"approach":"从能量守恒出发，先建立势能与动能的换算，再到自由落体速度。","nodes":[{"id":"energy-exchange","title":"能量转换与守恒","deps":[]},{"id":"free-fall-speed","title":"自由落体速度","deps":["energy-exchange"]},{"id":"air-drag","title":"空气阻力的作用","deps":["free-fall-speed"]}]}
${F}`;

const TEACH_MSG = `从**能量转换与守恒**开始。

物体从高处落下：高度下降，势能减少；速度增加，动能增加。忽略空气阻力时，减少的势能恰好等于增加的动能：

$$mgh = \\tfrac12 mv^2$$

两边约去 $m$，得到 $v=\\sqrt{2gh}$——质量根本不出现。

${F}lh-question
{"kind":"check","node":"energy-exchange","prompt":"把高度变成原来的 4 倍，落地速度变成原来的几倍？","format":"single","options":["2 倍","4 倍","不变","无法判断"],"answer":0,"explain":"$v$ 与 $\\\\sqrt{h}$ 成正比，4 倍高度给出 2 倍速度。选 B 是把线性关系套在了平方根上。"}
${F}`;

const SETTINGS = { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false };
const basePlan = { approach: "", nodes: [{ id: "energy-exchange", title: "能量转换与守恒", deps: [] }, { id: "free-fall-speed", title: "自由落体速度", deps: ["energy-exchange"] }, { id: "air-drag", title: "空气阻力的作用", deps: ["free-fall-speed"] }] };

const planState = {
  settings: SETTINGS,
  sessions: [{
    id: "pv", goal: "理解能量守恒与自由落体", title: "理解能量守恒与自由落体", background: "", phase: "plan", pace: "fast", probeDone: "ok",
    plan: basePlan, graph: { concepts: [], edges: [] },
    threads: { learn: [
      { id: "u1", role: "user", createdAt: "2026-12-14T14:00:00Z", text: "【系统】探测结束。请据此给出学习计划。", meta: { system: true, label: "进入规划" } },
      { id: "a1", role: "assistant", createdAt: "2026-12-14T14:01:00Z", text: PLAN_MSG }
    ], practice: [] },
    attachments: [], createdAt: "2026-12-14T13:50:00Z", updatedAt: "2026-12-14T14:01:00Z"
  }],
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] },
  activeId: "pv", view: "session"
};

const teachState = (pace) => ({
  settings: SETTINGS,
  sessions: [{
    id: "pv", goal: "理解能量守恒与自由落体", title: "理解能量守恒与自由落体", background: "", phase: "teach", pace, probeDone: "ok",
    plan: basePlan,
    graph: { concepts: [{ id: "energy-exchange", title: "能量转换与守恒", summary: "总量不变" }], edges: [] },
    threads: { learn: [
      { id: "u1", role: "user", createdAt: "2026-12-14T14:00:00Z", text: "【系统】计划已确认，开始教学。", meta: { system: true, label: "开始教学" } },
      { id: "a1", role: "assistant", createdAt: "2026-12-14T14:01:00Z", text: TEACH_MSG }
    ], practice: [] },
    attachments: [], createdAt: "2026-12-14T13:50:00Z", updatedAt: "2026-12-14T14:01:00Z"
  }],
  plugins: { installed: {}, favorites: {}, cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] },
  activeId: "pv", view: "session"
});

(async () => {
  const list = await (await fetch(BASE + "/json/list")).json();
  const page = list.find(t => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const shot = async (file) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(r.data, "base64")); };

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" });
  await sleep(600);

  const load = async (state) => {
    await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(state))}); 1`);
    await send("Page.reload", { ignoreCache: true });
    await sleep(900);
    await ev(`document.documentElement.dataset.theme="light"; document.querySelector(".sess").click(); 1`);
    await sleep(600);
  };

  await load(planState);
  await ev(`document.querySelector("[data-pace-picker]").scrollIntoView({ block: "center" }); 1`);
  await sleep(400);
  await shot("/workspace/预览/27-计划选节奏.png");

  await load(teachState("fast"));
  await ev(`document.querySelector("#thread").scrollTo({ top: 0 }); 1`);
  await sleep(350);
  await shot("/workspace/预览/28-快速节奏.png");

  await load(teachState("slow"));
  await ev(`document.querySelector("#thread").scrollTo({ top: 0 }); 1`);
  await sleep(350);
  await shot("/workspace/预览/29-缓慢节奏.png");

  console.log("shots done");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
