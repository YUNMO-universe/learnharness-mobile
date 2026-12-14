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
  const waitFor = async (expr, timeout = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(120); } return false; };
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

  console.log("0) accept has docx:", await ev(`document.querySelector("#fileInput").accept.indexOf(".docx") >= 0`), "| hint:", await ev(`document.querySelector(".field:last-of-type .hint").textContent.slice(0, 80) + "..."`));
  console.log("   fflate loaded lazily (expect undefined):", await ev(`typeof window.fflate`));

  // 1) Chinese + English docx
  await setFiles(["/tmp/doc-zh.docx", "/tmp/doc-en.docx"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 2 && document.querySelectorAll(".attach-item.parsing").length === 0`, 15000);
  console.log("1) chips:", await ev(`JSON.stringify([...document.querySelectorAll(".attach-item")].map(x => ({ico:x.querySelector(".attach-ico").textContent, name:x.querySelector(".attach-name").textContent, meta:x.querySelector(".attach-meta").textContent, cls:x.className})))`));
  await ev(`document.querySelector("#goal").value = "理解牛顿定律与傅里叶变换"; document.querySelector("#startBtn").click()`);
  await waitFor(`!!window.__lastReq`, 6000);
  await sleep(400);
  console.log("2) session:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; const sys=window.__lastReq.messages[0].content; return JSON.stringify({
    n:s.attachments.length,
    files:s.attachments.map(a=>({name:a.name,kind:a.kind,pages:a.pages,chars:a.text.length,truncated:a.truncated,hasZh:a.text.indexOf("惯性定律")>=0,hasEn:a.text.indexOf("Fourier transform")>=0,hasFootnote:a.text.indexOf("脚注内容")>=0,hasTable:a.text.indexOf("质量")>=0,hasBreak:a.text.indexOf("第二行说明")>=0,hasDeleted:a.text.indexOf("已删除文字")>=0})),
    sysHasHeader:sys.indexOf("学习者附带的学习资料")>=0,
    sysHasWordNote:sys.indexOf("Word 资料已提取正文文字")>=0,
    sysHasKindNote:sys.indexOf("（Word 文档）")>=0,
    sysHasZh:sys.indexOf("能量守恒")>=0,
    sysHasEn:sys.indexOf("Convolution Theorem")>=0,
    intro:s.threads.learn[0].text
  })})()`));

  // 2) long docx truncation
  await newGoal();
  await setFiles(["/tmp/doc-long.docx"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 1 && document.querySelectorAll(".attach-item.parsing").length === 0`, 25000);
  console.log("3) long chip:", await ev(`document.querySelector(".attach-item").textContent.replace(/\\s+/g," ").trim()`));
  await ev(`window.__lastReq = null; document.querySelector("#goal").value = "长 Word 测试"; document.querySelector("#startBtn").click()`);
  await waitFor(`!!window.__lastReq`, 6000);
  await sleep(300);
  console.log("   long stored:", await ev(`(()=>{const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; const a=s.attachments[0]; const sys=window.__lastReq.messages[0].content; return JSON.stringify({kind:a.kind, chars:a.chars, storedLen:a.text.length, truncated:a.truncated, sysTruncNote:sys.indexOf("内容过长，已截断")>=0, sysHasFirst:sys.indexOf("第 1 段")>=0})})()`));

  // 3) docx error cases
  await newGoal();
  await setFiles(["/tmp/doc-old.doc"]);
  await sleep(500);
  console.log("4) old .doc -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());
  await setFiles(["/tmp/doc-bad.docx"]);
  await sleep(700);
  console.log("5) corrupt docx -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());
  await setFiles(["/tmp/doc-nodoc.docx"]);
  await sleep(700);
  console.log("6) zip without document.xml -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());
  await setFiles(["/tmp/doc-blank.docx"]);
  await sleep(700);
  console.log("7) image-only docx -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());
  await setFiles(["/tmp/doc-31mb.docx"]);
  await sleep(500);
  console.log("8) 31MB docx -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());

  // 4) PDF size limits: 52MB rejected, 25MB accepted
  await setFiles(["/tmp/pdf-52mb.pdf"]);
  await sleep(500);
  console.log("9) 52MB pdf -> items:", await ev(`document.querySelectorAll(".attach-item").length`), "| toast:", await toastText());
  await setFiles(["/tmp/pdf-25mb.pdf"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 1 && document.querySelectorAll(".attach-item.parsing").length === 0`, 30000);
  console.log("10) 25MB pdf chip:", await ev(`document.querySelector(".attach-item").textContent.replace(/\\s+/g," ").trim()`));

  // 5) mixed pdf + docx + text coexist and parsing guard
  await setFiles(["/tmp/doc-zh.docx", "/tmp/attach-a.md"]);
  await waitFor(`document.querySelectorAll(".attach-item").length === 3 && document.querySelectorAll(".attach-item.parsing").length === 0`, 15000);
  console.log("11) mixed meta:", await ev(`JSON.stringify([...document.querySelectorAll(".attach-item .attach-meta")].map(x=>x.textContent))`));
  console.log("12) modules loaded:", await ev(`JSON.stringify({pdfjs: typeof window.pdfjsLib, fflate: typeof window.fflate, inflate: !!(window.fflate && window.fflate.inflateSync)})`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
