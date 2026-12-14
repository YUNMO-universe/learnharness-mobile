/* Exercises the real (non-demo) pipeline: chatRequest → browserStream → tool loop → sandbox → LH.ai. */
const fs = require('fs');
const BASE = 'http://127.0.0.1:9222';
const URL = 'http://127.0.0.1:8712/index.html';
const OUT = '/tmp/rshots';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function makeClient(wsUrl, errors) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const contexts = [];
  const client = {
    contexts,
    close: () => { try { ws.close(); } catch (e) {} },
    send: (method, params = {}) => new Promise((res, rej) => {
      const i = ++id; pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    })
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      if (errors) errors.push(JSON.stringify(m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text).slice(0, 300));
    } else if (m.method === 'Runtime.executionContextCreated') {
      contexts.push(m.params.context);
    } else if (m.method === 'Runtime.executionContextDestroyed') {
      const i = contexts.findIndex(c => c.id === m.params.executionContextId);
      if (i >= 0) contexts.splice(i, 1);
    }
  };
  return client;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const list = await (await fetch(BASE + '/json/list')).json();
  const page = list.find(t => t.type === 'page');
  const c = await makeClient(page.webSocketDebuggerUrl);
  const errors = [];
  const send = c.send;
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'ERR ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text).slice(0, 300);
    return r.result.value;
  };
  const shot = async name => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64'));
  };
  const nav = async url => { await send('Page.navigate', { url }); await sleep(1100); };
  async function attachPlugin(selector) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const tl = await (await fetch(BASE + '/json/list')).json();
      const ifr = tl.find(t => t.type === 'iframe');
      if (ifr) {
        const pc = await makeClient(ifr.webSocketDebuggerUrl, errors);
        await pc.send('Runtime.enable'); await pc.send('Page.enable');
        for (let k = 0; k < 10; k++) {
          const ft = await pc.send('Page.getFrameTree');
          const kids = ft.frameTree.childFrames || [];
          if (kids.length) {
            const fid = kids[0].frame.id;
            const ctx = pc.contexts.filter(x => x.auxData && x.auxData.frameId === fid && x.auxData.isDefault).pop();
            if (ctx) {
              const r = await pc.send('Runtime.evaluate', { expression: `document.readyState === 'complete' && !!document.querySelector(${JSON.stringify(selector)})`, contextId: ctx.id, returnByValue: true });
              if (r.result && r.result.value === true) return { client: pc, ctx: ctx.id };
            }
          }
          await sleep(150);
        }
        pc.close();
      }
      await sleep(200);
    }
    return null;
  }
  async function peval(plugin, expr) {
    const r = await plugin.client.send('Runtime.evaluate', { expression: expr, contextId: plugin.ctx, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'ERR ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text).slice(0, 300);
    return r.result.value;
  }

  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await nav(URL);
  await ev(`localStorage.setItem('lh.state.v1', JSON.stringify({
    settings:{baseUrl:'http://127.0.0.1:8777/v1',apiKey:'sk-test-key',model:'fake-model',provider:'openai'},
    sessions:[], plugins:{installed:{},favorites:[],cache:{},drafts:{},data:{}}, review:{cards:{}}, creator:{messages:[]}
  })); 1`);
  await nav(URL);

  await ev(`document.querySelector('.tab[data-view="store"]').click()`); await sleep(500);
  await ev(`document.querySelector('#plCreator').click()`); await sleep(500);
  await ev(`(()=>{const i=document.querySelector('#input'); i.value='做一个能问模型的小工具'; i.dispatchEvent(new Event('input')); document.querySelector('#sendBtn').click(); return 1})()`);
  await sleep(500);
  await shot('01-streaming');
  console.log('streaming:', await ev(`!!document.querySelector('.caret') + ' | composerBusy:' + document.querySelector('#sendBtn').disabled`));
  await sleep(3200);
  await shot('02-card');
  console.log('tools:', await ev(`JSON.stringify([...document.querySelectorAll('.ctool')].map(x=>x.textContent))`));
  console.log('card:', await ev(`(document.querySelector('.pcard .pc-name')||{}).textContent + ' | ' + (document.querySelector('.pcard .pc-sub')||{}).textContent`));
  console.log('prose:', await ev(`(document.querySelector('.msg.assistant .md')||{}).textContent.slice(0,120)`));

  await ev(`(()=>{const b=[...document.querySelectorAll('.pcard .btn')].find(x=>/安装并启用/.test(x.textContent)); b.click(); return 1})()`);
  await sleep(500);
  await ev(`(()=>{const b=[...document.querySelectorAll('.pcard .btn')].find(x=>/已安装 · 打开/.test(x.textContent)); b.click(); return 1})()`);
  await sleep(500);
  const p = await attachPlugin('#inp');
  console.log('plugin:', p ? 'ready' : 'NOT-READY');
  if (p) {
    await peval(p, `document.querySelector('#inp').value='hello world'; document.querySelector('#ask').click(); 1`);
    await sleep(1000);
    console.log('ai out:', await peval(p, `document.querySelector('#out').textContent`));
    console.log('clicks:', await peval(p, `document.querySelector('#n').textContent + ' | stored=' + ''`) );
    await peval(p, `LH.store.get('clicks', 0)`).then(v => console.log('stored clicks:', v));
    await shot('03-plugin-ai');
    p.client.close();
  }

  console.log('JS errors:', errors.length ? errors.slice(0, 5) : 'none');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
