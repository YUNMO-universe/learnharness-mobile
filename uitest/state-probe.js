const BASE='http://127.0.0.1:9222';
(async()=>{
  const list=await (await fetch(BASE+'/json/list')).json();
  const page=list.find(t=>t.type==='page');
  const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pending.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));});
  const ev=async expr=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) return 'ERR '+JSON.stringify(r.exceptionDetails).slice(0,300); return r.result.value;};
  await send('Runtime.enable');
  console.log(await ev(`(()=>{const s=JSON.parse(localStorage.getItem('lh.state.v1')||'{}'); return JSON.stringify({installed:Object.keys(s.plugins?.installed||{}), drafts:Object.keys(s.plugins?.drafts||{}), creatorMsgs:(s.creator?.messages||[]).length});})()`));
  console.log('runtime:', await ev(`JSON.stringify(window.__lhCreator ? window.__lhCreator.runtimeInfo().installed : 'none')`));
  console.log('view:', await ev(`document.querySelector('#tbTitle').textContent`));
  process.exit(0);
})();
