const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));

const MAN = {
  id: "fmt-test", name: "格式测试", version: "0.1.0", author: "tester", glyph: "测",
  description: "验证工具块解析容错。",
  effects: ["教学阶段追加一条规则"],
  capabilities: { prompt: [{ phase: "teach", text: "每推进一步后停顿，等我复述。" }] }
};
const F = "```";
const R1 = "先读清单规范。\n\n" + F + "json\n" + JSON.stringify({ tool: "readDocs", args: { topic: "manifest" } }) + "\n" + F;
const R2 = "我试着校验一下。\n\n" + F + "lh-tool\n" + '{"tool":"validate_plugin","args":{"plugin":{"id":"trunc","name":"截断","version":"0.1.0","capabilities":{"ui":{"title":"x","entry":"<!DOCTYPE html><html><body>' + "x".repeat(600) + "\n" + F;
const R3 = "换一个方式读界面规范。\n\n" + F + "lh-tool\n" + '{"tool":"read_docs","args":{"topic":"ui","note":"第一行\n第二行"}}\n' + F;
const R4 = F + "lh-tool\n" + JSON.stringify({ tool: "proposePlugin", args: { plugin: MAN } }) + "\n" + F;
const R5 = "好了：**格式测试** 是一个提示词插件，装完后在教学阶段追加一条复述规则。点卡片里的「安装并启用」即可。";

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

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__cfQueue = [];
    (function(){
      const real = window.fetch.bind(window);
      window.fetch = function(url, opts){
        const u = String(url);
        if (u.indexOf("https://api.deepseek.com") !== 0) return real(url, opts);
        const body = JSON.parse((opts && opts.body) || "{}");
        if (body.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
        const q = window.__cfQueue || [];
        const text = q.length ? q.shift() : "完成。";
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
  await ev(`document.querySelector('.tab[data-view="settings"]').click()`); await sleep(400);
  await ev(`document.querySelector("#creatorBtn").click()`); await sleep(500);
  await ev(`window.__cfQueue = ${JSON.stringify([R1, R2, R3, R4, R5])}; 1`);
  await ev(`window.__lhCreator.send("做一个格式测试插件")`);
  await waitFor(`!window.__lhCreator.isStreaming() && document.querySelectorAll(".pcard").length > 0`, 10000);
  await sleep(400);
  console.log("chips:", await ev(`JSON.stringify([...document.querySelectorAll(".ctool")].map(x => x.textContent.replace(/\\s+/g, " ").trim()))`));
  console.log("card:", await ev(`(()=>{const c=document.querySelector(".pcard"); return c ? c.querySelector(".pc-name").textContent.replace(/\\s+/g," ").trim() : "NONE"})()`));
  console.log("tool results:", await ev(`JSON.stringify(JSON.parse(localStorage.getItem("lh.state.v1")).creator.messages.filter(m=>m.meta&&m.meta.tool).map(m=>m.text.slice(0,120)))`));
  console.log("draft:", await ev(`Object.keys(JSON.parse(localStorage.getItem("lh.state.v1")).plugins.drafts).join(",")`));
  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
