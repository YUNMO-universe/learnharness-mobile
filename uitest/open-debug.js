const BASE='http://127.0.0.1:9222';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const list=await (await fetch(BASE+'/json/list')).json();
  const page=list.find(t=>t.type==='page');
  const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pending.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));});
  const ev=async expr=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) return 'ERR '+JSON.stringify(r.exceptionDetails).slice(0,300); return r.result.value;};
  console.log('view:', await ev(`document.querySelector('#tbTitle').textContent + ' | btns:' + JSON.stringify([...document.querySelectorAll('.pcard .btn')].map(x=>x.textContent))`));
  console.log('click:', await ev(`(()=>{const b=[...document.querySelectorAll('.pcard .btn')].find(x=>x.textContent.indexOf('已安装 · 打开')>=0); if(!b) return 'missing'; b.click(); return 'ok'})()`));
  await sleep(800);
  console.log('after:', await ev(`document.querySelector('#tbTitle').textContent + ' | frame:' + !!document.querySelector('#plFrame') + ' | mainClass:' + document.querySelector('#main').className`));
  const l2=await (await fetch(BASE+'/json/list')).json();
  console.log('targets:', l2.map(t=>t.type+':'+t.url.slice(0,40)).join(' , '));
  process.exit(0);
})();
