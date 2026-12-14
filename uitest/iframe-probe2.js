const BASE='http://127.0.0.1:9222';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const list=await (await fetch(BASE+'/json/list')).json();
  const ifr=list.find(t=>t.type==='iframe');
  const ws=new WebSocket(ifr.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pending=new Map(); const ctxs=[];
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);} else if(m.method==='Runtime.executionContextCreated'){ctxs.push(m.params.context);} else if(m.method==='Runtime.exceptionThrown'){console.log('EXC', JSON.stringify(m.params.exceptionDetails).slice(0,300));}};
  const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pending.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));});
  await send('Page.enable'); await send('Runtime.enable');
  await sleep(400);
  const ft=await send('Page.getFrameTree');
  const walk=(f,d=0)=>{console.log(' '.repeat(d)+'frame', f.frame.id.slice(0,8), f.frame.url.slice(0,40), 'kids',(f.childFrames||[]).length);(f.childFrames||[]).forEach(c=>walk(c,d+2));};
  walk(ft.frameTree);
  console.log('ctxs:', ctxs.map(c=>c.id+':'+((c.auxData||{}).frameId||'').slice(0,8)+':'+(c.auxData||{}).isDefault).join(' | '));
  for (const c of ctxs.filter(c=>(c.auxData||{}).isDefault)) {
    const r=await send('Runtime.evaluate',{expression:`document.body ? document.body.innerText.slice(0,120) : 'nobody'`,contextId:c.id,returnByValue:true});
    console.log('ctx',c.id, ((c.auxData||{}).frameId||'').slice(0,8), '=>', r.result && r.result.value);
  }
  process.exit(0);
})();
