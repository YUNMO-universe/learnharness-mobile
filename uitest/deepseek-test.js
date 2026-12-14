const fs = require("fs");

const BASE = "http://127.0.0.1:9222";
const OUT = "/tmp/cshots";
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const LEGACY_STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com/v1", apiKey: "", model: "deepseek-chat" },
  sessions: [],
  plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} },
  review: { cards: {} },
  creator: { messages: [] }
};

(async () => {
  const list = await (await fetch(BASE + "/json/list")).json();
  const page = list.find(t => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method === "Runtime.exceptionThrown") errs.push(JSON.stringify(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text).slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("EVAL ERR " + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  };
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64")); };
  const waitFor = async (expr, timeout = 6000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(100); }
    return false;
  };

  fs.mkdirSync(OUT, { recursive: true });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__dsMock = { mode: "ok", last: null, lastChat: null };
      (function(){
        const realFetch = window.fetch.bind(window);
        const sse = (text) => "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\\n\\ndata: [DONE]\\n\\n";
        window.fetch = async function(url, opts){
          const u = String(url);
          if (u.indexOf("https://api.deepseek.com") !== 0) return realFetch(url, opts);
          const m = window.__dsMock || { mode: "ok" };
          let body = null;
          try { body = JSON.parse((opts && opts.body) || "{}"); } catch(e) {}
          const rec = { url: u, headers: (opts && opts.headers) || {}, body };
          m.last = rec;
          if (body && body.stream === true) m.lastChat = rec;
          const js = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
          const mode = m.mode || "ok";
          if (mode === "401") return js(401, { error: { message: "Authentication Fails, Your api key: ****test is invalid", type: "authentication_error" } });
          if (mode === "402") return js(402, { error: { message: "Insufficient Balance" } });
          if (mode === "400") return js(400, { error: { message: "Model Not Exist" } });
          if (mode === "404") return js(404, { error: { message: "Not Found" } });
          if (mode === "429") return js(429, { error: { message: "Rate Limit Reached" } });
          if (mode === "403") return js(403, { error: { message: "Forbidden" } });
          if (mode === "500") return js(500, { error: { message: "Server Error" } });
          if (mode === "reasoning") {
            if (body && body.stream === false) return js(200, { choices: [{ message: { role: "assistant", content: "", reasoning_content: "thinking..." } }] });
            return new Response("data: " + JSON.stringify({ choices: [{ delta: { reasoning_content: "thinking..." } }] }) + "\\n\\ndata: [DONE]\\n\\n", { status: 200, headers: { "Content-Type": "text/event-stream" } });
          }
          if (body && body.stream === false) return js(200, { choices: [{ message: { role: "assistant", content: "ok" } }] });
          const msgs = (body && body.messages) || [];
          const lastUser = [...msgs].reverse().find(x => x.role === "user");
          const text = "AI-ECHO:" + ((lastUser && lastUser.content) || "").slice(0, 40);
          return new Response(sse(text), { status: 200, headers: { "Content-Type": "text/event-stream" } });
        };
      })();
    `
  });

  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" });
  await sleep(700);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(LEGACY_STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true });
  await sleep(1000);

  console.log("1) migration saved model:", await ev(`JSON.parse(localStorage.getItem("lh.state.v1")).settings.model`));
  await ev(`document.querySelector('.tab[data-view="settings"]').click()`);
  await sleep(500);
  console.log("   settings #model:", await ev(`document.querySelector("#model").value`));
  console.log("   dsBox visible:", await ev(`!document.querySelector("#dsBox").hidden`));
  console.log("   modelNote:", await ev(`document.querySelector("#modelNote").textContent.trim()`));
  console.log("   baseUrl:", await ev(`document.querySelector("#baseUrl").value`));

  // clicking the preset should fill current DeepSeek values
  await ev(`document.querySelector('[data-p="deepseek"]').click()`);
  await sleep(200);
  console.log("2) preset -> url/model:", await ev(`document.querySelector("#baseUrl").value + " | " + document.querySelector("#model").value`));
  console.log("   ds models chips:", await ev(`[...document.querySelectorAll("#dsModels [data-m]")].map(x=>x.textContent + (x.classList.contains("on")?"*":"")).join(",")`));

  // empty key should be caught before any request
  await ev(`document.querySelector("#apiKey").value = ""; document.querySelector("#saveBtn").click()`);
  await sleep(300);
  console.log("3) empty key:", await ev(`document.querySelector("#testResult").className + " | " + document.querySelector("#testResult .tr-title").textContent`));

  // success test: messy url + spaced key should be normalized; request must be non-stream, thinking disabled, max_tokens 16
  await ev(`window.__dsMock.mode = "ok"; document.querySelector("#apiKey").value = "  sk-test  "; document.querySelector("#baseUrl").value = "api.deepseek.com/v1/chat/completions/"; document.querySelector("#model").value = "deepseek-flash"; document.querySelector("#saveBtn").click()`);
  const okReached = await waitFor(`document.querySelector("#testResult").classList.contains("ok")`, 5000);
  console.log("4) success reached:", okReached);
  console.log("   box:", await ev(`document.querySelector("#testResult").className + " | " + document.querySelector("#testResult .tr-title").textContent`));
  console.log("   hint:", await ev(`document.querySelector("#testResult .tr-hint").textContent`));
  console.log("   normalized input:", await ev(`document.querySelector("#baseUrl").value + " | " + document.querySelector("#apiKey").value`));
  console.log("   request:", await ev(`JSON.stringify({ url: window.__dsMock.last.url, auth: window.__dsMock.last.headers.Authorization, model: window.__dsMock.last.body.model, stream: window.__dsMock.last.body.stream, thinking: window.__dsMock.last.body.thinking, max_tokens: window.__dsMock.last.body.max_tokens })`));
  await sleep(400);
  console.log("   saved settings:", await ev(`JSON.stringify(JSON.parse(localStorage.getItem("lh.state.v1")).settings)`));
  await shot("ds-ok.png");

  // error mapping
  for (const mode of ["401", "402", "400", "404", "429", "403", "500", "reasoning"]) {
    await ev(`window.__dsMock.mode = ${JSON.stringify(mode)}; document.querySelector("#saveBtn").click()`);
    await waitFor(`document.querySelector("#testResult").classList.contains("err")`, 4000);
    await sleep(120);
    const info = await ev(`(() => { const b = document.querySelector("#testResult"); return JSON.stringify({ title: b.querySelector(".tr-title").textContent, hint: b.querySelector(".tr-hint").textContent.slice(0, 130), raw: (b.querySelector(".tr-raw pre") || {}).textContent || "", link: (b.querySelector(".tr-link") || {}).textContent || "" }); })()`);
    console.log("5) " + mode + ":", info);
  }

  // DeepSeek deep-thinking toggle: off -> chat request thinking disabled; on -> enabled
  await ev(`window.__dsMock.mode = "ok"; document.querySelector("#apiKey").value = "sk-test"; document.querySelector("#baseUrl").value = "https://api.deepseek.com"; document.querySelector("#model").value = "deepseek-flash"; document.querySelector("#saveBtn").click()`);
  await waitFor(`document.querySelector("#testResult").classList.contains("ok")`, 4000);
  await ev(`document.querySelector("#creatorBtn").click()`);
  await sleep(600);
  await ev(`document.querySelector("#dsThink")`).catch(() => {});
  await ev(`window.__lhCreator.send("测试一")`);
  await sleep(900);
  console.log("6) chat thinking (default off):", await ev(`JSON.stringify(window.__dsMock.lastChat && window.__dsMock.lastChat.body.thinking)`));
  await waitFor(`!window.__lhCreator.isStreaming()`, 5000);

  await ev(`document.querySelector('.tab[data-view="settings"]').click()`);
  await sleep(500);
  await ev(`document.querySelector("#dsThink").checked = true; document.querySelector("#saveBtn").click()`);
  await waitFor(`document.querySelector("#testResult").classList.contains("ok")`, 4000);
  await ev(`window.__lhCreator.send("测试二")`);
  await sleep(900);
  console.log("   creator thinking (toggle on, stays disabled):", await ev(`JSON.stringify(window.__dsMock.lastChat && window.__dsMock.lastChat.body.thinking)`));
  await waitFor(`!window.__lhCreator.isStreaming()`, 5000);

  // ordinary teaching chat follows the toggle
  await ev(`document.querySelectorAll(".tab")[0].click()`);
  await sleep(400);
  await ev(`document.querySelector("#newBtn").click()`);
  await sleep(400);
  await ev(`document.querySelector("#goal").value = "测试思考开关"; document.querySelector("#startBtn").click()`);
  await sleep(1000);
  console.log("   ordinary chat thinking (toggled on):", await ev(`JSON.stringify(window.__dsMock.lastChat && window.__dsMock.lastChat.body.thinking)`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
