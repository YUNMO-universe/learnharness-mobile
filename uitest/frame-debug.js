const BASE='http://127.0.0.1:9222';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const list=await (await fetch(BASE+'/json/list')).json();
  const page=list.find(t=>t.type==='page');
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pending=new Map(); const logs=[]; const ctxs=[];
  ws.onmessage=e=>{const m=JSON.parse(e.data);
    if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}
    else if(m.method==='Runtime.exceptionThrown'){logs.push('EXC '+JSON.stringify(m.params.exceptionDetails).slice(0,400));}
    else if(m.method==='Runtime.consoleAPICalled'){logs.push('CON '+m.params.type+' '+m.params.args.map(a=>a.value||a.description).join(' ').slice(0,300));}
    else if(m.method==='Log.entryAdded'){logs.push('LOG '+m.params.entry.level+' '+m.params.entry.text.slice(0,300));}
    else if(m.method==='Runtime.executionContextCreated'){ctxs.push(m.params.context);}
  };
  const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pending.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));});
  const ev=async expr=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) return 'ERR '+JSON.stringify(r.exceptionDetails).slice(0,300); return r.result.value;};
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await send('Page.navigate',{url:'http://127.0.0.1:8712/index.html?demo=1'}); await sleep(1200);
  console.log('setup:', await ev(`
    (()=>{
      const entry='<!doctype html><html lang="zh"><head><meta charset="utf-8"><style>h1{color:var(--lh-accent)}</style></head><body><h1 id="hi">hello</h1><script>document.getElementById("hi").textContent="js-ran";<\\/script></body></html>';
      const man={id:"t1",name:"T1",version:"1.0.0",description:"",capabilities:{ui:{title:"T1",entry:entry}}};
      const v=window.__lhPlugins.validateCreatorPlugin(man);
      window.__lhPlugins.saveDraft(man);
      window.__lhPlugins.installCreator("t1");
      window.__lhPlugins.openRunner("t1");
      return JSON.stringify(v.ok)+' '+(v.errors||[]).join(';');
    })()`));
  await sleep(1500);
  console.log('view:', await ev(`document.querySelector('#tbTitle').textContent + ' | iframe:' + !!document.querySelector('#plFrame') + ' srcdoc:' + (document.querySelector('#plFrame')?document.querySelector('#plFrame').srcdoc.length:0)`));
  for (let t=0;t<4;t++){
    const ft = await send('Page.getFrameTree');
    const walk=(f,d=0)=>{console.log('t'+t+' '+' '.repeat(d)+'frame', f.frame.id.slice(0,8), f.frame.url.slice(0,50), 'kids', (f.childFrames||[]).length); (f.childFrames||[]).forEach(c=>walk(c,d+2));};
    walk(ft.frameTree);
    await sleep(600);
  }
  console.log('contexts:', ctxs.map(c=>c.id+':'+((c.auxData||{}).frameId||'').slice(0,8)+':'+(c.auxData||{}).isDefault+':'+c.origin).join(' | '));
  console.log('logs:', logs.slice(-12));
  process.exit(0);
})();
