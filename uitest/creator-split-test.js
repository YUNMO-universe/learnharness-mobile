const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";

function bigHtml(ticks) {
  let rows = "";
  for (let i = 0; i < ticks; i++) rows += '<div class="c" style="width:12px;height:12px;border-radius:3px;background:var(--lh-surface-2)"></div>';
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{padding:20px 16px;font-family:var(--lh-font)}
h1{font-family:var(--lh-font-read);font-size:20px;margin:0 0 12px}
.grid{display:grid;grid-template-columns:repeat(15,1fr);gap:3px}
.c{aspect-ratio:1;border-radius:3px;background:var(--lh-surface-2)}
</style></head>
<body><h1>学习热力图</h1><div class="grid">${rows}</div>
<script>
var n = 0;
LH.store.get("n", 0).then(function(v){ n = Number(v)||0; document.title = "ready n=" + n; });
document.querySelector(".grid").addEventListener("click", function(){ n++; LH.store.set("n", n); LH.toast("+1"); });
</script></body></html>`;
}

const MAN_NO_ENTRY = {
  id: "activity-heatmap", name: "学习热力图", version: "1.0.0", author: "Learner", glyph: "热",
  description: "按天记录学习次数，用热力图回看坚持情况。", tags: ["学习记录"],
  effects: ["记录每天学习次数并显示热力图", "数据保存在本机"],
  capabilities: { ui: { title: "学习热力图" } }
};
const MAN_BIG_INLINE = {
  id: "activity-heatmap", name: "学习热力图", version: "1.0.0", author: "Learner", glyph: "热",
  description: "按天记录学习次数，用热力图回看坚持情况。", tags: ["学习记录"],
  effects: ["记录每天学习次数并显示热力图", "数据保存在本机"],
  capabilities: { ui: { title: "学习热力图", entry: bigHtml(150) } }
};

const HTML = bigHtml(150); // ~20KB
const R_TRUNC = "我来校验一下。\n\n" + F + "lh-tool\n" + JSON.stringify({ tool: "validate_plugin", args: { plugin: MAN_BIG_INLINE } }).slice(0, 900) + "\n" + F;
const R_SPLIT_VALIDATE = "改用分块写法重新校验。\n\n" + F + "lh-tool\n" +
  JSON.stringify({ tool: "validate_plugin", args: { plugin: MAN_NO_ENTRY } }) + "\n" + F + "\n" + F + "html\n" + HTML + "\n" + F;
const R_SPLIT_PROPOSE = F + "lh-tool\n" + JSON.stringify({ tool: "propose_plugin", args: { plugin: MAN_NO_ENTRY } }) + "\n" + F;
const R_DONE = "做好了：**学习热力图** 是一个界面插件，点卡片里的「安装并启用」即可。";
const R_HTML_TRUNC = "再试一次。\n\n" + F + "lh-tool\n" + JSON.stringify({ tool: "validate_plugin", args: { plugin: MAN_NO_ENTRY } }) + "\n" + F + "\n" + F + "html\n" + HTML.slice(0, 1200);
const R_EMPTY = " \n\n ";
const R_SPLIT2_VALIDATE = F + "lh-tool\n" + JSON.stringify({ tool: "validate_plugin", args: { plugin: Object.assign({}, MAN_NO_ENTRY, { id: "focus-heat", name: "专注热图" }) } }) + "\n" + F + "\n" + F + "html\n" + bigHtml(20) + "\n" + F;
const R_SPLIT2_PROPOSE = F + "lh-tool\n" + JSON.stringify({ tool: "propose_plugin", args: { plugin: Object.assign({}, MAN_NO_ENTRY, { id: "focus-heat", name: "专注热图" }) } }) + "\n" + F;
const R_SPLIT2_DONE = "好了，**专注热图** 已经生成安装卡片。";

const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-v4-pro", deepseekThinking: true },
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
        if (body.stream === false) return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
        window.__reqs.push(body);
        const q = window.__q || [];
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

  // ---- scenario 1: truncated inline JSON -> split format -> card ----
  await ev(`window.__q = ${JSON.stringify([R_TRUNC, R_SPLIT_VALIDATE, R_SPLIT_PROPOSE, R_DONE])}; 1`);
  await ev(`window.__lhCreator.send("做一个Activity heatmap插件")`);
  await waitFor(`!window.__lhCreator.isStreaming() && document.querySelectorAll(".pcard").length > 0`, 12000);
  await sleep(500);
  console.log("S1 chips:", await ev(`JSON.stringify([...document.querySelectorAll(".ctool")].map(x => x.textContent.replace(/\\s+/g," ").trim()))`));
  console.log("S1 card:", await ev(`(()=>{const c=document.querySelector(".pcard"); return c ? c.querySelector(".pc-name").textContent.replace(/\\s+/g," ").trim() + " | " + c.querySelector(".pc-sub").textContent.replace(/\\s+/g," ").trim() : "NONE"})()`));
  console.log("S1 draft entry KB:", await ev(`(()=>{const d=JSON.parse(localStorage.getItem("lh.state.v1")).plugins.drafts["activity-heatmap"]; return d && d.capabilities.ui ? Math.round(d.capabilities.ui.entry.length/1024*10)/10 : "NONE"})()`));
  console.log("S1 html leaked into prose:", await ev(`[...document.querySelectorAll("#cThread .md")].some(x => x.textContent.indexOf("<!DOCTYPE") >= 0)`));
  console.log("S1 tool results:", await ev(`JSON.stringify(JSON.parse(localStorage.getItem("lh.state.v1")).creator.messages.filter(m=>m.meta&&m.meta.tool).map(m=>m.text.slice(0,150)))`));
  console.log("S1 reqs:", await ev(`JSON.stringify(window.__reqs.map(b => ({mt: b.max_tokens, th: b.thinking && b.thinking.type})))`));

  // ---- scenario 2: truncated html block -> clear error; empty reply -> auto retry -> success ----
  await ev(`document.querySelector('.tab[data-view="settings"]').click()`); await sleep(300);
  await ev(`document.querySelector("#creatorBtn").click()`); await sleep(400);
  await ev(`document.querySelector("[data-action]") ? 1 : 0`);
  await ev(`(()=>{const b=[...document.querySelectorAll("button")].find(x=>x.textContent.trim()==="新对话"); if(b) b.click(); return 1})()`);
  await sleep(300);
  await ev(`document.querySelector("#sheetOk").click(); 1`);
  await sleep(500);
  await ev(`window.__reqs = []; window.__q = ${JSON.stringify([R_HTML_TRUNC, R_EMPTY, R_SPLIT2_VALIDATE, R_SPLIT2_PROPOSE, R_SPLIT2_DONE])}; 1`);
  await ev(`window.__lhCreator.send("做另一个热图")`);
  await waitFor(`!window.__lhCreator.isStreaming() && document.querySelectorAll(".pcard").length > 0`, 15000);
  await sleep(500);
  console.log("S2 chips:", await ev(`JSON.stringify([...document.querySelectorAll(".ctool")].map(x => x.textContent.replace(/\\s+/g," ").trim()))`));
  console.log("S2 card:", await ev(`(()=>{const c=[...document.querySelectorAll(".pcard")].pop(); return c ? c.querySelector(".pc-name").textContent.replace(/\\s+/g," ").trim() + " | " + c.querySelector(".pc-sub").textContent.replace(/\\s+/g," ").trim() : "NONE"})()`));
  console.log("S2 reqs count:", await ev(`window.__reqs.length`), "| nudge sent:", await ev(`JSON.stringify(JSON.parse(localStorage.getItem("lh.state.v1")).creator.messages.filter(m=>m.meta&&m.meta.name==="空回复重试").length)`));
  console.log("S2 errors in UI:", await ev(`JSON.stringify([...document.querySelectorAll(".card-head")].map(x=>x.textContent))`));
  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
