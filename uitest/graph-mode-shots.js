/* Captures preview screenshots for the graph view switch (v1.3.2). */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SETTINGS = { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "", model: "deepseek-flash", deepseekThinking: false };
const mkSess = (id, title, concepts, edges) => ({
  id, goal: title, title, background: "", phase: "teach", pace: "standard", probeDone: "ok",
  plan: { approach: "", nodes: [] }, graph: { concepts, edges },
  threads: { learn: [], practice: [] }, attachments: [],
  createdAt: "2026-12-14T10:00:00Z", updatedAt: "2026-12-14T10:00:00Z"
});
const S1 = mkSess("s-mech", "牛顿力学", [
  { id: "inertia", title: "惯性", summary: "物体保持原有运动状态的性质。" },
  { id: "force", title: "力", summary: "改变物体运动状态的原因。" },
  { id: "newton2", title: "牛顿第二定律", summary: "F = ma，合外力决定加速度。" },
  { id: "newton3", title: "作用力与反作用力", summary: "大小相等、方向相反、作用在不同物体上。" },
  { id: "friction", title: "摩擦力", summary: "阻碍相对运动或相对运动趋势的力。" },
  { id: "analysis", title: "受力分析", summary: "先定研究对象，再按顺序找力。" }
], [
  { from: "force", to: "newton2" }, { from: "inertia", to: "newton2" },
  { from: "newton2", to: "analysis" }, { from: "newton2", to: "friction" },
  { from: "newton3", to: "analysis" }
]);
const S2 = mkSess("s-energy", "能量与功", [
  { id: "work", title: "功", summary: "力在位移上的累积效果。" },
  { id: "ke", title: "动能", summary: "物体由于运动而具有的能量。" },
  { id: "pe", title: "势能", summary: "由位置或形变决定的能量。" },
  { id: "mech", title: "机械能守恒", summary: "只有重力或弹力做功时机械能不变。" },
  { id: "energy", title: "能量守恒定律", summary: "能量既不会凭空产生，也不会凭空消失。" }
], [
  { from: "work", to: "ke" }, { from: "ke", to: "mech" },
  { from: "pe", to: "mech" }, { from: "mech", to: "energy" }
]);
const S3 = mkSess("s-circ", "圆周运动", [
  { id: "v", title: "线速度", summary: "物体沿圆周运动的快慢。" },
  { id: "w", title: "角速度", summary: "单位时间转过的角度。" },
  { id: "a", title: "向心加速度", summary: "方向始终指向圆心的加速度。" },
  { id: "f", title: "向心力", summary: "产生向心加速度的合力。" },
  { id: "app", title: "圆周运动的应用", summary: "用向心力方程解决实际问题。" }
], [
  { from: "v", to: "a" }, { from: "w", to: "a" },
  { from: "a", to: "f" }, { from: "f", to: "app" }
]);
const STATE = {
  settings: SETTINGS, sessions: [S1, S2, S3],
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} }, creator: { messages: [] }, activeId: null, view: "home", graphMode: "mobile"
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
  const shot = async file => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(r.data, "base64")); };

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" }); await sleep(600);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true }); await sleep(800);

  /* 30 — concise mode with the view switch */
  await ev(`document.querySelector('.tab[data-view="graph"]').click(); 1`); await sleep(550);
  await shot("/workspace/预览/30-图谱视图切换.png");

  /* 31 — desktop original canvas */
  await ev(`document.querySelector('.gmode-btn[data-gmode="desktop"]').click(); 1`); await sleep(700);
  await ev(`document.querySelector(".g2-screen").scrollTop = 0; 1`);
  await shot("/workspace/预览/31-电脑原版图谱.png");

  /* 32 — zoomed in: node labels appear under the dots */
  const pt = JSON.parse(await ev(`(()=>{const i=window.__lhGraph.info(); const n=i.nodes.find(n=>n.label==="机械能守恒"); return JSON.stringify({x:i.rect.left+n.screenX, y:i.rect.top+n.screenY});})()`));
  for (let k = 0; k < 3; k++) {
    await ev(`(()=>{const c=document.querySelector("#g2Canvas"); c.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,deltaY:-200,clientX:${pt.x},clientY:${pt.y}})); return 1;})()`);
    await sleep(220);
  }
  await sleep(300);
  await shot("/workspace/预览/32-电脑原版-放大节点名.png");

  /* 33 — node detail card at fit view */
  await ev(`document.querySelector("#g2FitBtn").click(); 1`); await sleep(300);
  const p2 = JSON.parse(await ev(`(()=>{const i=window.__lhGraph.info(); const n=i.nodes.find(n=>n.label==="牛顿第二定律"); return JSON.stringify({x:i.rect.left+n.screenX, y:i.rect.top+n.screenY});})()`));
  await ev(`(()=>{const c=document.querySelector("#g2Canvas"); const o={bubbles:true,clientX:${p2.x},clientY:${p2.y},pointerId:1,pointerType:"touch",isPrimary:true}; c.dispatchEvent(new PointerEvent("pointerdown",o)); c.dispatchEvent(new PointerEvent("pointerup",o)); return 1;})()`);
  await sleep(300);
  await shot("/workspace/预览/33-电脑原版-节点详情.png");

  /* 34 — chains overlay */
  await ev(`window.__lhBack(); 1`); await sleep(150);
  await ev(`document.querySelector("#g2ChainsBtn").click(); 1`); await sleep(300);
  await shot("/workspace/预览/34-电脑原版-推理链.png");
  await ev(`document.querySelector("#g2ChainsClose").click(); 1`); await sleep(200);

  /* 35 — display settings panel */
  await ev(`document.querySelector("#g2SettingsBtn").click(); 1`); await sleep(300);
  await shot("/workspace/预览/35-电脑原版-显示设置.png");

  console.log("shots done", await ev(`JSON.stringify(window.__lhGraph.info().nodes.length)`));
  process.exit(0);
})().catch(e => { console.error("FAIL", String(e).slice(0, 600)); process.exit(1); });
