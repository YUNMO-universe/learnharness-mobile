/* Verifies the per-answer follow-up (追问) button, sheet, suggestions, request payload and persistence. */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";

const ANSWER = `对——不变。

因为等式两边同时有 $m$：左边是 $mgh$，右边是 $\\tfrac12 mv^2$。约掉之后，$v=\\sqrt{2gh}$ 里根本没有质量。重的东西受的重力大，但需要加速的质量也同样大，两个效应精确抵消。

> [!IMPORTANT]
> 只要阻力可以忽略，下落速度只由高度决定。

这就是**能量守恒**那条结构的用处：它让你知道为什么不必再问这个问题。

${F}lh-graph
{"concepts":[{"id":"energy-exchange","title":"能量转换与守恒","summary":"能量只能从一种形式变成另一种，总量不变"}],"edges":[]}
${F}`;

const SESS = {
  id: "s1", goal: "追问测试", title: "追问测试", background: "", phase: "teach", probeDone: "ok",
  plan: { approach: "", nodes: [{ id: "energy-exchange", title: "能量转换与守恒", deps: [] }] },
  graph: { concepts: [{ id: "energy-exchange", title: "能量转换与守恒", summary: "总量不变" }], edges: [] },
  threads: {
    learn: [
      { id: "a1", role: "assistant", createdAt: "2026-12-14T10:00:00Z", text: ANSWER },
      { id: "u1", role: "user", createdAt: "2026-12-14T10:01:00Z", text: "为什么？" },
      { id: "a2", role: "assistant", createdAt: "2026-12-14T10:02:00Z", text: "因为势能转动能。\n\n" + F + 'lh-question\n{"kind":"check","prompt":"高度变4倍，速度变几倍？","options":["2倍","4倍"],"answer":0,"explain":"平方根关系"}\n' + F }
    ],
    practice: []
  },
  attachments: [], createdAt: "2026-12-14T09:50:00Z", updatedAt: "2026-12-14T10:02:00Z"
};
const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false },
  sessions: [SESS], plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] },
  activeId: "s1", view: "session"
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
  const waitFor = async (expr, timeout = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(100); } return false; };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync("/tmp/" + name + ".png", Buffer.from(r.data, "base64"));
  };

  await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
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
        const text = q.length ? q.shift() : "已收到。";
        const sse = "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\\n\\ndata: [DONE]\\n\\n";
        return new Promise(res => setTimeout(() => res(new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } })), window.__delay || 80));
      };
    })();
  ` });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" });
  await sleep(700);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true });
  await sleep(900);

  // A) prompt includes follow-up rules
  console.log("A1) prompt:", await ev(`JSON.stringify({followup:P.followup.indexOf("【追问】")>=0, build:P.buildSystem({goal:"x",graph:{concepts:[],edges:[]}}, "teach").indexOf("Follow-up questions")>=0})`));

  // B) follow-up button placement on assistant answers
  await ev(`[...document.querySelectorAll(".sess")].find(x=>x.textContent.indexOf("追问测试")>=0).click()`); await sleep(500);
  console.log("B1) buttons:", await ev(`JSON.stringify([...document.querySelectorAll(".msg")].map(m=>({
    cls:m.className,
    foot:!!m.querySelector(".msg-foot .followup-btn"),
    label:(m.querySelector(".followup-btn")||{}).textContent||"",
    footRight: m.querySelector(".msg-foot") ? Math.round(m.querySelector(".msg-foot").getBoundingClientRect().right - m.getBoundingClientRect().right) : null
  })))`));
  await shot("fu-01-thread");

  // C) open sheet for first answer (chips: concepts + generic, excerpt)
  await ev(`document.querySelectorAll(".msg.assistant .followup-btn")[0].click()`); await sleep(400);
  console.log("C1) sheet:", await ev(`(()=>{const s=document.querySelector("#sheet"); return JSON.stringify({
    shown:document.querySelector("#sheetMask").classList.contains("show"),
    cls:s.className,
    title:(s.querySelector(".fu-head b")||{}).textContent,
    excerpt:(s.querySelector(".fu-ctx-text")||{}).textContent.slice(0,40),
    chips:[...s.querySelectorAll(".fu-chip")].map(c=>c.textContent),
    sendDisabled:s.querySelector("#fuSend").disabled,
    note:(s.querySelector(".fu-note")||{}).textContent
  })})()`));
  await shot("fu-02-sheet");

  // D) tap a concept chip -> immediately sends follow-up with apiText + concept meta
  await ev(`window.__q = ["换个角度的解释。\\n\\n钱从左口袋到右口袋，总量不变，这就是能量守恒。"]; window.__reqs = []; document.querySelectorAll(".fu-chip")[0].click(); 1`);
  await waitFor(`document.querySelectorAll(".msg.user.followup").length === 1`, 4000);
  await sleep(500);
  console.log("D1) after chip send:", await ev(`(()=>{const st=JSON.parse(localStorage.getItem("lh.state.v1")); const th=st.sessions[0].threads.learn; const fu=th.find(m=>m.meta&&m.meta.kind==="followup"); const req=window.__reqs[0]||{}; const msgs=req.messages||[]; const last=msgs[msgs.length-1]||{}; return JSON.stringify({
    shown:document.querySelector("#sheetMask").classList.contains("show"),
    userCount:document.querySelectorAll(".msg.user.followup").length,
    quote:(document.querySelector(".msg.user.followup .fu-quote")||{}).textContent.replace(/\\s+/g," ").trim(),
    bubble:(document.querySelector(".msg.user.followup .bubble")||{}).textContent,
    meta:fu&&fu.meta, display:fu&&fu.text,
    apiHasTag:fu&&/^【追问】/.test(fu.apiText||""),
    apiText:fu&&fu.apiText.slice(0,90),
    reqLastRole:last.role, reqHasTag:last.role==="user" && /^【追问】/.test(last.content||""), reqNoBlocks:/不要输出任何 lh- 块/.test(last.content||""),
    sysHasFollowup:msgs[0] && msgs[0].content.indexOf("Follow-up questions")>=0,
    phase:st.sessions[0].phase,
    reply:(()=>{const a=document.querySelectorAll(".msg.assistant"); return a[a.length-1].querySelector(".md").textContent.slice(0,20)})()
  })})()`));
  await shot("fu-03-followed");

  // E) new answer also carries its own follow-up button; open via sheet and submit custom text via keyboard Enter
  console.log("E1) new answer btn:", await ev(`JSON.stringify({btnCount:document.querySelectorAll(".followup-btn").length, lastHas:!!document.querySelectorAll(".msg.assistant")[document.querySelectorAll(".msg.assistant").length-1].querySelector(".followup-btn")})`));
  await ev(`(()=>{const a=document.querySelectorAll(".msg.assistant"); a[a.length-1].querySelector(".followup-btn").click(); return 1})()`);
  await sleep(300);
  await ev(`(()=>{const i=document.querySelector("#fuInput"); i.value="这里为什么 m 可以约掉？"; i.dispatchEvent(new Event("input",{bubbles:true})); return 1})()`);
  console.log("E2) typed enabled:", await ev(`document.querySelector("#fuSend").disabled`));
  await ev(`window.__q = ["因为两边同时除以 m，只要 m 不为 0，等式仍成立。"]; window.__reqs = []; document.querySelector("#fuSend").click(); 1`);
  await waitFor(`document.querySelectorAll(".msg.user.followup").length === 2`, 4000);
  await sleep(400);
  console.log("E3) custom followup:", await ev(`(()=>{const msgs=document.querySelectorAll(".msg.user.followup"); const q=msgs[msgs.length-1].querySelector(".fu-quote").textContent.replace(/\\s+/g," ").trim(); const req=window.__reqs[0]||{}; const m=(req.messages||[]).slice(-1)[0]||{}; const st=JSON.parse(localStorage.getItem("lh.state.v1")); const th=st.sessions[0].threads.learn; return JSON.stringify({quote:q, api:(th.filter(x=>x.meta&&x.meta.kind==="followup").slice(-1)[0]||{}).apiText.slice(0,140), reqTag:/^【追问】/.test(m.content||""), hasExcerpt:/片段：/.test(m.content||""), assistantCount:th.filter(x=>x.role==="assistant").length})})()`));

  // F) selection prefill: long selection inside first answer -> textarea prefilled
  await ev(`(()=>{const m=document.querySelectorAll(".msg.assistant")[0]; const texts=[]; const w=document.createTreeWalker(m.querySelector(".md"), NodeFilter.SHOW_TEXT); let n; while((n=w.nextNode())){ const t=n.textContent.trim(); if(t.length>30 && !n.parentNode.closest(".katex")) texts.push(n); } const node=texts[0]; const r=document.createRange(); r.setStart(node,0); r.setEnd(node, Math.min(node.textContent.length, 36)); const s=window.getSelection(); s.removeAllRanges(); s.addRange(r); m.querySelector(".followup-btn").click(); return 1})()`);
  await sleep(350);
  console.log("F1) selection prefill:", await ev(`JSON.stringify({val:(document.querySelector("#fuInput")||{}).value.slice(0,50), disabled:document.querySelector("#fuSend").disabled, chips:[...document.querySelectorAll(".fu-chip")].map(c=>c.textContent)})`));
  await ev(`document.querySelector("#fuClose").click(); 1`); await sleep(250);
  console.log("F2) closed:", await ev(`document.querySelector("#sheetMask").classList.contains("show")`));

  // G) busy guard: while streaming, follow-up buttons refuse politely
  await ev(`window.__delay = 1200; window.__q = ["正在生成的一段回答……"]; (()=>{const i=document.querySelector("#input"); i.value="再讲一遍"; document.querySelector("#sendBtn").click(); return 1})()`);
  await waitFor(`document.querySelector("#sendBtn").disabled`, 2000);
  await ev(`document.querySelectorAll(".msg.assistant .followup-btn")[0].click(); 1`);
  await sleep(200);
  console.log("G1) busy:", await ev(`JSON.stringify({toast:(document.querySelector("#toast")||{}).textContent||"", sheetShown:document.querySelector("#sheetMask").classList.contains("show"), sendDisabled:document.querySelector("#sendBtn").disabled})`));
  await waitFor(`!document.querySelector("#sendBtn").disabled`, 6000);
  await sleep(250);
  await ev(`window.__delay = 80; 1`);

  // H) persistence after reload
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`[...document.querySelectorAll(".sess")].find(x=>x.textContent.indexOf("追问测试")>=0).click()`); await sleep(500);
  console.log("H1) after reload:", await ev(`JSON.stringify({fuCount:document.querySelectorAll(".msg.user.followup").length, quotes:[...document.querySelectorAll(".fu-quote")].map(x=>x.textContent.replace(/\\s+/g," ").trim()), btnCount:document.querySelectorAll(".followup-btn").length})`));
  await shot("fu-04-reload");

  // I) dark theme check
  await ev(`document.documentElement.dataset.theme="dark"; 1`); await sleep(300);
  await ev(`document.querySelectorAll(".msg.assistant .followup-btn")[0].click(); 1`); await sleep(350);
  await shot("fu-05-dark");
  console.log("I1) dark sheet:", await ev(`JSON.stringify({shown:document.querySelector("#sheetMask").classList.contains("show"), theme:document.documentElement.dataset.theme})`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
