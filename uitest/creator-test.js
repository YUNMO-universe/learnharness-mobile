const fs = require('fs');
const BASE = 'http://127.0.0.1:9222';
const URL = 'http://127.0.0.1:8712/index.html?demo=1';
const OUT = '/tmp/cshots';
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
  const clickText = async (sel, text) => ev(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.indexOf(${JSON.stringify(text)})>=0); if(!b) return 'missing'; b.click(); return 'clicked'})()`);

  // The plugin runs in an out-of-process sandboxed iframe; attach to that target directly.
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
  const clearDialogs = () => ev(`(()=>{const m=document.querySelector('#sheetMask'); if(m) m.classList.remove('show'); return 1})()`);

  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await nav(URL);
  await ev(`localStorage.clear(); 1`);
  await nav(URL);

  // 1. store banner
  await ev(`document.querySelector('.tab[data-view="store"]').click()`); await sleep(500);
  await shot('01-store');
  console.log('banner:', await ev(`!!document.querySelector('#plCreator')`));
  await ev(`document.querySelector('#plCreator').click()`); await sleep(500);
  await shot('02-creator-empty');
  console.log('intro:', await ev(`(document.querySelector('.c-intro h2')||{}).textContent`));

  // 2. create timer plugin
  await ev(`(()=>{const b=[...document.querySelectorAll('.c-sug')].find(x=>/番茄/.test(x.textContent)); b.click(); return 1})()`);
  await sleep(5200);
  await shot('03-creator-card');
  console.log('msgs:', await ev(`document.querySelectorAll('#cThread .msg').length`));
  console.log('tools:', await ev(`JSON.stringify([...document.querySelectorAll('.ctool')].map(x=>x.textContent))`));
  console.log('card:', await ev(`(document.querySelector('.pcard .pc-name')||{}).textContent + ' | ' + (document.querySelector('.pcard .pc-sub')||{}).textContent`));
  console.log('drafts:', await ev(`JSON.stringify(window.__lhCreator.runtimeInfo().drafts)`));

  // 3. preview the draft
  console.log('preview:', await clickText('.pcard .btn', '预览运行'));
  await sleep(400);
  await shot('04-preview');
  console.log('header:', await ev(`document.querySelector('#tbTitle').textContent + ' | ' + document.querySelector('#tbSub').textContent`));
  const p1 = await attachPlugin('#time');
  console.log('plugin1:', p1 ? 'ready' : 'NOT-READY');
  if (p1) {
    console.log('timer0:', await peval(p1, `document.querySelector('#time').textContent`));
    await peval(p1, `document.querySelector('#start').click(); 1`);
    await sleep(2600);
    console.log('timer1:', await peval(p1, `document.querySelector('#time').textContent + ' | ' + document.querySelector('#state').textContent`));
    await peval(p1, `document.querySelector('[data-min="5"]').click(); 1`);
    console.log('mode5:', await peval(p1, `document.querySelector('#time').textContent + ' | ' + document.querySelector('#state').textContent`));
    console.log('storeSet:', await peval(p1, `LH.store.set('probe', 42)`));
    await peval(p1, `LH.toast('来自插件的提示')`);
    await sleep(350);
    console.log('toast:', await ev(`document.querySelector('#toast').textContent`));
    await shot('05-timer-running');
    p1.client.close();
  }

  // 4. back, install
  await ev(`document.querySelector('#backBtn').click()`); await sleep(500);
  await shot('06-creator-back');
  console.log('install:', await clickText('.pcard .btn', '安装并启用'));
  await sleep(600);
  await shot('07-installed-card');
  console.log('installed:', await ev(`JSON.stringify(window.__lhCreator.runtimeInfo().installed)`));
  console.log('cardBtns:', await ev(`JSON.stringify([...document.querySelectorAll('.pcard .btn')].map(x=>x.textContent))`));

  // 5. open installed plugin from card, check persistence and LH.close
  await clickText('.pcard .btn', '已安装 · 打开');
  await sleep(400);
  const p2 = await attachPlugin('#time');
  console.log('plugin2:', p2 ? 'ready' : 'NOT-READY');
  if (p2) {
    console.log('persisted probe:', await peval(p2, `LH.store.get('probe', null)`));
    console.log('today label:', await peval(p2, `document.querySelector('#today').textContent`));
    await peval(p2, `LH.close(); 1`);
    await sleep(600);
    p2.client.close();
  }
  console.log('after close:', await ev(`document.querySelector('#tbTitle').textContent`));

  // 6. store listing + detail sheet
  await ev(`document.querySelector('.tab[data-view="store"]').click()`); await sleep(700);
  await shot('08-store-installed');
  console.log('storeCard:', await ev(`(()=>{const el=document.querySelector('.plug[data-pid="focus-timer"]'); return el ? el.innerText.replace(/\\n+/g,' | ').slice(0,140) : 'missing'})()`));
  await ev(`(()=>{const el=document.querySelector('.plug[data-pid="focus-timer"]'); if(el) el.click(); return 1})()`);
  await sleep(700);
  await shot('09-detail');
  await ev(`(()=>{const d=document.querySelector('#sheet details.pcode'); if(d) d.open=true; return 1})()`);
  await sleep(200);
  await shot('09b-detail-code');
  console.log('detail:', await ev(`!!document.querySelector('#sheet details.pcode') + ' | buttons: ' + JSON.stringify([...document.querySelectorAll('#sheet .btn')].map(x=>x.textContent))`));

  // uninstall via sheet, reinstall
  console.log('uninstall:', await clickText('#sheet .btn', '卸载'));
  await sleep(600);
  console.log('afterUninstall:', await ev(`JSON.stringify(window.__lhCreator.runtimeInfo().installed) + ' | sheet btns ' + JSON.stringify([...document.querySelectorAll('#sheet .btn')].map(x=>x.textContent))`));
  await shot('10-detail-uninstalled');
  console.log('reinstall:', await clickText('#sheet .btn', '安装并启用'));
  await sleep(500);
  await clearDialogs();
  await sleep(300);

  // 7. reload: persistence
  await nav(URL);
  await sleep(600);
  console.log('persistInstalled:', await ev(`JSON.stringify(window.__lhCreator.runtimeInfo().installed)`));
  console.log('persistCreator:', await ev(`window.__lhCreator.runtimeInfo().drafts.length + ' draft | ' + JSON.parse(localStorage.getItem('lh.state.v1')).creator.messages.length + ' msgs'`));
  await ev(`document.querySelector('.tab[data-view="store"]').click()`); await sleep(500);
  const clicked = await ev(`(()=>{const b=document.querySelector('.plug[data-pid="focus-timer"] [data-run]'); if(b){b.click(); return 1} return 0})()`);
  await sleep(500);
  console.log('openFromStore clicked:', clicked);
  const p3 = await attachPlugin('#time');
  console.log('plugin3:', p3 ? 'ready timer=' + await peval(p3, `document.querySelector('#time').textContent`) + ' probe=' + await peval(p3, `LH.store.get('probe', null)`) : 'NOT-READY');
  if (p3) p3.client.close();
  await ev(`document.querySelector('#backBtn').click()`); await sleep(400);

  // 8. prompt plugin via creator
  await ev(`document.querySelector('#plCreator').click()`); await sleep(500);
  await shot('11-creator-existing');
  console.log('newChat:', await clickText('#tbAction', '新对话'));
  await sleep(300);
  await ev(`document.querySelector('#sheetOk').click()`); await sleep(400);
  await ev(`(()=>{const b=[...document.querySelectorAll('.c-sug')].find(x=>/提示词插件/.test(x.textContent)); b.click(); return 1})()`);
  await sleep(5000);
  await shot('12-prompt-card');
  console.log('promptCard:', await ev(`(document.querySelector('.pcard .pc-name')||{}).textContent + ' | ' + (document.querySelector('.pcard .pc-sub')||{}).textContent`));
  await clickText('.pcard .btn', '安装并启用');
  await sleep(600);
  console.log('promptInstalled:', await ev(`JSON.stringify(window.__lhCreator.runtimeInfo().installed.map(x=>x.id+':'+x.kind+':'+x.enabled))`));
  console.log('promptBlock:', await ev(`window.__lhPlugins.promptBlock('teach').slice(0, 180)`));
  await shot('13-prompt-installed');

  // 9. dark mode check
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await nav(URL);
  await ev(`document.querySelector('.tab[data-view="store"]').click()`); await sleep(500);
  await shot('14-dark-store');
  await ev(`document.querySelector('#plCreator').click()`); await sleep(600);
  await ev(`(()=>{const t=document.querySelector('#cThread'); if(t) t.scrollTop = t.scrollHeight; return 1})()`);
  await sleep(300);
  await shot('15-dark-creator');
  await ev(`document.querySelector('.tab[data-view="store"]').click()`); await sleep(500);
  await ev(`(()=>{const b=document.querySelector('.plug[data-pid="focus-timer"] [data-run]'); if(b){b.click(); return 1} return 0})()`);
  await sleep(500);
  const p4 = await attachPlugin('#time');
  console.log('dark plugin:', p4 ? 'ready' : 'NOT-READY');
  if (p4) {
    console.log('dark theme:', await peval(p4, `document.documentElement.dataset.theme + ' | ' + getComputedStyle(document.body).backgroundColor`));
    await shot('16-dark-runner');
    await peval(p4, `LH.close(); 1`); await sleep(400); p4.client.close();
  }
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

  console.log('JS errors:', errors.length ? errors.slice(0, 5) : 'none');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
