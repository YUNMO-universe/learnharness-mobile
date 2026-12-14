const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false },
  sessions: [], plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] }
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
    else if (m.method === "Runtime.exceptionThrown") errs.push(JSON.stringify(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text).slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("EVAL " + JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result.value;
  };
  const waitFor = async (expr, timeout = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(120); } return false; };
  const setFiles = async (files) => {
    const doc = await send("DOM.getDocument", { depth: 1 });
    const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#fileInput" });
    await send("DOM.setFileInputFiles", { nodeId: node.nodeId, files });
  };

  await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__lastReq = null;
    (function(){
      const real = window.fetch.bind(window);
      window.fetch = function(url, opts){
        const u = String(url);
        if (u.indexOf("https://api.deepseek.com") !== 0) return real(url, opts);
        const body = JSON.parse((opts && opts.body) || "{}");
        if (body.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
        window.__lastReq = body;
        const text = "好的，我们先从直觉开始。";
        const sse = "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\\n\\ndata: [DONE]\\n\\n";
        return Promise.resolve(new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
      };
    })();
  ` });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" });
  await sleep(700);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true });
  await sleep(900);
  await ev(`document.querySelector("#newBtn").click()`); await sleep(500);

  await setFiles(["/tmp/attach-a.md", "/tmp/attach-b.txt"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 2`);
  console.log("1) selected:", await ev(`JSON.stringify([...document.querySelectorAll(".attach-item")].map(x => x.textContent.replace(/\\s+/g," ").trim()))`));
  await ev(`document.querySelectorAll(".attach-item .attach-x")[1].click()`); await sleep(200);
  console.log("   after remove:", await ev(`document.querySelectorAll(".attach-item").length`));
  await setFiles(["/tmp/attach-b.txt"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 2`);

  await ev(`document.querySelector("#goal").value = "理解自由落体"; document.querySelector("#bg").value = "初中物理"; document.querySelector("#startBtn").click()`);
  await waitFor(`!!window.__lastReq`, 6000);
  await sleep(500);
  const sess = await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; return JSON.stringify({goal:s.goal, n:s.attachments.length, files:s.attachments.map(a=>({name:a.name,chars:a.text.length,trunc:a.truncated})), intro:s.threads.learn[0].text, systemHasNewton:window.__lastReq.messages[0].content.indexOf("牛顿第二定律")>=0, systemHasFileHeader:window.__lastReq.messages[0].content.indexOf("学习者附带的学习资料")>=0, systemHasQuote:window.__lastReq.messages[0].content.indexOf("空气阻力")>=0})})()`);
  console.log("2) session:", sess);

  // unsupported PDF
  await ev(`document.querySelector("#backBtn").click()`); await sleep(400);
  await ev(`document.querySelector("#newBtn").click()`); await sleep(400);
  await setFiles(["/tmp/attach-c.pdf"]);
  await sleep(700);
  console.log("3) pdf rejected -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await ev(`(document.querySelector("#toast")||{}).textContent || ""`));

  // oversize / truncation
  await setFiles(["/tmp/attach-big.txt"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 1`);
  console.log("4) big selected meta:", await ev(`document.querySelector(".attach-item .attach-meta").textContent`));
  await ev(`window.__lastReq = null; document.querySelector("#goal").value = "第二个目标"; document.querySelector("#startBtn").click()`);
  await waitFor(`!!window.__lastReq`, 6000);
  await sleep(400);
  console.log("   stored:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; const a=s.attachments[0]; return JSON.stringify({goal:s.goal, storedChars:a.text.length, truncated:a.truncated, systemNote:window.__lastReq.messages[0].content.indexOf("内容过长，已截断")>=0})})()`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
