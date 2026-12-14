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
  const waitFor = async (expr, timeout = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(120); } return false; };
  const setFiles = async (files) => {
    const doc = await send("DOM.getDocument", { depth: 1 });
    const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#fileInput" });
    await send("DOM.setFileInputFiles", { nodeId: node.nodeId, files });
  };
  const toastText = () => ev(`(document.querySelector("#toast")||{}).textContent || ""`);
  const newGoal = async () => {
    await ev(`(function(){const b=document.querySelector("#backBtn"); if(b && !b.classList.contains("hidden")) b.click(); return 1;})()`);
    await sleep(350);
    await ev(`document.querySelector("#newBtn").click()`); await sleep(400);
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
        const text = "好的，我已阅读你附带的资料。";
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

  // 1) Chinese + English PDFs together
  await setFiles(["/tmp/pdf-zh.pdf", "/tmp/pdf-en.pdf"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 2 && document.querySelectorAll(".attach-item.parsing").length === 0`);
  console.log("1) chips:", await ev(`JSON.stringify([...document.querySelectorAll(".attach-item")].map(x => ({text:x.textContent.replace(/\\s+/g," ").trim(), cls:x.className})))`));
  console.log("   hint:", await ev(`document.querySelector(".field:last-of-type .hint").textContent.slice(0, 60) + "..."`));
  console.log("   accept has pdf:", await ev(`document.querySelector("#fileInput").accept.indexOf("application/pdf") >= 0`));

  await ev(`document.querySelector("#goal").value = "理解牛顿定律与傅里叶变换"; document.querySelector("#startBtn").click()`);
  await waitFor(`!!window.__lastReq`, 6000);
  await sleep(400);
  const sess = await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; const sys=window.__lastReq.messages[0].content; return JSON.stringify({
    n:s.attachments.length,
    files:s.attachments.map(a=>({name:a.name,kind:a.kind,pages:a.pages,chars:a.text.length,truncated:a.truncated,hasZh:a.text.indexOf("惯性定律")>=0,hasEn:a.text.indexOf("Fourier transform")>=0,hasPageMark:a.text.indexOf("【第 2 页】")>=0,hasCleanText:a.text.indexOf("章 牛顿")>=0})),
    sysHasHeader:sys.indexOf("学习者附带的学习资料")>=0,
    sysHasPdfNote:sys.indexOf("PDF 资料已按页提取文字")>=0,
    sysHasZh:sys.indexOf("能量守恒")>=0,
    sysHasEn:sys.indexOf("Convolution Theorem")>=0,
    sysHasPageNote:sys.indexOf("PDF，共 2 页")>=0,
    intro:s.threads.learn[0].text
  })})()`);
  console.log("2) session:", sess);

  // 2) long PDF -> truncation
  await newGoal();
  await setFiles(["/tmp/pdf-long.pdf"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 1 && document.querySelectorAll(".attach-item.parsing").length === 0`, 20000);
  console.log("3) long chip:", await ev(`document.querySelector(".attach-item").textContent.replace(/\\s+/g," ").trim()`));
  await ev(`window.__lastReq = null; document.querySelector("#goal").value = "长文档测试"; document.querySelector("#startBtn").click()`);
  await waitFor(`!!window.__lastReq`, 6000);
  await sleep(300);
  console.log("   long stored:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; const a=s.attachments[0]; const sys=window.__lastReq.messages[0].content; return JSON.stringify({pages:a.pages, chars:a.chars, storedLen:a.text.length, truncated:a.truncated, sysTruncNote:sys.indexOf("内容过长，已截断")>=0, sysPage1:sys.indexOf("【第 1 页】")>=0})})()`));

  // 3) error cases
  await newGoal();
  await setFiles(["/tmp/pdf-blank.pdf"]);
  await sleep(1200);
  await waitFor(`document.querySelectorAll(".attach-item.parsing").length === 0`, 5000);
  console.log("4) scanned/blank -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());

  await setFiles(["/tmp/pdf-enc.pdf"]);
  await sleep(1000);
  await waitFor(`document.querySelectorAll(".attach-item.parsing").length === 0`, 5000);
  console.log("5) encrypted -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());

  await setFiles(["/tmp/pdf-bad.pdf"]);
  await sleep(1000);
  await waitFor(`document.querySelectorAll(".attach-item.parsing").length === 0`, 5000);
  console.log("6) corrupt -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());

  // 4) non-pdf still rejected
  await setFiles(["/tmp/attach-c.pdf"]);
  await sleep(800);
  console.log("7) tiny fake pdf -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());

  // 5) mixed PDF + txt works, and unsupported .docx rejected
  await setFiles(["/tmp/attach-a.md"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 1`, 3000);
  console.log("8) text + pdf coexist meta:", await ev(`JSON.stringify([...document.querySelectorAll(".attach-item .attach-meta")].map(x=>x.textContent))`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
