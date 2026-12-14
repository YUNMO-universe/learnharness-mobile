/* Captures the preview screenshots for the follow-up feature (v1.2.9). */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SESS = {
  id: "pv", goal: "理解能量守恒与自由落体：为什么重的物体下落不会更快", title: "理解能量守恒与自由落体", background: "", phase: "teach", probeDone: "ok",
  plan: { approach: "", nodes: [{ id: "energy-exchange", title: "能量转换与守恒", deps: [] }, { id: "free-fall-speed", title: "自由落体速度", deps: ["energy-exchange"] }] },
  graph: { concepts: [
    { id: "energy-exchange", title: "能量转换与守恒", summary: "能量只能从一种形式变成另一种，总量不变" },
    { id: "free-fall-speed", title: "自由落体速度", summary: "$v=\\sqrt{2gh}$，与质量无关" }
  ], edges: [{ from: "energy-exchange", to: "free-fall-speed" }] },
  threads: {
    learn: [
      { id: "a1", role: "assistant", createdAt: "2026-12-14T12:00:00Z", text: "对——不变。\n\n因为等式两边同时有 $m$：左边是 $mgh$，右边是 $\\tfrac12 mv^2$。约掉之后，$v=\\sqrt{2gh}$ 里根本没有质量。重的东西受的重力大，但需要加速的质量也同样大，两个效应精确抵消。\n\n> [!IMPORTANT]\n> 只要阻力可以忽略，**自由落体速度**只由高度决定。\n\n这就是**能量守恒**那条结构的用处：它让你知道为什么不必再问这个问题。" }
    ],
    practice: []
  },
  attachments: [], createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T12:00:00Z"
};
const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false },
  sessions: [SESS], plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] },
  activeId: "pv", view: "session"
};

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
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true });
  await sleep(900);
  await ev(`document.querySelector(".sess").click(); 1`);
  await sleep(500);
  await shot("/workspace/预览/22-追问入口.png");
  await ev(`document.querySelector(".followup-btn").click(); 1`);
  await sleep(450);
  await shot("/workspace/预览/23-追问面板.png");
  console.log("shots done");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
