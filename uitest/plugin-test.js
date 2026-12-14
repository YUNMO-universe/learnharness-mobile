const fs = require("fs");

const BASE = "http://127.0.0.1:9222";
const OUT = "/tmp/pshots";
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const FEED = JSON.parse(fs.readFileSync(__dirname + "/../lh-android/app/assets/www/plugins-seed.js", "utf8")
  .replace(/^window\.LH_COMMUNITY_SEED = /, "").replace(/;\s*$/, ""));
FEED.plugins.push({
  id: "voice-notes", name: "Voice Notes", author: "someone", description: "Record a spoken recap after each lesson.",
  repository: "someone/learnharness-voice-notes", releases: [{ version: "0.2.0", apiVersion: 1, minAppVersion: "0.6.0" }], downloadCount: 12
});

const GH = {
  items: [
    { full_name: "someone/learnharness-flashcards-pro", name: "learnharness-flashcards-pro", owner: { login: "someone" }, description: "An experimental flashcard plugin for LearnHarness with FSRS scheduling.", stargazers_count: 42, topics: ["learnharness", "flashcards"], html_url: "https://github.com/someone/learnharness-flashcards-pro" },
    { full_name: "other/lh-mistake-log", name: "lh-mistake-log", owner: { login: "other" }, description: "Logs every missed question into a searchable notebook.", stargazers_count: 11, topics: ["learnharness"], html_url: "https://github.com/other/lh-mistake-log" }
  ]
};

const STATE = {
  settings: { baseUrl: "https://api.openai.com/v1", apiKey: "", model: "gpt-4o-mini", provider: "openai" },
  sessions: [{
    id: "s1", goal: "搞懂自由落体：为什么重的和轻的同时落地", background: "高中学过运动学",
    title: "自由落体与能量", phase: "teach",
    threads: { learn: [], practice: [] },
    plan: { approach: "", nodes: [{ id: "energy-exchange", title: "能量转换", deps: [] }] },
    graph: {
      concepts: [
        { id: "energy-exchange", title: "能量只能转换，不能消失", summary: "能量从一种形式变成另一种，总量守恒" },
        { id: "work-energy", title: "重力做功 $W=mgh$", summary: "重力做的功等于高度差乘以重量" },
        { id: "free-fall", title: "自由落体速度 $v=\\sqrt{2gh}$", summary: "只由高度决定，与质量无关" }
      ],
      edges: [{ from: "energy-exchange", to: "work-energy" }, { from: "work-energy", to: "free-fall" }]
    },
    createdAt: "2026-12-14T08:00:00Z", updatedAt: "2026-12-14T09:00:00Z"
  }],
  plugins: { installed: {}, favorites: [], cache: {} },
  review: { cards: {} }
};

// one wrong check answer, so the mistake book has content
STATE.sessions[0].threads.learn.push({
  id: "m1", role: "assistant", text: "先看这一步。", createdAt: "2026-12-14T08:20:00Z",
  blocks: [{ type: "question", data: { kind: "check", node: "free-fall", prompt: "把高度变成 4 倍，落地速度变成几倍？", options: ["2 倍", "4 倍", "不变"], answer: 0, explain: "选 B 说明把线性关系套在了平方根上。" } }]
});
STATE.sessions[0].threads.learn.push({
  id: "m2", role: "user", text: "【检查 · free-fall】我选 B：4 倍", createdAt: "2026-12-14T08:21:00Z",
  answer: { sel: 1, thinking: "高度 4 倍，速度应该也 4 倍", conf: 60, correct: false },
  meta: { kind: "answer", node: "free-fall", isCheck: true, letter: "B", correct: false, thinking: "高度 4 倍，速度应该也 4 倍", conf: 60 }
});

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
    if (r.exceptionDetails) return "ERR " + JSON.stringify(r.exceptionDetails).slice(0, 400);
    return r.result.value;
  };
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64")); console.log("shot", name); };
  const clickText = (sel, text) => ev(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.trim().indexOf(${JSON.stringify(text)})>=0); if(!b) return 'missing '+${JSON.stringify(text)}; b.click(); return 'ok'})()`);

  fs.mkdirSync(OUT, { recursive: true });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      (function(){
        var FEED = ${JSON.stringify(FEED)};
        var GH = ${JSON.stringify(GH)};
        var real = window.fetch;
        window.fetch = function(url, opts){
          var u = String(url);
          if (u.indexOf("community-plugins.json") >= 0) return Promise.resolve(new Response(JSON.stringify(FEED), {status:200, headers:{"Content-Type":"application/json"}}));
          if (u.indexOf("/readme") >= 0) return Promise.resolve(new Response("", {status:404}));
          if (u.indexOf("raw.githubusercontent.com") >= 0) return Promise.resolve(new Response("# Anki Bridge\\n\\nDraft cards from graph nodes, edit and approve, then send one way to Anki.\\n\\n## Usage\\n1. open a session\\n2. press **Send to Anki**", {status:200}));
          if (u.indexOf("example.com/plugin.json") >= 0) return Promise.resolve(new Response(JSON.stringify({
            id: "coach-voice", name: "教练口吻", version: "0.1.0", author: "third-party",
            description: "A community-written prompt pack: terse coaching tone with a single drill per message.",
            capabilities: { prompt: [{ phase: "practice", text: "Open every practice turn with one line of coaching, then the problem." }] },
            effects: ["练习开头加一句教练提示"]
          }), {status:200, headers:{"Content-Type":"application/json"}}));
          if (u.indexOf("api.github.com") >= 0) return Promise.resolve(new Response(JSON.stringify(GH), {status:200, headers:{"Content-Type":"application/json"}}));
          return real.apply(this, arguments);
        };
      })();`
  });

  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" });
  await sleep(900);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload");
  await sleep(1300);

  // go to plugin tab
  console.log("tab:", await ev(`(()=>{const t=[...document.querySelectorAll('.tab')].find(x=>x.dataset.view==='store');if(!t)return 'no-tab';t.click();return 'ok'})()`));
  await sleep(900);
  await shot("01-store");
  console.log("meta:", await ev(`document.querySelector('#plMeta').textContent`));
  console.log("sections:", await ev(`[...document.querySelectorAll('.section-label')].map(x=>x.textContent.trim()).join(' | ')`));
  console.log("cards:", await ev(`document.querySelectorAll('.plug').length`));

  // detail + install a prompt plugin
  await ev(`document.querySelector('.plug[data-pid="socratic-mode"]').click()`);
  await sleep(500);
  await shot("02-detail");
  console.log("install:", await clickText("#pActions .btn", "安装"));
  await sleep(700);
  await shot("03-installed");
  console.log("state:", await ev(`document.querySelector('#pActions').textContent.replace(/\\s+/g,' ').trim()`));
  await clickText("#pActions .btn", "关闭");
  await sleep(400);

  // install flashcards -> jumps to review
  await ev(`document.querySelector('.plug[data-pid="flashcards"]').click()`);
  await sleep(400);
  console.log("installCards:", await clickText("#pActions .btn", "安装"));
  await sleep(900);
  await shot("04-review");
  console.log("view:", await ev(`document.querySelector('#tbTitle').textContent + ' / ' + document.querySelector('#tbSub').textContent`));
  await ev(`document.querySelector('#rcard').click()`);
  await sleep(500);
  await shot("05-review-back");
  console.log("grade:", await clickText(".rgrade .gr", "记得"));
  await sleep(600);
  await shot("06-review-next");

  // back to store, look at a community plugin
  await ev(`document.querySelector('#backBtn').click()`);
  await sleep(800);
  console.log("backTo:", await ev(`document.querySelector('#tbTitle').textContent`));
  await clickText(".fchips .chip", "社区");
  await sleep(500);
  await shot("07-community");
  const anki = await ev(`(()=>{const el=[...document.querySelectorAll('.plug')].find(x=>/anki/i.test(x.textContent)); if(!el) return 'missing'; el.click(); return 'ok'})()`);
  console.log("anki:", anki);
  await sleep(1600);
  await shot("08-community-detail");
  console.log("equiv:", await ev(`(()=>{const b=document.querySelector('#pEquiv');return b?b.textContent:'none'})()`));
  console.log("readme:", await ev(`(()=>{const r=document.querySelector('#pReadme');return r?r.textContent.slice(0,60):'none'})()`));
  await clickText("#pActions .btn", "关闭");
  await sleep(400);

  // search
  await clickText(".fchips .chip", "全部");
  await ev(`(()=>{const i=document.querySelector('#plQuery'); i.value='flash'; i.dispatchEvent(new Event('input')); return 1})()`);
  await sleep(1500);
  await shot("09-search");
  console.log("ghCards:", await ev(`document.querySelectorAll('.plug').length`));

  // install mistake book
  await ev(`(()=>{const i=document.querySelector('#plQuery'); i.value='错题'; i.dispatchEvent(new Event('input')); return 1})()`);
  await sleep(500);
  await ev(`(()=>{const el=document.querySelector('.plug[data-pid="mistake-book"]'); if(!el) return 'missing'; el.click(); return 'ok'})()`);
  await sleep(400);
  console.log("installMist:", await clickText("#pActions .btn", "安装"));
  await sleep(900);
  await shot("10-mistakes");

  // import by URL
  await ev(`document.querySelector('.tab[data-view="store"]').click()`);
  await sleep(600);
  await clickText("#tbAction", "从链接安装");
  await sleep(500);
  await shot("11-import");
  await ev(`(()=>{const i=document.querySelector('#pUrl'); i.value='https://example.com/plugin.json'; return 1})()`);
  console.log("import:", await clickText("#pDo", "读取并安装"));
  await sleep(700);
  await shot("12-imported");
  console.log("installed:", await ev(`Object.keys(window.__lhPlugins ? JSON.parse(localStorage.getItem('lh.state.v1')).plugins.installed : {}).join(',')`));
  console.log("promptBlock:", await ev(`window.__lhPlugins.promptBlock("practice").slice(0,120)`));

  console.log("errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
