const BASE='http://127.0.0.1:9222';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function connect(url){
  const ws=new WebSocket(url); await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  return { send:(method,params={})=>new Promise((res,rej)=>{const i=++id;pending.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));}), ev:null,
    close:()=>ws.close() };
}
(async()=>{
  const list=await (await fetch(BASE+'/json/list')).json();
  const ifr=list.find(t=>t.type==='iframe');
  console.log('iframe target:', !!ifr, ifr && ifr.url);
  const c=await connect(ifr.webSocketDebuggerUrl);
  const ev=async expr=>{const r=await c.send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) return 'ERR '+JSON.stringify(r.exceptionDetails).slice(0,300); return r.result.value;};
  console.log('shell body:', await ev(`document.body.innerHTML.slice(0,200)`));
  console.log('has inner doc:', await ev(`(()=>{const f=document.querySelector('#stage'); try{return f.contentDocument.documentElement.outerHTML.slice(0,300)}catch(e){return 'cross:'+e.message}})()`));
  process.exit(0);
})();
