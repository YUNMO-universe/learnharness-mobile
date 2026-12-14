// Minimal CDP driver: no external deps (Node 22 global WebSocket + fetch)
const fs = require("fs");

const PORT = process.env.CDP_PORT || 9222;
const BASE = `http://127.0.0.1:${PORT}`;

async function pageWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(BASE + "/json/list")).json();
      const page = list.find(t => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error("no page target");
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const c = new CDP(ws);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && c.pending.has(msg.id)) {
        const { res, rej } = c.pending.get(msg.id);
        c.pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method) c.events.push(msg);
    };
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result && r.result.value;
  }
  async shot(path) {
    const r = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path, Buffer.from(r.data, "base64"));
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const ANSWER_LAST = `(() => {
  const cards = [...document.querySelectorAll('.card')];
  const c = cards[cards.length - 1];
  if (!c) return 'no-card';
  const o = c.querySelector('.opt');
  if (o) o.click();
  const t = c.querySelector('textarea');
  if (t) t.value = '我猜会更快一点，但说不上来为什么';
  const s = c.querySelector('[data-submit]');
  if (!s) return 'no-submit';
  s.click();
  return 'clicked';
})()`;

(async () => {
  const url = process.argv[2] || "http://127.0.0.1:8712/index.html?demo=1";
  const out = process.argv[3] || "/tmp/shots";
  fs.mkdirSync(out, { recursive: true });
  const c = await CDP.connect(await pageWs());
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  await c.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await c.send("Page.navigate", { url });
  await sleep(1200);
  await c.shot(out + "/01-home.png");

  await c.eval(`document.querySelector('#newBtn').click()`);
  await sleep(400);
  await c.shot(out + "/02-new.png");

  await c.eval(`(() => {
    document.querySelector('#goal').value = '搞懂自由落体：为什么重的和轻的同时落地';
    document.querySelector('#goal').dispatchEvent(new Event('input'));
    document.querySelector('#startBtn').click();
    return 1;
  })()`);
  await sleep(1400);
  await c.shot(out + "/03-probe-streaming.png");
  await sleep(2600);
  await c.shot(out + "/04-probe-check.png");

  console.log("answer1:", await c.eval(ANSWER_LAST));
  await sleep(3200);
  await c.shot(out + "/05-plan.png");

  console.log("teach:", await c.eval(`(() => { const b = document.querySelector('[data-go=teach]'); if (b) { b.click(); return 'ok'; } return 'missing'; })()`));
  await sleep(4200);
  await c.shot(out + "/06-predict.png");
  console.log("cards@06:", JSON.stringify(await c.eval(`(() => [...document.querySelectorAll('.card')].map(c => ((c.querySelector('.card-head')||{}).textContent||'').trim().slice(0,14) + (c.querySelector('[data-submit]') ? '+form' : '')))()`)));
  console.log("phase:", await c.eval(`document.querySelector('#tbSub').textContent`));

  console.log("answer2:", await c.eval(ANSWER_LAST));
  await sleep(4600);
  await c.shot(out + "/07-teach.png");
  await c.eval(`(() => { const t = document.querySelector('#thread'); if (t) t.scrollTop = Math.max(0, t.scrollHeight - 900); return 1; })()`);
  await sleep(500);
  await c.shot(out + "/07b-teach-prose.png");

  console.log("check2:", await c.eval(ANSWER_LAST));
  await sleep(4600);
  await c.shot(out + "/08-check2.png");

  console.log("cards:", JSON.stringify(await c.eval(`(() => [...document.querySelectorAll('.card')].map(c => (c.querySelector('.answered-think') ? 'answered' : 'open')).slice(-4))()`)));
  await c.eval(`(() => { const t = document.querySelector('#thread'); if (t) t.scrollTop = Math.max(0, t.scrollTop - 620); return 1; })()`);
  await sleep(400);
  await c.shot(out + "/08b-answered.png");

  await c.eval(`document.querySelectorAll('.tab')[1].click()`);
  await sleep(900);
  await c.shot(out + "/09-graph.png");

  await c.eval(`document.querySelector('.tab[data-view="settings"]').click()`);
  await sleep(600);
  await c.shot(out + "/10-settings.png");

  await c.eval(`document.querySelectorAll('.tab')[0].click()`);
  await sleep(500);
  await c.eval(`(() => { const s = document.querySelector('.sess'); if (s) s.click(); return 1; })()`);
  await sleep(700);
  await c.eval(`(() => { const b = document.querySelector('#tbAction'); if (b) b.click(); return 1; })()`);
  await sleep(2600);
  await c.shot(out + "/11-practice.png");

  const errs = c.events.filter(e => e.method === "Runtime.exceptionThrown").map(e => JSON.stringify(e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description || e.params.exceptionDetails.text));
  console.log("JS errors:", errs.length ? errs : "none");
  const logs = c.events.filter(e => e.method === "Runtime.consoleAPICalled" && e.params.type === "error");
  console.log("console errors:", logs.map(l => l.params.args.map(a => a.value || a.description).join(" ")).slice(0, 5));
  process.exit(0);
})().catch(e => { console.error("FAIL", e); process.exit(1); });
