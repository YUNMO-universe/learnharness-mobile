(async()=>{
  const list=await (await fetch('http://127.0.0.1:9222/json/list')).json();
  console.log(list.map(t=>t.type+':'+t.url.slice(0,70)).join('\n'));
})();
