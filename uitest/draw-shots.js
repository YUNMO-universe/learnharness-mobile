/* Captures preview screenshots for the drawing/plot feature (v1.3.0). */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";

const PLOT = {
  title: "落地速度随高度的变化",
  xlabel: "高度 h (m)",
  ylabel: "速度 v (m/s)",
  xmin: 0, xmax: 5, ymin: 0, ymax: 10,
  curves: [{ expr: "sqrt(2*9.8*x)", label: "v = √(2gh)" }],
  points: [{ x: 1, y: 4.43, label: "h=1 → 4.4" }, { x: 4, y: 8.86, label: "h=4 → 8.9" }],
  caption: "高度变成 4 倍，落地速度只变成 2 倍——因为 $v$ 与 $\\sqrt{h}$ 成正比。"
};

const DIAGRAM = {
  title: "能量转换示意",
  caption: "忽略空气阻力时，减少的势能全部变成动能；有阻力时，一部分会变成热。",
  svg: `<svg viewBox="0 0 640 300" xmlns="http://www.w3.org/2000/svg">
<defs><marker id="ar" markerWidth="10" markerHeight="10" refX="8" refY="4" orient="auto"><path d="M0,0 L9,4 L0,8 Z" fill="#3f3ac7"/></marker></defs>
<rect x="40" y="42" width="200" height="96" rx="14" fill="#eceafe" stroke="#3f3ac7" stroke-width="2.5"/>
<text x="140" y="84" text-anchor="middle" font-size="23" font-weight="700" fill="#1f2937">势能</text>
<text x="140" y="114" text-anchor="middle" font-size="17" fill="#6b7280">mgh</text>
<line x1="248" y1="90" x2="384" y2="90" stroke="#3f3ac7" stroke-width="3" marker-end="url(#ar)"/>
<text x="316" y="70" text-anchor="middle" font-size="14" fill="#3f3ac7">减少</text>
<text x="316" y="118" text-anchor="middle" font-size="14" fill="#3f3ac7">转移</text>
<rect x="400" y="42" width="200" height="96" rx="14" fill="#e3f2e9" stroke="#1f6f4d" stroke-width="2.5"/>
<text x="500" y="84" text-anchor="middle" font-size="23" font-weight="700" fill="#1f2937">动能</text>
<text x="500" y="114" text-anchor="middle" font-size="17" fill="#6b7280">½mv²</text>
<path d="M500 146 L500 186" fill="none" stroke="#6b7280" stroke-width="2.5" stroke-dasharray="7 5" marker-end="url(#ar)"/>
<text x="514" y="174" font-size="14" fill="#6b7280">有阻力时</text>
<rect x="400" y="196" width="200" height="56" rx="12" fill="#fbf0dd" stroke="#9a5b00" stroke-width="2" stroke-dasharray="6 4"/>
<text x="500" y="230" text-anchor="middle" font-size="18" fill="#9a5b00">热能（空气阻力）</text>
<text x="140" y="232" text-anchor="middle" font-size="22" font-weight="700" fill="#3f3ac7">mgh = ½mv²</text>
<text x="140" y="262" text-anchor="middle" font-size="16" fill="#6b7280">v = √(2gh)，与质量无关</text>
</svg>`
};

const SESS = {
  id: "pv", goal: "理解能量守恒与自由落体：为什么重的物体下落不会更快", title: "理解能量守恒与自由落体", background: "", phase: "teach", probeDone: "ok",
  plan: { approach: "", nodes: [{ id: "energy-exchange", title: "能量转换与守恒", deps: [] }, { id: "free-fall-speed", title: "自由落体速度", deps: ["energy-exchange"] }] },
  graph: { concepts: [{ id: "energy-exchange", title: "能量转换与守恒", summary: "总量不变" }], edges: [] },
  threads: {
    learn: [
      { id: "a1", role: "assistant", createdAt: "2026-12-14T14:00:00Z", text:
        "把落地速度画成高度的函数：\n\n" + F + "lh-plot\n" + JSON.stringify(PLOT) + "\n" + F },
      { id: "a2", role: "assistant", createdAt: "2026-12-14T14:01:00Z", text:
        "再看能量是怎么流动的：\n\n" + F + "lh-drawing\n" + JSON.stringify(DIAGRAM) + "\n" + F }
    ],
    practice: []
  },
  attachments: [], createdAt: "2026-12-14T13:50:00Z", updatedAt: "2026-12-14T14:01:00Z"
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
  await ev(`document.documentElement.dataset.theme="light"; document.querySelector(".sess").click(); 1`);
  await sleep(600);
  await ev(`document.querySelector("#thread").scrollTo({top:0}); 1`);
  await sleep(350);
  await shot("/workspace/预览/24-函数图像.png");

  await ev(`document.querySelectorAll(".fig-card")[1].scrollIntoView({block:"center"}); 1`);
  await sleep(400);
  await shot("/workspace/预览/25-图解绘制.png");

  await ev(`document.querySelectorAll(".fig-card")[0].querySelector(".fig-body").click(); 1`);
  await sleep(450);
  await shot("/workspace/预览/26-放大查看.png");
  console.log("shots done");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
