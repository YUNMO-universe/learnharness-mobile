const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const txt = fs.readFileSync("/root/uploads/1797248204431043227-粘贴内容_20261214_193638.txt", "utf8").split(/\r?\n/);
const rawJsonLine = txt.find(l => l.trim().indexOf('{"tool":"validate_plugin"') === 0);
const htmlStart = txt.findIndex(l => l.trim() === "```html");
const htmlEnd = txt.length - 1 - [...txt].reverse().findIndex(l => l.trim() === "```");
let html = txt.slice(htmlStart + 1, htmlEnd).join("\n");
// repair KaTeX/copy corruption observed in the pasted log ($('x') -> ( ′ x ′ ))
html = html.replace(/\(\s*\n′\n\s*([A-Za-z]+)\s*\n′\n\s*\)\.innerHTML=g;\('months'\).innerHTML=m;/g, "$('$1').innerHTML=g;$('months').innerHTML=m;");
html = html.replace(/\(\s*\n′\n\s*([A-Za-z]+)\s*\n′\n\s*\)\.textContent=s\.today;\(\'sCur\'\).textContent=s\.cur;/g, "$('$1').textContent=s.today;$('sCur').textContent=s.cur;");
html = html.replace(/\(\s*\n′\n\s*([A-Za-z]+)\s*\n′\n\s*\)\.textContent=s\.mx;\(\'sActive\'\).textContent=s\.active;/g, "$('$1').textContent=s.mx;$('sActive').textContent=s.active;");
const R1 = "找到原因了：界面代码不该塞进 JSON 字符串（那样转义后太长被截断），应该放在工具块后面。\n\n" + rawJsonLine + "\n\n```html\n" + html + "\n```";
const manifest = JSON.parse(rawJsonLine).args.plugin;
const R2 = "```lh-tool\n" + JSON.stringify({ tool: "propose_plugin", args: { plugin: manifest } }) + "\n```";
const R3 = "做好了：**学习热力图** 已生成安装卡片，点「安装并启用」。";
const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false },
  sessions: [], plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] }
};
(async () => {
  console.log("raw json len", rawJsonLine.length, "html len", html.length, "manifest id", manifest.id, "html has broken prime chars:", /[′]/.test(html));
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
  const ev = async expr => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error("EVAL " + JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const waitFor = async (expr, timeout = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(120); } return false; };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__q = []; window.__reqs = [];
    (function(){
      const real = window.fetch.bind(window);
      window.fetch = function(url, opts){
        const u = String(url);
        if (u.indexOf("https://api.deepseek.com") !== 0) return real(url, opts);
        const body = JSON.parse((opts && opts.body) || "{}");
        if (body.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 }));
        window.__reqs.push(body);
        const q = window.__q || [];
        const text = q.length ? q.shift() : "完成。";
        const sse = "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\\n\\ndata: [DONE]\\n\\n";
        return Promise.resolve(new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
      };
    })();
  ` });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" }); await sleep(700);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`document.querySelector('.tab[data-view="settings"]').click()`); await sleep(400);
  await ev(`document.querySelector("#creatorBtn").click()`); await sleep(500);
  await ev(`window.__q = ${JSON.stringify([R1, R2, R3])}; 1`);
  await ev(`window.__lhCreator.send("做一个Activity heatmap插件")`);
  await waitFor(`!window.__lhCreator.isStreaming()`, 12000);
  await sleep(600);
  console.log("chips:", await ev(`JSON.stringify([...document.querySelectorAll(".ctool")].map(x => x.textContent.replace(/\\s+/g," ").trim()))`));
  console.log("cards:", await ev(`document.querySelectorAll(".pcard").length`));
  console.log("reqs:", await ev(`window.__reqs.length`));
  console.log("msgs:", await ev(`JSON.stringify(JSON.parse(localStorage.getItem("lh.state.v1")).creator.messages.map(m=>({role:m.role,tools:m.tools?m.tools.map(t=>t.label):undefined,text:(m.text||"").slice(0,60)})))`));
  console.log("draft entry KB:", await ev(`(()=>{const d=JSON.parse(localStorage.getItem("lh.state.v1")).plugins.drafts["activity-heatmap"]; return d && d.capabilities.ui ? Math.round(d.capabilities.ui.entry.length/1024*10)/10 : "NONE"})()`));
  console.log("html leaked:", await ev(`[...document.querySelectorAll("#cThread .md")].some(x => x.textContent.indexOf("DOCTYPE") >= 0)`));
  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
