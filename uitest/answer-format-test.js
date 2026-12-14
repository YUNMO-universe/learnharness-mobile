const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";
const singleBlock = F + 'lh-question\n{"kind":"check","node":"n1","prompt":"单选：下面哪项正确？","format":"single","options":["甲","乙","丙"],"answer":1,"explain":"乙才对"}\n' + F;
const multiBlock = F + 'lh-question\n{"kind":"check","node":"n2","prompt":"多选：下面哪些成立？","format":"multiple","options":["A 说法","B 说法","C 说法"],"answer":[0,2],"explain":"A、C 成立"}\n' + F;
const textBlock = F + 'lh-question\n{"kind":"check","node":"n3","prompt":"文本：说说你的推导。","format":"text","explain":"要写出能量守恒","reference":"由能量守恒得 v=sqrt(2gh)"}\n' + F;

const SESS = {
  id: "s1", goal: "作答格式测试", title: "作答格式测试", background: "", phase: "teach", probeDone: "ok",
  plan: { approach: "", nodes: [{ id: "n1", title: "n1", deps: [] }] },
  graph: { concepts: [], edges: [] },
  threads: {
    learn: [
      { id: "a1", role: "assistant", createdAt: "2026-12-14T10:00:00Z", text: "先做一道单选。\n\n" + singleBlock },
      { id: "a2", role: "assistant", createdAt: "2026-12-14T10:01:00Z", text: "再来一道多选。\n\n" + multiBlock },
      { id: "a3", role: "assistant", createdAt: "2026-12-14T10:02:00Z", text: "最后用文字回答。\n\n" + textBlock }
    ],
    practice: []
  },
  attachments: [], createdAt: "2026-12-14T09:50:00Z", updatedAt: "2026-12-14T10:02:00Z"
};
const variants = [
  { p: "P1 单选数字", b: '{"kind":"check","prompt":"P1 单选数字","options":["a","b"],"answer":1}' },
  { p: "P2 单选字母", b: '{"kind":"check","prompt":"P2 单选字母","options":["a","b"],"answer":"B"}' },
  { p: "P3 多选数组", b: '{"kind":"check","prompt":"P3 多选数组","format":"multiple","options":["a","b","c"],"answer":[0,2]}' },
  { p: "P4 多选字母串", b: '{"kind":"check","prompt":"P4 多选字母串","options":["a","b","c"],"answer":"AC"}' },
  { p: "P5 多选逗号", b: '{"kind":"check","prompt":"P5 多选逗号","format":"multiple","options":["a","b","c"],"answer":"A,C"}' },
  { p: "P6 单选格式多答案", b: '{"kind":"check","prompt":"P6 单选格式多答案","format":"single","options":["a","b"],"answer":[0,1]}' },
  { p: "P7 文本无选项", b: '{"kind":"predict","prompt":"P7 文本无选项","format":"text"}' },
  { p: "P8 文本带选项", b: '{"kind":"check","prompt":"P8 文本带选项","format":"text","options":["a","b"],"answer":0}' },
  { p: "P9 multiple true", b: '{"kind":"check","prompt":"P9 multiple true","multiple":true,"options":["a","b","c"],"answer":1}' },
  { p: "P10 多选顿号", b: '{"kind":"check","prompt":"P10 多选顿号","options":["a","b","c"],"answer":"A、C"}' },
  { p: "P11 文本参考答案", b: '{"kind":"check","prompt":"P11 文本参考答案","format":"text","explain":"exp","reference":"ref"}' }
];
const SESS_P = {
  id: "sp", goal: "解析测试", title: "解析测试", background: "", phase: "teach", probeDone: "ok",
  plan: { approach: "", nodes: [] }, graph: { concepts: [], edges: [] },
  threads: { learn: variants.map((v, i) => ({ id: "pv" + i, role: "assistant", createdAt: "2026-12-14T08:0" + (i % 10) + ":00Z", text: "说明\n\n" + "```lh-question\n" + v.b + "\n```" })), practice: [] },
  attachments: [], createdAt: "2026-12-14T08:00:00Z", updatedAt: "2026-12-14T09:00:00Z"
};
const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false },
  sessions: [SESS, SESS_P], plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] },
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
  const waitFor = async (expr, timeout = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(expr)) return true; await sleep(120); } return false; };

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
        return Promise.resolve(new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
      };
    })();
  ` });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" });
  await sleep(700);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true });
  await sleep(900);

  // A) prompt check
  console.log("A) prompt has formats:", await ev(`JSON.stringify({single:P.protocol.indexOf('"format":"single"')>=0, multiple:P.protocol.indexOf('"format":"multiple"')>=0, text:P.protocol.indexOf('"format":"text"')>=0, ref:P.protocol.indexOf("reference")>=0})`));

  // A2) parser variants rendered in 解析测试 session
  await ev(`[...document.querySelectorAll(".sess")].find(x=>x.textContent.indexOf("解析测试")>=0).click()`); await sleep(500);
  console.log("A2) variants:", await ev(`JSON.stringify([...document.querySelectorAll(".card")].map(c=>({
    p:(c.querySelector(".q")||{}).textContent.trim(),
    head:c.querySelector(".card-head").textContent.replace(/\s+/g," ").trim(),
    opts:c.querySelectorAll(".opt").length,
    hasHint:!!c.querySelector(".q-mode-hint")
  })))`));
  // reveal each choice card and capture answer key / text reference
  const reveals = await ev(`(function(){
    const out=[];
    document.querySelectorAll(".card").forEach(c=>{
      const r=c.querySelector("[data-reveal]"); if(r) r.click();
      out.push({p:(c.querySelector(".q")||{}).textContent.trim().slice(0,3), note:c.querySelector(".card-note").textContent.replace(/\s+/g," ").trim(), ok:[...c.querySelectorAll(".opt.ok")].map(o=>o.querySelector(".k").textContent).join(""), ref:!!c.querySelector(".ref-ans")});
    });
    return JSON.stringify(out);
  })()`);
  console.log("A3) reveals:", reveals);
  await ev(`window.__lhBack()`); await sleep(400);

  // B) render cards
  await ev(`[...document.querySelectorAll(".sess")].find(x=>x.textContent.indexOf("作答格式测试")>=0).click()`); await sleep(500);
  console.log("B1) cards:", await ev(`JSON.stringify([...document.querySelectorAll(".card")].map(c=>({head:c.querySelector(".card-head").textContent.replace(/\\s+/g," ").trim(), opts:c.querySelectorAll(".opt").length, hint:(c.querySelector(".q-mode-hint")||{}).textContent||"", ph:(c.querySelector("textarea")||{}).placeholder||""})))`));

  // single: click option index 1, thinking, submit
  await ev(`(()=>{const c=document.querySelectorAll(".card")[0]; c.querySelectorAll(".opt")[1].click(); c.querySelector("textarea").value="因为乙"; c.querySelector("[data-submit]").click(); return 1;})()`);
  await sleep(500);
  console.log("B2) single answered:", await ev(`(()=>{const c=document.querySelectorAll(".card")[0]; const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; return JSON.stringify({note:c.querySelector(".card-note").textContent.replace(/\\s+/g," ").trim(), opts:[...c.querySelectorAll(".opt")].map(o=>o.className), ans:s.threads.learn.find(m=>m.meta&&m.meta.kind==="answer")&&s.threads.learn.find(m=>m.meta&&m.meta.kind==="answer").meta, msg:s.threads.learn.find(m=>m.meta&&m.meta.kind==="answer")&&s.threads.learn.find(m=>m.meta&&m.meta.kind==="answer").text, chip:(document.querySelector(".answer-chip")||{}).textContent.replace(/\\s+/g," ").trim()})})()`));

  // multi: select 0 and 2 -> correct
  await ev(`(()=>{const c=document.querySelectorAll(".card")[1]; c.querySelectorAll(".opt")[0].click(); c.querySelectorAll(".opt")[2].click(); c.querySelector("[data-submit]").click(); return 1;})()`);
  await sleep(500);
  console.log("B3) multi correct:", await ev(`(()=>{const c=document.querySelectorAll(".card")[1]; const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; const ans=s.threads.learn.filter(m=>m.meta&&m.meta.kind==="answer"); const last=ans[ans.length-1]; return JSON.stringify({note:c.querySelector(".card-note").textContent.replace(/\\s+/g," ").trim(), opts:[...c.querySelectorAll(".opt")].map(o=>o.className), meta:last.meta, msg:last.text})})()`));

  // text: reveal first on a fresh card? current third card unanswered; test reveal -> reference shown
  await ev(`(()=>{const c=document.querySelectorAll(".card")[2]; c.querySelector("[data-reveal]").click(); return 1;})()`);
  await sleep(200);
  console.log("B4) text reveal:", await ev(`(()=>{const c=document.querySelectorAll(".card")[2]; return JSON.stringify({note:c.querySelector(".card-note").textContent.replace(/\\s+/g," ").trim(), ref:!!c.querySelector(".ref-ans"), disabled:c.querySelector("[data-submit]").disabled})})()`));

  // refresh text card with fresh state? reload state, use text card and submit without reveal
  await send("Page.reload", { ignoreCache: true }); await sleep(800);
  await ev(`[...document.querySelectorAll(".sess")].find(x=>x.textContent.indexOf("作答格式测试")>=0).click()`); await sleep(400);
  await ev(`(()=>{const c=document.querySelectorAll(".card")[2]; c.querySelector("textarea").value="由势能转动能，mgh=1/2mv^2，所以 v 与质量无关。"; c.querySelector("[data-submit]").click(); return 1;})()`);
  await sleep(500);
  console.log("B5) text answered:", await ev(`(()=>{const c=document.querySelectorAll(".card")[2]; const s=JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0]; const ans=s.threads.learn.filter(m=>m.meta&&m.meta.kind==="answer"); const last=ans[ans.length-1]; return JSON.stringify({cardNote:c.querySelector(".card-note").textContent.replace(/\\s+/g," ").trim(), answered:c.querySelector(".answered-think").textContent.replace(/\\s+/g," ").trim(), meta:last.meta, msg:last.text, chip:[...document.querySelectorAll(".answer-chip")].pop().textContent.replace(/\\s+/g," ").trim()})})()`));

  // C) multi wrong + mistakes book via real flow
  // create new session state with multi question from mock model
  const STATE2 = {
    settings: STATE.settings, sessions: [{
      id: "s2", goal: "多选错题测试", title: "多选错题测试", background: "", phase: "teach", probeDone: "ok",
      plan: { approach: "", nodes: [{ id: "n2", title: "n2", deps: [] }] }, graph: { concepts: [], edges: [] },
      threads: { learn: [], practice: [] }, attachments: [], createdAt: "2026-12-14T11:00:00Z", updatedAt: "2026-12-14T11:00:00Z"
    }],
    plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] },
    activeId: "s2", view: "session"
  };
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE2))}); 1`);
  await send("Page.reload", { ignoreCache: true }); await sleep(800);
  await ev(`document.querySelector(".sess").click()`); await sleep(400);
  await ev(`window.__q = ${JSON.stringify(["多选测试：\\n\\n" + multiBlock, "好，继续。"])}; 1`);
  await ev(`window.__reqs = []; window.__q.unshift(${JSON.stringify("多选测试：\\n\\n" + multiBlock)}); 1`);
  // trigger model call via composer send
  await ev(`(()=>{const i=document.querySelector("#input"); i.value="接着教我"; document.querySelector("#sendBtn").click(); return 1;})()`);
  await waitFor(`document.querySelectorAll(".card").length >= 1 && document.querySelectorAll(".card .opt").length === 3`, 8000);
  await sleep(300);
  console.log("C1) flow card:", await ev(`JSON.stringify({head:document.querySelector(".card-head").textContent.replace(/\\s+/g," ").trim(), opts:document.querySelectorAll(".card .opt").length})`));
  await ev(`(()=>{const c=document.querySelector(".card"); c.querySelectorAll(".opt")[0].click(); c.querySelectorAll(".opt")[1].click(); c.querySelector("[data-submit]").click(); return 1;})()`);
  await sleep(600);
  console.log("C2) wrong multi:", await ev(`(()=>{const c=document.querySelector(".card"); return JSON.stringify({note:c.querySelector(".card-note").textContent.replace(/\\s+/g," ").trim(), opts:[...c.querySelectorAll(".opt")].map(o=>o.className)})})()`));
  // open mistakes view
  await ev(`window.__lhBack()`); await sleep(300);
  await ev(`document.querySelector('.tab[data-view="ability"]').click()`); await sleep(400);
  await ev(`document.querySelector("#mistakesBtn").click()`); await sleep(500);
  console.log("C3) mistakes:", await ev(`(()=>{const m=document.querySelector(".mist"); return m ? JSON.stringify({q:(m.querySelector(".mq")||{}).textContent||"", row:(m.querySelector(".mrow")||{}).textContent.replace(/\\s+/g," ").trim()||"", exp:(m.querySelector(".mexp")||{}).textContent||"", html:m.innerHTML.slice(0,300)}) : "NONE"})()`));
  console.log("C4) mistakes state:", await ev(`JSON.stringify({view:document.querySelector("#tbTitle").textContent, blocks:JSON.parse(localStorage.getItem("lh.state.v1")).sessions[0].threads.learn.map(m=>({role:m.role,blocks:m.blocks?m.blocks.map(b=>b.type):null,answer:m.answer||null}))})`));

  // D) persistence after reload of s1? currently state s2; skip already covered B reload
  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
