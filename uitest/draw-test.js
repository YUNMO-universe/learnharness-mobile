/* Exercises the tutor drawing blocks: lh-plot (function plots) and lh-drawing (sanitized SVG), plus zoom. */
const fs = require("fs");
const BASE = "http://127.0.0.1:9222";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const F = "```";

const plotBlock = (obj) => F + "lh-plot\n" + JSON.stringify(obj) + "\n" + F;
const drawBlock = (obj) => F + "lh-drawing\n" + JSON.stringify(obj) + "\n" + F;

const GOOD_SVG = `<svg viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg">
<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#3f3ac7"/></marker></defs>
<rect x="20" y="40" width="170" height="80" rx="10" fill="#eceafe" stroke="#3f3ac7" stroke-width="2"/>
<text x="105" y="88" text-anchor="middle" font-size="18" fill="#1f2937">势能</text>
<line x1="200" y1="80" x2="330" y2="80" stroke="#3f3ac7" stroke-width="2.5" marker-end="url(#arrow)"/>
<circle cx="420" cy="80" r="26" fill="#e3f2e9" stroke="#1f6f4d" stroke-width="2"/>
<text x="420" y="86" text-anchor="middle" font-size="16" fill="#1f6f4d">动能</text>
<path d="M60 240 Q 160 160 260 240" fill="none" stroke="#1f2937" stroke-width="2.5" stroke-dasharray="6 4"/>
<script>alert("xss")</script>
<foreignObject width="100" height="100"><div xmlns="http://www.w3.org/1999/xhtml">evil</div></foreignObject>
<image href="https://evil.example/x.png" width="50" height="50"/>
<a href="javascript:alert(1)"><text x="10" y="340">link</text></a>
<use href="https://evil.example/s.svg#x"/>
<style>text{display:none}</style>
<rect x="400" y="200" width="80" height="40" fill="url(http://evil.example/p.svg#g)" onclick="alert(2)" style="fill:#3f3ac7; background:url(http://evil.example/x); position:fixed"/>
<rect x="500" y="200" width="60" height="40" fill="url(#none)" stroke="red"/>
</svg>`;

const SESS = {
  id: "d1", goal: "绘图能力测试", title: "绘图能力测试", background: "", phase: "teach", probeDone: "ok",
  plan: { approach: "", nodes: [{ id: "n1", title: "函数图像", deps: [] }] },
  graph: { concepts: [], edges: [] },
  threads: {
    learn: [
      { id: "a1", role: "assistant", createdAt: "2026-12-14T12:00:00Z", text:
        "先看抛物线，再看直线。\n\n" +
        plotBlock({ title: "y = x² 与 y = 2x + 1", xmin: -3, xmax: 3, ymin: 0, ymax: 9, curves: [{ expr: "x^2", label: "y = x²" }, { expr: "2x + 1", label: "y = 2x + 1", dashed: true }], points: [{ x: 1, y: 1, label: "(1, 1)" }], caption: "两条曲线在 x = 1 附近相交" }) + "\n\n" +
        plotBlock({ title: "正弦曲线", curves: [{ expr: "sin(x)", label: "y = sin(x)" }], caption: "自动适配纵轴" }) + "\n\n" +
        plotBlock({ title: "含错误表达式", curves: [{ expr: "foo(x)", label: "bad" }, { expr: "sqrt(x)", label: "y = √x" }] })
      },
      { id: "a2", role: "assistant", createdAt: "2026-12-14T12:01:00Z", text:
        "势能转化为动能：\n\n" + drawBlock({ title: "能量转换示意", caption: "**势能**减少，**动能**增加，总量不变", svg: GOOD_SVG }) + "\n\n" +
        F + "svg\n<svg viewBox='0 0 400 200'><rect x='10' y='10' width='120' height='60' fill='#eceafe' stroke='#3f3ac7'/><text x='70' y='46' text-anchor='middle' font-size='18' fill='#1f2937'>纯 SVG 代码块</text></svg>\n" + F + "\n\n" +
        F + "lh-drawing\n<svg viewBox='0 0 320 200'><circle cx='80' cy='80' r='40' fill='#fbf0dd' stroke='#9a5b00' stroke-width='2'/><text x='80' y='86' text-anchor='middle' font-size='16' fill='#1f2937'>裸 SVG</text></svg>\n" + F + "\n\n" +
        "```lh-drawing\n{\"title\":\"换行修复\",\"svg\":\"<svg viewBox='0 0 200 120'\n><rect x='10' y='10' width='100' height='50' fill='#e3f2e9' stroke='#1f6f4d'/>\n<text x='60' y='42' text-anchor='middle' fill='#1f2937'>多行</text></svg>\"}\n```"
      }
    ],
    practice: []
  },
  attachments: [], createdAt: "2026-12-14T11:50:00Z", updatedAt: "2026-12-14T12:01:00Z"
};
const STATE = {
  settings: { provider: "deepseek", baseUrl: "https://api.deepseek.com", apiKey: "sk-test", model: "deepseek-flash", deepseekThinking: false },
  sessions: [SESS], plugins: { installed: {}, favorites: [], cache: {}, drafts: {}, data: {} }, review: { cards: {} }, creator: { messages: [] },
  activeId: "d1", view: "session"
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
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync("/tmp/" + name + ".png", Buffer.from(r.data, "base64")); };

  await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: "http://127.0.0.1:8712/index.html" });
  await sleep(500);
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE))}); 1`);
  await send("Page.reload", { ignoreCache: true });
  await sleep(900);
  await ev(`document.querySelector(".sess").click()`); await sleep(500);

  // A) prompt
  console.log("A1) prompt:", await ev(`JSON.stringify({plot:P.protocol.indexOf("lh-plot")>=0, drawing:P.protocol.indexOf("lh-drawing")>=0, noMermaid:P.format.indexOf("Never use mermaid")>=0, followupDraw:P.followup.indexOf("lh-drawing")>=0, rule:P.protocol.indexOf("画个图")>=0})`));

  // B) figure cards rendered (6 blocks total: 3 plots + 4 drawings = 7 cards)
  console.log("B1) cards:", await ev(`JSON.stringify([...document.querySelectorAll(".fig-card")].map(c=>({
    tag:(c.querySelector(".fig-tag")||{}).textContent,
    title:(c.querySelector(".fig-title")||{}).textContent,
    hasSvg:!!c.querySelector(".fig-body svg"),
    paths:c.querySelectorAll(".fig-body svg path").length,
    circles:c.querySelectorAll(".fig-body svg circle").length,
    lines:c.querySelectorAll(".fig-body svg line").length,
    legend:[...c.querySelectorAll(".fig-lg")].map(x=>x.textContent),
    note:(c.querySelector(".fig-note")||{}).textContent||"",
    cap:(c.querySelector(".fig-cap")||{}).textContent||""
  })))`));

  // C) plot correctness: parabola coords + ticks + auto range
  console.log("C1) plot maths:", await ev(`(()=>{
    const cards=[...document.querySelectorAll(".fig-card")];
    const svg=cards[0].querySelector("svg");
    const circle=svg.querySelector("circle");
    const paths=[...svg.querySelectorAll("path")].map(p=>p.getAttribute("d"));
    const vt=[...svg.querySelectorAll("text")].map(t=>t.textContent);
    const first=paths[0];
    return JSON.stringify({
      circle:{cx:Math.round(+circle.getAttribute("cx")), cy:Math.round(+circle.getAttribute("cy"))},
      curveCount:paths.length,
      pathStart:first.slice(0,26),
      pathEnd:first.slice(-22),
      ticks:vt,
      axisZero: !!svg.querySelector('line[stroke="#3f3f46"][y1="354.00"]'),
      legendColors:[...cards[0].querySelectorAll(".fig-lg i")].map(i=>i.getAttribute("style")),
      viewBox:svg.getAttribute("viewBox")
    });
  })()`));
  console.log("C2) auto-range sin:", await ev(`(()=>{
    const cards=[...document.querySelectorAll(".fig-card")];
    const svg=cards[1].querySelector("svg");
    const ys=[...svg.querySelectorAll("text")].map(t=>t.textContent).filter(x=>/^[-0-9.]+$/.test(x));
    return JSON.stringify({hasPath:!!svg.querySelector("path"), note:(cards[1].querySelector(".fig-note")||{}).textContent||"", ticks:ys.slice(0,20)});
  })()`));
  console.log("C3) bad expr:", await ev(`(()=>{
    const cards=[...document.querySelectorAll(".fig-card")];
    const c=cards[2];
    return JSON.stringify({note:(c.querySelector(".fig-note")||{}).textContent||"", paths:c.querySelectorAll("svg path").length, legend:[...c.querySelectorAll(".fig-lg")].map(x=>x.textContent)});
  })()`));

  // D) SVG sanitization
  console.log("D1) sanitize:", await ev(`(()=>{
    const c=document.querySelectorAll(".fig-card")[3];
    const svg=c.querySelector("svg");
    const all=[...svg.querySelectorAll("*")].map(e=>e.tagName.toLowerCase());
    const badTags=all.filter(t=>["script","foreignobject","image","a","style","use"].indexOf(t)>=0);
    let badAttrs=[];
    [...svg.querySelectorAll("*")].forEach(e=>{ [...e.attributes].forEach(a=>{ const n=a.name.toLowerCase(), v=a.value; if(n.startsWith("on")||/javascript:/i.test(v)||/evil\\.example/i.test(v)||/url\\(\\s*http/i.test(v)) badAttrs.push(e.tagName+"@"+n+"="+v); }); });
    const rects=[...svg.querySelectorAll("rect")];
    return JSON.stringify({
      tag:(c.querySelector(".fig-tag")||{}).textContent,
      title:(c.querySelector(".fig-title")||{}).textContent,
      badTags, badAttrs,
      svgCount:svg.querySelectorAll("svg").length,
      hasMarker:!!svg.querySelector("marker#arrow"),
      hasMarkerEnd:!!svg.querySelector("[marker-end]"),
      texts:[...svg.querySelectorAll("text")].map(t=>t.textContent),
      markerFill:svg.querySelector("marker path") && svg.querySelector("marker path").getAttribute("fill"),
      rects:rects.map(r=>({x:r.getAttribute("x"),w:r.getAttribute("width"),fill:r.getAttribute("fill"),stroke:r.getAttribute("stroke"),style:r.getAttribute("style")||"",onclick:r.getAttribute("onclick")})),
      viewBox:svg.getAttribute("viewBox"),
      width:svg.getAttribute("width"), height:svg.getAttribute("height"),
      cap:(c.querySelector(".fig-cap")||{}).textContent,
      capHtml:(c.querySelector(".fig-cap")||{}).innerHTML.slice(0,90)
    });
  })()`));
  console.log("D2) fallbacks:", await ev(`JSON.stringify([...document.querySelectorAll(".fig-card")].slice(4).map(c=>({
    title:(c.querySelector(".fig-title")||{}).textContent,
    svg:!!c.querySelector("svg"),
    text:(c.querySelector(".fig-body")||{}).textContent.slice(0,20),
    viewBox:(c.querySelector("svg")||{getAttribute:()=>null}).getAttribute("viewBox")
  })))`));
  console.log("D3) no raw blocks in prose:", await ev(`(()=>{const t=[...document.querySelectorAll(".md")].map(x=>x.textContent).join(" | "); return JSON.stringify({hasLhPlot:t.indexOf("lh-plot")>=0, hasLhDrawing:t.indexOf("lh-drawing")>=0, hasSvgTag:t.indexOf("<svg")>=0});})()`));
  console.log("D4) follow-up buttons still present:", await ev(`document.querySelectorAll(".followup-btn").length`));

  // E) screenshots
  await shot("draw-01-light");
  await ev(`document.querySelectorAll(".fig-card")[0].scrollIntoView({block:"start"})`); await sleep(350);
  await shot("draw-02-plot");
  await ev(`document.querySelectorAll(".fig-card")[3].scrollIntoView({block:"start"})`); await sleep(350);
  await shot("draw-03-diagram");

  // F) zoom overlay
  await ev(`document.querySelectorAll(".fig-card")[0].querySelector(".fig-body").click(); 1`); await sleep(400);
  console.log("F1) zoom open:", await ev(`(()=>{const z=document.querySelector("#figZoom"); const inner=document.querySelector("#fzInner"); return JSON.stringify({shown:z.classList.contains("show"), title:document.querySelector("#fzTitle").textContent, hasSvg:!!inner.querySelector("svg"), width:inner.style.width});})()`));
  await shot("draw-04-zoom");
  await ev(`document.querySelector("[data-fz-in]").click(); 1`); await sleep(150);
  console.log("F2) zoom in:", await ev(`document.querySelector("#fzInner").style.width`));
  await ev(`document.querySelector("[data-fz-out]").click(); document.querySelector("[data-fz-out]").click(); 1`); await sleep(150);
  console.log("F3) zoom out:", await ev(`document.querySelector("#fzInner").style.width`));
  console.log("F4) back closes:", await ev(`window.__lhBack(), JSON.stringify({shown:document.querySelector("#figZoom").classList.contains("show")})`));
  await ev(`document.querySelectorAll(".fig-card")[3].querySelector(".fig-zoom-btn").click(); 1`); await sleep(300);
  console.log("F5) button opens:", await ev(`document.querySelector("#figZoom").classList.contains("show")`));
  await ev(`document.querySelector("[data-fz-close]").click(); 1`); await sleep(200);

  // G) dark theme
  await ev(`document.documentElement.dataset.theme="dark"; 1`); await sleep(300);
  await ev(`document.querySelectorAll(".fig-card")[0].scrollIntoView({block:"start"})`); await sleep(300);
  await shot("draw-05-dark");
  await ev(`document.querySelectorAll(".fig-card")[0].querySelector(".fig-body").click(); 1`); await sleep(350);
  await shot("draw-06-zoom-dark");
  await ev(`window.__lhBack()`); await sleep(200);

  // H) expression parser coverage + broken JSON fallback
  const exprs = ["1/x", "sqrt(x)", "e^x", "ln(x)", "tan(x)", "abs(x)", "3(x-1)^2+1", "-x^2", "x^3-2x", "sin(x)+cos(x)"];
  const STATE2 = {
    settings: STATE.settings, sessions: [{
      id: "d2", goal: "表达式测试", title: "表达式测试", background: "", phase: "teach", probeDone: "ok",
      plan: { approach: "", nodes: [] }, graph: { concepts: [], edges: [] },
      threads: { learn: [
        { id: "b1", role: "assistant", createdAt: "2026-12-14T13:00:00Z", text: "各种函数：\n\n" + exprs.map(e => plotBlock({ title: e, curves: [{ expr: e }] })).join("\n\n") },
        { id: "b2", role: "assistant", createdAt: "2026-12-14T13:01:00Z", text: "坏 JSON 兜底：\n\n" + F + 'lh-drawing\n{"title":"坏了","svg":"<svg viewBox=\'0 0 200 100\'><rect x="10" y="10" width="80" height="40" fill="#eceafe"/><text x="50" y="80" font-size="16">Oops</text></svg>"}\n' + F }
      ], practice: [] },
      attachments: [], createdAt: "2026-12-14T12:50:00Z", updatedAt: "2026-12-14T13:01:00Z"
    }],
    plugins: STATE.plugins, review: STATE.review, creator: STATE.creator, activeId: "d2", view: "session"
  };
  await ev(`localStorage.setItem("lh.state.v1", ${JSON.stringify(JSON.stringify(STATE2))}); 1`);
  await send("Page.reload", { ignoreCache: true }); await sleep(900);
  await ev(`document.documentElement.dataset.theme="light"; document.querySelector(".sess").click(); 1`); await sleep(500);
  console.log("H1) exprs:", await ev(`JSON.stringify([...document.querySelectorAll(".fig-card")].slice(0, ${exprs.length}).map(c=>({
    title:(c.querySelector(".fig-title")||{}).textContent,
    path:c.querySelectorAll("svg path").length,
    subpaths:(c.querySelector("svg path")||{getAttribute:()=>""}).getAttribute("d").split("M").length - 1,
    note:(c.querySelector(".fig-note")||{}).textContent||""
  })))`));
  console.log("H2) broken JSON fallback:", await ev(`(()=>{const c=[...document.querySelectorAll(".fig-card")].pop(); return JSON.stringify({title:(c.querySelector(".fig-title")||{}).textContent, text:(c.querySelector(".fig-body")||{}).textContent, rect:!!c.querySelector("svg rect")});})()`));

  console.log("JS errors:", errs.length ? errs : "none");
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
