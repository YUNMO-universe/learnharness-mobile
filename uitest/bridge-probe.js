const BASE='http://127.0.0.1:9222';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function conn(wsUrl){
  const ws=new WebSocket(wsUrl); await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  return {send:(method,params={})=>new Promise((res,rej)=>{const i=++id;pending.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));})};
}
(async()=>{
  const list=await (await fetch(BASE+'/json/list')).json();
  const ifr=list.find(t=>t.type==='iframe');
  const c=await conn(ifr.webSocketDebuggerUrl);
  await c.send('Runtime.enable'); await sleep(300);
  const ctxRes = await c.send('Runtime.evaluate',{expression:`document.querySelector('#stage').contentWindow ? 'has-stage' : 'no'`,returnByValue:true});
  // get contexts via frame tree children instead
  const ft=await c.send('Page.enable').then(()=>c.send('Page.getFrameTree'));
  const inner=ft.frameTree.childFrames[0].frame.id;
  // create isolated world? no, main world context for inner frame is context 3 presumably; find via Runtime.evaluate in each? use Page.createIsolatedWorld shares DOM but not LH. Just try known id 3? better: connect Runtime to inner world not exposed. Use target auto attach? Try context 3:
  const r=await c.send('Runtime.evaluate',{expression:`window.LH ? LH.toast('hi-from-plugin') : 'no-LH'`, contextId: 3, returnByValue:true, awaitPromise:true});
  console.log('call:', JSON.stringify(r.result||r.exceptionDetails).slice(0,200));
  await sleep(400);
  const r2=await c.send('Runtime.evaluate',{expression:`window.LH ? LH.store.set('probe', 42) : 'no-LH'`, contextId: 3, returnByValue:true, awaitPromise:true});
  console.log('set:', JSON.stringify(r2.result||r2.exceptionDetails).slice(0,200));
  await sleep(400);
  const page=await conn(list.find(t=>t.type==='page').webSocketDebuggerUrl);
  const p=await page.send('Runtime.evaluate',{expression:`JSON.stringify({toast:document.querySelector('#toast')&&document.querySelector('#toast').textContent, data:window.__lhCreator.runtimeInfo().installed.length})`,returnByValue:true});
  console.log('page:', p.result.value);
  process.exit(0);
})();
