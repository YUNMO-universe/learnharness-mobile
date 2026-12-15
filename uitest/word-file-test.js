const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const path = require("path");
const { pathToFileURL } = require("url");
const URL = pathToFileURL(path.resolve(__dirname, "../app/assets/www/index.html")).href;
(async () => {
  const list = await (await fetch(BASE + "/json/list")).json();
  const page = list.find(t => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errs = []; const logs = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method === "Runtime.exceptionThrown") errs.push(String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 250));
    else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") logs.push(m.params.args.map(a => a.value || a.description).join(" ").slice(0, 200));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error("EVAL " + JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const waitFor = async (expr, timeout = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(120); } return false; };
  await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
  await send("Page.navigate", { url: URL }); await sleep(900);
  await ev(`document.querySelector("#newBtn").click()`); await sleep(500);
  const doc = await send("DOM.getDocument", { depth: 1 });
  const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#fileInput" });
  await send("DOM.setFileInputFiles", { nodeId: node.nodeId, files: ["/tmp/doc-zh.docx"] });
  await waitFor(`document.querySelectorAll(".attach-item").length === 1 && document.querySelectorAll(".attach-item.parsing").length === 0`, 15000);
  console.log("file:// chip:", await ev(`document.querySelector(".attach-item").textContent.replace(/\\s+/g," ").trim()`));
  console.log("url:", await ev(`location.href.slice(0,40)`), "| fflate:", await ev(`typeof window.fflate`), "| inflate:", await ev(`!!(window.fflate && window.fflate.inflateSync)`));
  console.log("JS errors:", errs.length ? errs : "none", "| console errors:", logs.length ? logs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
