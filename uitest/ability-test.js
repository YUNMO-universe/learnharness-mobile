const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.env.UITEST_OUT || "/tmp/ability";
fs.mkdirSync(OUT, { recursive: true });
const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false },
  sessions: [
    {
      id: "s1", goal: "理解牛顿定律", title: "理解牛顿定律", background: "", phase: "practice",
      probeDone: "能说出 F=ma", plan: { nodes: [{ id: "n1", title: "惯性" }, { id: "n2", title: "力" }, { id: "n3", title: "质量" }, { id: "n4", title: "加速度" }] },
      graph: { concepts: [
        { id: "inertia", title: "惯性", summary: "不受外力保持运动状态" },
        { id: "force", title: "力", summary: "改变运动状态的原因" },
        { id: "mass", title: "质量", summary: "惯性大小的量度" }
      ], edges: [{ from: "force", to: "inertia" }] },
      threads: {
        learn: [
          { role: "assistant", createdAt: "2026-12-12T09:00:00Z", blocks: [{ type: "question", data: { prompt: "q1", options: ["a", "b"], answer: 0 } }] },
          { role: "user", createdAt: "2026-12-12T09:01:00Z", meta: { kind: "answer", correct: true, node: "inertia" }, text: "A", answer: { sel: 0, correct: true, conf: 80 } },
          { role: "assistant", createdAt: "2026-12-12T09:05:00Z", blocks: [{ type: "question", data: { prompt: "q2", options: ["a", "b"], answer: 1 } }] },
          { role: "user", createdAt: "2026-12-12T09:06:00Z", meta: { kind: "answer", correct: true, node: "force" }, text: "B", answer: { sel: 1, correct: true, conf: 70 } }
        ],
        practice: [
          { role: "assistant", createdAt: "2026-12-13T10:00:00Z", blocks: [{ type: "question", data: { prompt: "q3", options: ["a", "b"], answer: 0 } }] },
          { role: "user", createdAt: "2026-12-13T10:02:00Z", meta: { kind: "answer", correct: true, node: "mass" }, text: "A", answer: { sel: 0, correct: true, conf: 60 } },
          { role: "assistant", createdAt: "2026-12-13T10:06:00Z", blocks: [{ type: "question", data: { prompt: "q4", options: ["a", "b"], answer: 0 } }] },
          { role: "user", createdAt: "2026-12-13T10:08:00Z", meta: { kind: "answer", correct: false, node: "mass" }, text: "B", answer: { sel: 1, correct: false, conf: 50 } }
        ]
      },
      attachments: [], createdAt: "2026-12-12T08:50:00Z", updatedAt: "2026-12-13T10:10:00Z"
    },
    { id: "s2", goal: "傅里叶变换", title: "傅里叶变换", background: "", phase: "probe", probeDone: null, plan: null, graph: { concepts: [], edges: [] }, threads: { learn: [], practice: [] }, createdAt: "2026-12-14T08:00:00Z", updatedAt: "2026-12-14T08:05:00Z" }
  ],
  plugins: {
    installed: {
      "socratic-mode": { id: "socratic-mode", name: "苏格拉底模式", glyph: "问", version: "1.0.0", author: "LearnHarness Mobile", description: "每一步都先让你自己推。", enabled: true, source: "builtin", kind: "prompt", capabilities: { prompt: [{ phase: "teach", text: "ask" }] } }
    },
    favorites: [], cache: {}, drafts: {
      "heatmap": { id: "heatmap", name: "学习热力图", version: "1.0.0", author: "Learner", description: "活动热力图", capabilities: { ui: { title: "热力图", entry: "<html></html>" } } }
    }, data: {}
  },
  review: { cards: {
    "s1::inertia": { key: "s1::inertia", front: "惯性", back: "…", sessionId: "s1", sessionTitle: "理解牛顿定律", due: Date.now() - 86400000, reps: 2, ease: 2.5, interval: 3, last: Date.now() - 86400000 },
    "s1::force": { key: "s1::force", front: "力", back: "…", sessionId: "s1", sessionTitle: "理解牛顿定律", due: Date.now() + 86400000, reps: 1, ease: 2.5, interval: 1, last: Date.now() - 3600000 },
    "s1::mass": { key: "s1::mass", front: "质量", back: "…", sessionId: "s1", sessionTitle: "理解牛顿定律", due: Date.now() - 1000, reps: 0, ease: 2.5, interval: 0, last: null }
  } },
  creator: { messages: [] }
};
(async () => {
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
  const waitFor = async (expr, timeout = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(120); } return false; };
  const shot = async p => { const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }); fs.writeFileSync(p, Buffer.from(r.data, "base64")); };

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" }); await sleep(800);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true }); await sleep(1000);

  console.log("tabs:", await ev(`JSON.stringify([...document.querySelectorAll(".tab")].map(t=>t.dataset.view+":"+t.textContent.trim()))`));
  await ev(`document.querySelector('.tab[data-view="ability"]').click()`); await sleep(500);
  console.log("header:", await ev(`document.querySelector("#tbTitle").textContent + " | " + document.querySelector("#tbSub").textContent`));
  console.log("active:", await ev(`document.querySelector(".tab.active").dataset.view`));
  console.log("hero:", await ev(`document.querySelector(".ab-score .n").textContent + " | " + JSON.stringify([...document.querySelectorAll(".ab-stat")].map(x=>x.textContent.replace(/\\s+/g," ").trim()))`));
  console.log("radar:", await ev(`JSON.stringify({svg:!!document.querySelector("svg.radar"), labels:[...document.querySelectorAll(".rd-label")].map(x=>x.textContent), vals:[...document.querySelectorAll(".rd-val")].map(x=>x.textContent), pts:document.querySelector(".rd-shape").getAttribute("points").split(" ").length})`));
  console.log("dims:", await ev(`JSON.stringify([...document.querySelectorAll(".ab-dim")].map(x=>({t:x.querySelector(".ab-dim-top").textContent.replace(/\\s+/g," ").trim(), s:x.querySelector(".ab-dim-sub").textContent, w:x.querySelector(".ab-bar i").style.width})))`));
  console.log("advice:", await ev(`document.querySelector(".ab-advice p").textContent + " | btn=" + document.querySelector("#abAdviceBtn").textContent`));
  console.log("tiles:", await ev(`JSON.stringify([...document.querySelectorAll(".ab-tile")].map(x=>x.id+": "+x.querySelector("strong").textContent+" / "+x.querySelector("em").textContent))`));
  console.log("installed rows:", await ev(`JSON.stringify([...document.querySelectorAll(".ab-plug")].map(x=>x.dataset.pid+" | "+x.querySelector(".pname").textContent+" | "+x.querySelector(".pstate").textContent))`));
  await shot(`${OUT}/17-能力图表与插件入口.png`);

  // detail sheet from installed row
  await ev(`document.querySelector(".ab-plug").click()`); await sleep(500);
  console.log("detail sheet:", await ev(`document.querySelector("#sheetMask").classList.contains("show") + " | " + (document.querySelector("#sheet h3")||{}).textContent`));
  await ev(`window.__lhBack()`); await sleep(300);
  console.log("sheet closed:", await ev(`!document.querySelector("#sheetMask").classList.contains("show")`));

  // store round-trip (store is now a root tab)
  await ev(`document.querySelector("#storeBtn").click()`); await sleep(600);
  console.log("store:", await ev(`document.querySelector("#tbTitle").textContent + " | backHidden=" + document.querySelector("#backBtn").classList.contains("hidden") + " | cards=" + document.querySelectorAll(".plug").length + " | activeTab=" + document.querySelector(".tab.active").dataset.view`));
  await ev(`document.querySelector('.tab[data-view="ability"]').click()`); await sleep(400);
  console.log("store -> ability tab:", await ev(`document.querySelector("#tbTitle").textContent`));

  // creator from ability and back
  await ev(`document.querySelector("#plCreator").click()`); await sleep(500);
  console.log("creator:", await ev(`document.querySelector("#tbTitle").textContent`));
  await ev(`document.querySelector("#backBtn").click()`); await sleep(400);
  console.log("creator back ->", await ev(`document.querySelector("#tbTitle").textContent`));

  // creator from store and back returns store
  await ev(`document.querySelector("#storeBtn").click()`); await sleep(400);
  await ev(`document.querySelector("#plCreator").click()`); await sleep(400);
  await ev(`document.querySelector("#backBtn").click()`); await sleep(400);
  console.log("creator(from store) back ->", await ev(`document.querySelector("#tbTitle").textContent`));
  await ev(`document.querySelector('.tab[data-view="ability"]').click()`); await sleep(400);

  // review + mistakes
  await ev(`document.querySelector("#reviewBtn").click()`); await sleep(500);
  console.log("review:", await ev(`document.querySelector("#tbTitle").textContent + " | " + document.querySelector("#tbSub").textContent`));
  await ev(`document.querySelector("#backBtn").click()`); await sleep(400);
  console.log("review back ->", await ev(`document.querySelector("#tbTitle").textContent`));
  await ev(`document.querySelector("#mistakesBtn").click()`); await sleep(500);
  console.log("mistakes:", await ev(`document.querySelector("#tbTitle").textContent + " | items=" + document.querySelectorAll(".mist").length`));
  await ev(`document.querySelector("#backBtn").click()`); await sleep(400);
  console.log("mistakes back ->", await ev(`document.querySelector("#tbTitle").textContent`));

  // advice action: mistakes (since mistakes > 0)
  await ev(`document.querySelector("#abAdviceBtn").click()`); await sleep(400);
  console.log("advice action ->", await ev(`document.querySelector("#tbTitle").textContent`));
  await ev(`document.querySelector("#backBtn").click()`); await sleep(300);

  // empty state
  await ev(`localStorage.setItem("lh.state.v1", JSON.stringify({ settings:${JSON.stringify(STATE.settings)}, sessions: [], plugins:{installed:{},favorites:[],cache:{},drafts:{},data:{}}, review:{cards:{}}, creator:{messages:[]} })); 1`);
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`document.querySelector('.tab[data-view="ability"]').click()`); await sleep(400);
  console.log("empty:", await ev(`document.querySelector(".ab-score .n").textContent + " | " + (document.querySelector(".ab-nodata")||{}).textContent + " | tiles=" + document.querySelectorAll(".ab-tile").length + " | empty=" + (document.querySelector(".empty")||{}).textContent.replace(/\\s+/g," ").trim()`));
  await shot(`${OUT}/18-能力图表空状态.png`);

  // dark mode with data
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`document.querySelector('.tab[data-view="ability"]').click()`); await sleep(400);
  await shot(`${OUT}/19-能力图表深色.png`);
  console.log("dark theme:", await ev(`document.documentElement.dataset.theme + " | radar=" + !!document.querySelector("svg.radar")`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
