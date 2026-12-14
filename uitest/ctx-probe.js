const BASE='http://127.0.0.1:9222';
(async()=>{
  const list=await (await fetch(BASE+'/json/list')).json();
  console.log(list.map(t=>t.type+':'+t.url).join('\n'));
  const page=list.find(t=>t.type==='page');
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pending.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));});
  const tg = await send('Target.getTargets');
  console.log('targets:', tg.targetInfos.map(t=>t.type+':'+t.url.slice(0,60)+':'+t.targetId.slice(0,6)).join('\n'));
  process.exit(0);
})();
