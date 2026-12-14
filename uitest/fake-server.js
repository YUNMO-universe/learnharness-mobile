/* Tiny OpenAI-compatible stub used to exercise the non-demo pipeline. */
const http = require('http');

const PLUGIN_HTML = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{padding:22px 18px;display:flex;flex-direction:column;gap:12px}
h1{font-family:var(--lh-font-read);font-size:21px;margin:0 0 4px}
input{height:46px;padding:0 13px;border-radius:13px;border:1px solid var(--lh-line-strong);background:var(--lh-surface);color:var(--lh-ink);font-size:15px;outline:none}
button{height:46px;border-radius:13px;border:0;background:var(--lh-accent);color:var(--lh-accent-ink);font-size:15px;font-weight:600}
#out{font-size:14px;line-height:1.65;color:var(--lh-ink-2);background:var(--lh-surface);border:1px solid var(--lh-line);border-radius:13px;padding:12px;min-height:54px;white-space:pre-wrap;word-break:break-word}
#n{font-size:12px;color:var(--lh-muted)}
</style></head>
<body>
<h1>问模型</h1>
<input id="inp" placeholder="输入一句话，发给模型">
<button id="ask">问模型</button>
<div id="out">等待提问</div>
<div id="n">点击 0 次</div>
<script>
var clicks = 0;
LH.store.get("clicks", 0).then(function(v){ clicks = Number(v) || 0; document.getElementById("n").textContent = "点击 " + clicks + " 次"; });
document.getElementById("ask").addEventListener("click", function(){
  var t = document.getElementById("inp").value.trim(); if (!t) return;
  var out = document.getElementById("out"); out.textContent = "思考中…";
  clicks += 1; document.getElementById("n").textContent = "点击 " + clicks + " 次"; LH.store.set("clicks", clicks);
  LH.ai("echo:" + t).then(function(r){ out.textContent = r; }).catch(function(e){ out.textContent = "失败：" + e.message; });
});
</script></body></html>`;

const MANIFEST = {
  id: 'ask-model',
  name: '问模型',
  version: '1.0.0',
  author: 'Learner',
  glyph: '问',
  description: '把一句话发给当前配置的模型，把回答显示在页面上，并记录点击次数。',
  tags: ['工具'],
  effects: ['输入一句话即可调用已配置的模型', '点击次数保存在本机'],
  capabilities: { ui: { title: '问模型', entry: PLUGIN_HTML } }
};

const F = '```';

function replyFor(msgs) {
  const sys = (msgs[0] && msgs[0].role === 'system' && msgs[0].content) || '';
  if (sys.indexOf('创造模式') < 0) {
    const u = [...msgs].reverse().find(m => m.role === 'user');
    return 'AI-ECHO:' + ((u && u.content) || '');
  }
  let toolCount = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.role === 'user' && String(m.content).indexOf('【工具结果') === 0) toolCount++;
    else if (m.role === 'user') break;
  }
  if (toolCount === 0) {
    return '先读一下界面插件规范，确认沙盒里能用哪些接口。\n\n' + F + 'lh-tool\n' +
      JSON.stringify({ tool: 'read_docs', args: { topic: 'ui' } }) + '\n' + F;
  }
  if (toolCount === 1) {
    return '规范看完了。这个插件可以用沙盒界面 + LH.ai 做，我写一份清单并校验。\n\n' + F + 'lh-tool\n' +
      JSON.stringify({ tool: 'validate_plugin', args: { plugin: MANIFEST } }) + '\n' + F;
  }
  if (toolCount === 2) {
    return F + 'lh-tool\n' + JSON.stringify({ tool: 'propose_plugin', args: { plugin: MANIFEST } }) + '\n' + F;
  }
  return '做好了：**问模型** 是一个界面插件。输入一句话点按钮，它会通过 LH.ai 调用你在设置里配置的模型，把回答显示出来；页面不直接联网，点击次数存在本机。\n\n点卡片里的「安装并启用」后打开即可使用。';
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
  if (req.url === '/v1/chat/completions' && req.method === 'POST') {
    let raw = '';
    req.on('data', c => raw += c);
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw); } catch (e) {}
      const msgs = body.messages || [];
      const text = replyFor(msgs);
      console.log('[req] model=' + body.model + ' msgs=' + msgs.length + ' last=' + JSON.stringify(String((msgs[msgs.length - 1] || {}).content || '').slice(0, 50)) + ' -> reply ' + text.length + ' chars');
      res.writeHead(200, Object.assign({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache'
      }, cors));
      const chunks = [];
      for (let i = 0; i < text.length; i += 36) chunks.push(text.slice(i, i + 36));
      let k = 0;
      const tick = () => {
        if (k < chunks.length) {
          res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: chunks[k++] } }] }) + '\n\n');
          setTimeout(tick, 6);
        } else {
          res.write('data: [DONE]\n\n');
          res.end();
        }
      };
      tick();
    });
    return;
  }
  res.writeHead(404, cors); res.end('not found');
}).listen(8777, '127.0.0.1', () => console.log('fake llm server on 8777'));
