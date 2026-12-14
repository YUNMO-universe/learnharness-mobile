/* LearnHarness Mobile — Creator Mode.
 *
 * A chat workspace where the model inspects the runtime, reads the plugin
 * spec, authors a mobile plugin manifest, validates it, and hands the user
 * an install card. Tools are plain fenced blocks (llh-tool) so any
 * OpenAI-compatible model works without function-calling support.
 */
(function () {
  "use strict";

  const FENCE = "```";

  /* ------------------------------------------------------------------ *
   * docs the model can pull into context with read_docs
   * ------------------------------------------------------------------ */
  const DOC_OVERVIEW = `# LearnHarness Mobile 插件开发规范 · 总览

LearnHarness Mobile 是 Android 上的学习 App（WebView 单页应用，没有 Node / Electron）。
插件不能执行原生代码或 Node 模块，但可以真实地改变 App 的行为，共有三种能力：

1. capabilities.prompt —— 提示词规则（1–6 条）。安装并启用后按 phase 追加到教学的 system prompt。
   phase 可取 all / probe / plan / teach / practice。适合"改变教法、出题方式、回复风格"。
2. capabilities.features —— 解锁内置功能，只能取 "flashcards"（闪卡复习）或 "mistakes"（错题本）。
3. capabilities.ui —— 一个离线单文件 HTML 界面（entry 字符串）。安装后出现在「插件」列表，
   点「打开」进入全屏页面，运行在受限沙盒 iframe 里：
   - 不能联网（CSP connect-src 'none'），不能读 App 数据或其他插件；没有 localStorage / cookie；
   - 通过注入的 window.LH 接口读写自己命名空间的持久化数据、调用模型、读取学习上下文、弹提示、关闭页面。

安装必须由用户点「安装并启用」确认，你不能替用户安装。安装后下一条教学消息或下次打开界面即生效。
运行时没有文件系统、没有 npm、不能调用 Android 原生 API，也不支持桌面版 LearnHarness 的 main.js 插件。
遇到这类需求时，改用上述三种能力做等价方案，并如实说明限制。

可用工具：read_docs{topic} / inspect_runtime{} / validate_plugin{plugin} / propose_plugin{plugin} / get_draft{id}
topic 可取：overview / manifest / ui / examples`;

  const DOC_MANIFEST = `# 清单格式（capabilities: prompt / features / ui）

{
  "id": "focus-timer",
  "name": "番茄专注",
  "version": "1.0.0",
  "author": "Learner",
  "glyph": "番",
  "description": "一句话说明这个插件做什么（建议 ≤ 120 字）",
  "tags": ["学习工具"],
  "effects": ["装完会变什么，1–4 条短语"],
  "capabilities": {
    "prompt": [{ "phase": "teach", "text": "对模型的直接指令……" }],
    "features": [],
    "ui": { "title": "番茄专注", "entry": "<!DOCTYPE html> ..." }
  }
}

字段说明
- id：2–48 位小写字母 / 数字 / 连字符，决定存储命名空间；不能与内置插件同名
  （内置 id：socratic-mode、exam-drill、bilingual-terms、rigor-proof、intuition-first、terse-mode、flashcards、mistake-book），
  也不能与其它已安装插件同名。
- version：语义化版本，例如 1.0.0；更新时递增（1.0.1 / 1.1.0）。
- glyph：列表里显示的 1 个字符或 emoji（可选，默认取名字首字）。
- effects：安装卡片和详情页展示给用户看的"装完会变什么"，务必写实话（1–4 条，每条 ≤ 60 字）。
- capabilities 至少提供一种能力：
  * prompt：最多 6 条；每条 {phase, text}，text ≤ 1200 字；phase 为 all / probe / plan / teach / practice。
    写成对模型的直接指令，例如 "After each explanation, ask the learner to restate the key step in one sentence before continuing."
  * features：只支持 ["flashcards"]（解锁闪卡复习页）和 ["mistakes"]（解锁错题本页）。
  * ui：{title, entry?}。推荐在清单里只写 {title}，然后在工具块后面另起一个 \`\`\`html 代码块写完整单文件 HTML，解析器会自动填入 entry（详见 read_docs("ui")）。也兼容把 entry 写成 HTML 字符串，但需转义换行，容易出错。上限 60 KB，建议 20 KB 以内。
- 长度限制：name ≤ 60 字，description ≤ 400 字，tags ≤ 3 个。未识别的 capabilities 字段会被忽略。
- validate_plugin 会检查以上规则，并扫描 UI 代码里的外部资源、fetch/XHR、localStorage 等沙盒禁区。`;

  const DOC_UI = `# 界面插件（capabilities.ui.entry）开发规范

入口是一份完整的 HTML 文档。宿主把它放进沙盒 iframe（无同源权限），并注入：
1) CSP：default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'
2) 基础样式与主题变量
3) window.LH 接口对象

## 写法（强烈推荐：界面代码放在单独的 html 代码块里，不要塞进 JSON）
一条回复里先写工具块（清单 JSON，capabilities.ui 只写 title，不要写 entry），紧接着另起一个 \`\`\`html 代码块放完整 HTML：

\`\`\`lh-tool
{"tool":"validate_plugin","args":{"plugin":{"id":"activity-heatmap","name":"学习热力图","version":"1.0.0","description":"...","effects":["..."],"capabilities":{"ui":{"title":"学习热力图"}}}}}
\`\`\`
\`\`\`html
<!DOCTYPE html>
<html lang="zh-CN"> ...完整界面...</html>
\`\`\`

- 顺序必须是：工具块在前，html 代码块在后；一条回复只放一个 html 块。解析器会自动把它作为该插件的 entry，并把这两个块从正文里隐藏。
- 校验通过后，下一次 propose_plugin 的清单同样不用写 entry，只要 id 和 version 不变，会自动沿用刚才校验通过的界面代码。
- 修改界面时：递增 version，重新输出“工具块 JSON + 完整 html 代码块”。
- 也兼容把 entry 直接写成 JSON 字符串的老写法，但需要把每个换行转义成 \n，代码一长就容易解析失败或被截断，不要用。

## 必须遵守
- 单文件：HTML + 内联 <style> + 内联 <script>。不能有外部 src/href、@import、CDN、网络字体；图片用内联 SVG、emoji、CSS 或 data: URI。
- 不能用 fetch / XMLHttpRequest / WebSocket；需要模型能力时只能用 LH.ai 或 LH.chat。
- 没有 localStorage / sessionStorage / indexedDB / cookie；持久化只用 LH.store（异步 Promise）。
- 不能用 alert / confirm / prompt（会被拦截）；提示用 LH.toast 或页面内提示条。
- 面向手机竖屏（360–430px 宽），body 不要横向滚动；按钮触控高度 ≥ 36px；正文 ≥ 13px。
- 音频用 WebAudio 合成即可，但必须在用户手势（click / touch）之后创建或 resume AudioContext。
- 每次打开都会重新加载，不要依赖内存变量留存；启动时从 LH.store 恢复状态。
- 不要假设页面滚动位置：主体内容建议自然流式布局，需要时自行 overflow-y:auto。

## 主题变量（自动跟随 App 深浅色；深色时 html[data-theme="dark"] 生效）
--lh-bg, --lh-surface, --lh-surface-2, --lh-ink, --lh-ink-2, --lh-muted, --lh-line, --lh-line-strong,
--lh-accent, --lh-accent-ink, --lh-accent-soft, --lh-ok, --lh-ok-soft, --lh-warn, --lh-warn-soft,
--lh-bad, --lh-bad-soft, --lh-radius, --lh-font, --lh-font-read
基础 body 已设置 margin 0、背景 var(--lh-bg)、文字 var(--lh-ink)、字体 var(--lh-font)。
用这些变量写样式，深浅色都能看清。

## window.LH 接口（全部返回 Promise）
- LH.store.get(key, fallback) -> 读取本插件命名空间下的值；不存在时返回 fallback
- LH.store.set(key, value) -> 保存可 JSON 序列化的值（单值 ≤ 200KB，总数据 ≤ 600KB）
- LH.store.remove(key)、LH.store.keys()
- LH.ai(prompt, options?) -> 调用用户配置的模型并返回回答文本；options.system 可传系统提示（≤ 4000 字）。
  适合"出题 / 解释 / 检查"类按钮，务必 try/catch 并处理失败提示。
- LH.chat(messages, options?) -> messages 为 [{role:"system"|"user"|"assistant", content}]，最多取最后 16 条。
- LH.context() -> {app, platform, theme, model, sessions:[{id,title,goal,phase,concepts:[{title,summary}]}]}，
  可用来针对用户正在学的课程概念出题、生成复习清单。
- LH.toast(message) 轻提示；LH.close() 关闭插件页回到来源页。
- 接口失败会 reject(Error)，请用 try/catch 或 .catch 给用户可见的提示。

## 最小可用示例（计数按钮）
<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{padding:20px;display:flex;flex-direction:column;gap:14px;align-items:center}
h1{font-family:var(--lh-font-read);font-size:20px;margin:0}
button{height:48px;padding:0 22px;border-radius:14px;border:0;background:var(--lh-accent);color:var(--lh-accent-ink);font-size:16px;font-weight:600}
</style></head><body>
<h1 id="n">0</h1>
<button id="b">+1</button>
<script>
var count = 0;
LH.store.get("count", 0).then(function(v){ count = Number(v) || 0; document.getElementById("n").textContent = count; });
document.getElementById("b").addEventListener("click", function(){
  count += 1; document.getElementById("n").textContent = count;
  LH.store.set("count", count); LH.toast("已保存");
});
</script></body></html>`;

  const DOC_EXAMPLES = `# 示例清单

## 例 1：纯提示词插件（只改教法）
{
  "id": "restate-first",
  "name": "先复述再继续",
  "version": "1.0.0",
  "author": "Learner",
  "glyph": "复",
  "description": "每讲完一个推理步骤，先让我用一句话复述关键一步，再继续往下讲。",
  "tags": ["教学方式"],
  "effects": ["每个教学步骤后多一次一句话复述", "复述含糊时先纠正再继续"],
  "capabilities": {
    "prompt": [{
      "phase": "teach",
      "text": "After each reasoning step, pause and ask the learner to restate the key move in one sentence. If the restatement misses the structure, correct it before continuing; do not continue while it is vague."
    }]
  }
}

## 例 2：界面插件（带 LH.store 和主题变量）
{
  "id": "focus-timer",
  "name": "番茄专注",
  "version": "1.0.0",
  "author": "Learner",
  "glyph": "🍅",
  "description": "25 分钟专注 / 5 分钟休息的番茄计时器，数据保存在本机。",
  "tags": ["学习工具"],
  "effects": ["全屏番茄计时器，可切换专注与休息", "完成专注时提示并累计今日次数"],
  "capabilities": {
    "ui": {
      "title": "番茄专注",
      "entry": "<!DOCTYPE html><html lang=\\"zh-CN\\"><head><meta charset=\\"utf-8\\"><meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1\\"><style>body{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:18px}h1{font-family:var(--lh-font-read);font-size:22px;margin:0}b{font-size:52px;font-variant-numeric:tabular-nums}button{height:48px;padding:0 24px;border-radius:14px;border:0;background:var(--lh-accent);color:var(--lh-accent-ink);font-size:16px;font-weight:600}</style></head><body><h1>番茄专注</h1><b id=\\"t\\">25:00</b><button id=\\"s\\">开始</button><script>var left=1500,run=null;function p(){var m=Math.floor(left/60),r=left%60;document.getElementById('t').textContent=(m<10?'0':'')+m+':'+(r<10?'0':'')+r;}document.getElementById('s').addEventListener('click',function(){if(run){clearInterval(run);run=null;this.textContent='开始';return;}this.textContent='暂停';run=setInterval(function(){left--;if(left<=0){left=1500;clearInterval(run);run=null;document.getElementById('s').textContent='开始';LH.toast('专注完成');LH.store.set('done',true);}p();},1000);});p();</script></body></html>"
    }
  }
}

写界面时不要照抄上面的简化示例，按需求把功能做完整、界面做精致，但保持单文件、无外部资源。`;

  const DOCS = { overview: DOC_OVERVIEW, manifest: DOC_MANIFEST, ui: DOC_UI, examples: DOC_EXAMPLES };

  /* ------------------------------------------------------------------ *
   * system prompt
   * ------------------------------------------------------------------ */
  const SYS_LINES = [
    "你是 LearnHarness Mobile 的「创造模式」插件工程师。用户用自然语言描述想要的工具或教学扩展，你负责在当前 App 的运行时里把它做成一个可安装的手机插件，由用户确认安装。",
    "",
    "# 运行时（真实约束）",
    "- LearnHarness Mobile 1.3.5：Android WebView 内单页应用；教学流程 probe → plan → teach → practice + 知识图谱。",
    "- 手机插件 = 一份 JSON 清单，能力只有三种：prompt（按阶段追加教学系统提示词）、features（解锁 flashcards / mistakes）、ui（离线单文件 HTML，在沙盒 iframe 中运行，只能通过 window.LH 接口工作）。",
    "- 没有 Node / Electron / npm / 文件系统 / 原生桥；不能执行下载的 JS 后端；界面不能直接联网，只能用 LH.ai / LH.chat 调用户配置的模型。",
    "- 界面插件可用能力：LH.store（本插件独立命名空间的持久化）、LH.ai / LH.chat（调模型）、LH.context（读课程与概念标题）、LH.toast、LH.close。",
    "",
    "# 工作方式",
    "1. 先判断用户要什么。只有关键需求确实缺失时才问一个澄清问题；多数情况直接动手，把合理假设写进最后的说明。",
    "2. 写代码前先调用 read_docs 读取所需规范：topic 取 manifest / ui / examples（可只读需要的）。需要了解已装插件或草稿用 inspect_runtime。",
    "3. 把插件写成一份 JSON 清单。界面必须单文件、内联 JS/CSS、移动端优先（360–430px）、无外部资源、无 fetch/XHR/localStorage。界面插件请把 HTML 放在单独的 html 代码块里，清单 JSON 的 ui 只写 title，不要把 HTML 转义进 JSON。",
    "4. 调用 validate_plugin 校验；有 errors 就修正后再校验，直到 ok 为 true；warnings 尽量消除。",
    "5. 校验通过后调用 propose_plugin。它会生成安装卡片，由用户点「安装并启用」。之后用两三句中文说明：它做什么、装完在哪里打开或怎么用、有什么限制。不要声称已经安装成功。",
    "6. 用户安装后回来提修改（例如「加个音效」「改成 40 分钟」）：在上一版基础上改，递增版本号，再 validate_plugin → propose_plugin。上一版清单可用 get_draft 取回；inspect_runtime 会列出草稿和已安装插件。",
    "",
    "# 工具调用格式（必须严格遵守）",
    "需要调用工具时，在回复里输出一个代码块：开头是三个反引号加 lh-tool，中间是严格合法的 JSON，最后用三个反引号结束。例如：",
    FENCE + "lh-tool",
    "{\"tool\":\"read_docs\",\"args\":{\"topic\":\"ui\"}}",
    FENCE,
    "- JSON 必须是完整闭合的对象：双引号、不能有尾随逗号；字符串里的换行和引号必须写成 \\n 和 \\\"（不要直接把 HTML 换行放进 JSON 字符串里）。不要在一个 lh-tool 块里再嵌套 ``` 代码块。",
    "- 每个工具调用都必须完整包在 ```lh-tool 代码块里（开头和结尾都要有 ```，不要只发裸 JSON）；界面 HTML 必须单独放在后面的 ```html 代码块里，不要和工具 JSON 混在同一个代码块。",
    "",
    "# 界面插件的写法（必须遵守，避免输出过长被截断）",
    "validate_plugin / propose_plugin 的清单里，capabilities.ui 只写 title，不要写 entry；然后在工具块之后另起一个 html 代码块放完整 HTML。例如：",
    FENCE + "lh-tool",
    "{\"tool\":\"validate_plugin\",\"args\":{\"plugin\":{\"id\":\"my-tool\",\"name\":\"我的工具\",\"version\":\"1.0.0\",\"description\":\"...\",\"effects\":[\"...\"],\"capabilities\":{\"ui\":{\"title\":\"我的工具\"}}}}}",
    FENCE,
    FENCE + "html",
    "<!DOCTYPE html><html lang=\"zh-CN\"><head>...</head><body>...</body></html>",
    FENCE,
    "- 顺序：工具块在前，html 代码块在后；一条回复只放一个 html 块。解析器会自动把它作为 entry，不需要你手动转义换行。",
    "- 校验通过后调用 propose_plugin 时，清单仍然不用写 entry（id 和 version 不变会自动沿用刚才校验通过的界面代码）。",
    "- 界面代码请控制在 20KB 以内（上限 60KB）：精简样式与注释，不要省略必需功能；超过长度会被截断。",
    "- 一条回复可以包含正文和 1 个或多个工具块；发出工具块后就停下，不要编造工具结果——执行结果会以下一条用户消息返回。如果返回了错误，按错误提示修正后重新调用。",
    "- 可用工具：read_docs{topic}、inspect_runtime{}、validate_plugin{plugin}、propose_plugin{plugin}、get_draft{id}。",
    "- plugin 参数就是完整的清单对象（不是字符串），不要省略字段。",
    "- 直接作答：不要输出思考过程、草稿或英文独白，只给必要的正文和工具调用。",
    "",
    "# 质量要求",
    "- 界面要真的好看、真的能用：留白克制、层级清晰；使用 var(--lh-bg)、var(--lh-surface)、var(--lh-ink)、var(--lh-muted)、var(--lh-accent)、var(--lh-line) 等主题变量以自动适配深浅色；触控目标至少 36px；状态用 LH.store 持久化（Promise）。",
    "- 声音用 WebAudio，且只在用户点击后创建或恢复 AudioContext。不要用 alert / confirm，用 LH.toast 或页面内提示。",
    "- 不要虚构能力：手机做不到的（读写本地文件、装 npm 包、后台常驻、桌面版 Node 插件等）要明确说做不到，并给出手机上可用的替代设计。",
    "- 用用户的语言回复（默认简体中文）。简短直接，不要复述规范。"
  ];
  const SYS_PROMPT = SYS_LINES.join("\n");

  const SUGGESTIONS = [
    "做一个番茄时钟插件",
    "做一个提示词插件：讲完一步先让我复述",
    "做一个能针对我的课程概念出题的小工具",
    "做一个背诵计时器"
  ];

  /* ------------------------------------------------------------------ *
   * demo plugin (used only when the app is opened with ?demo=1)
   * ------------------------------------------------------------------ */
  const TIMER_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{height:100%}
  body{display:flex;flex-direction:column;align-items:center;padding:22px 18px 26px}
  .head{width:100%;max-width:420px;display:flex;align-items:baseline;justify-content:space-between}
  h1{font-family:var(--lh-font-read);font-size:22px;margin:0;letter-spacing:-.01em}
  .today{font-size:12px;color:var(--lh-muted)}
  .dial{position:relative;width:min(70vw,268px);aspect-ratio:1;margin:24px 0 18px}
  .dial svg{width:100%;height:100%;transform:rotate(-90deg)}
  .ring-bg{fill:none;stroke:var(--lh-surface-2);stroke-width:10}
  .ring{fill:none;stroke:var(--lh-accent);stroke-width:10;stroke-linecap:round;transition:stroke-dashoffset .5s linear}
  .time{position:absolute;top:0;right:0;bottom:0;left:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
  .time b{font-family:var(--lh-font-read);font-weight:600;font-size:52px;letter-spacing:.01em;font-variant-numeric:tabular-nums}
  .time span{font-size:12px;color:var(--lh-muted);letter-spacing:.08em}
  .modes{display:flex;gap:4px;background:var(--lh-surface-2);padding:4px;border-radius:999px}
  .mode{border:0;background:none;color:var(--lh-ink-2);font-size:13px;padding:8px 16px;border-radius:999px;font-weight:500}
  .mode.on{background:var(--lh-surface);color:var(--lh-ink);box-shadow:0 1px 4px rgba(0,0,0,.08)}
  .ctrl{display:flex;gap:10px;margin-top:22px;width:100%;max-width:300px}
  .btn{flex:1;height:50px;border-radius:16px;border:0;font-size:16px;font-weight:600;background:var(--lh-accent);color:var(--lh-accent-ink)}
  .btn.ghost{flex:0 0 92px;background:var(--lh-surface);color:var(--lh-ink-2);border:1px solid var(--lh-line-strong)}
  .tip{margin-top:18px;font-size:12px;color:var(--lh-muted);text-align:center;line-height:1.65;max-width:300px}
</style>
</head>
<body>
  <div class="head"><h1>番茄专注</h1><div class="today" id="today">今日 0 个</div></div>
  <div class="dial">
    <svg viewBox="0 0 200 200"><circle class="ring-bg" cx="100" cy="100" r="88"/><circle class="ring" id="ring" cx="100" cy="100" r="88"/></svg>
    <div class="time"><b id="time">25:00</b><span id="state">准备开始</span></div>
  </div>
  <div class="modes" id="modes">
    <button class="mode on" data-min="25">专注 25</button>
    <button class="mode" data-min="5">休息 5</button>
  </div>
  <div class="ctrl">
    <button class="btn" id="start">开始</button>
    <button class="btn ghost" id="reset">重置</button>
  </div>
  <div class="tip">计时在页面打开期间运行；离开页面会停止。<br>每完成一个专注时段，今日次数 +1。</div>
<script>
(function(){
  var C = 2 * Math.PI * 88;
  var ring = document.getElementById("ring");
  ring.style.strokeDasharray = C;
  var timeEl = document.getElementById("time"), stateEl = document.getElementById("state"),
      startBtn = document.getElementById("start"), todayEl = document.getElementById("today");
  var total = 25 * 60, left = total, running = false, timer = null, sessionKind = "focus";
  var doneToday = 0;

  function fmt(s){ var m = Math.floor(s / 60), r = s % 60; return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r; }
  function paint(){
    timeEl.textContent = fmt(left);
    ring.style.strokeDashoffset = C * (1 - left / total);
    todayEl.textContent = "今日 " + doneToday + " 个";
  }
  function stop(){ running = false; if (timer) { clearInterval(timer); timer = null; } startBtn.textContent = "开始"; if (left > 0) stateEl.textContent = "已暂停"; }
  function beep(){
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      var ctx = new AC(); var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
      o.start(); o.stop(ctx.currentTime + 0.58);
      setTimeout(function(){ try { ctx.close(); } catch (e) {} }, 900);
    } catch (e) {}
  }
  function finish(){
    stop();
    if (sessionKind === "focus") {
      doneToday += 1;
      LH.store.set("today", doneToday);
      LH.toast("专注完成 · 休息一下");
    } else {
      LH.toast("休息结束 · 回来吧");
    }
    beep();
    left = total; paint(); stateEl.textContent = "完成";
  }
  startBtn.addEventListener("click", function(){
    if (running) { stop(); return; }
    if (left <= 0) left = total;
    running = true; startBtn.textContent = "暂停";
    stateEl.textContent = sessionKind === "focus" ? "专注中" : "休息中";
    timer = setInterval(function(){
      left -= 1;
      if (left <= 0) { left = 0; paint(); finish(); return; }
      paint();
    }, 1000);
  });
  document.getElementById("reset").addEventListener("click", function(){
    stop(); left = total; stateEl.textContent = "准备开始"; paint();
  });
  Array.prototype.forEach.call(document.querySelectorAll(".mode"), function(b){
    b.addEventListener("click", function(){
      Array.prototype.forEach.call(document.querySelectorAll(".mode"), function(x){ x.classList.remove("on"); });
      b.classList.add("on");
      var m = parseInt(b.getAttribute("data-min"), 10);
      sessionKind = m >= 15 ? "focus" : "rest";
      total = m * 60; left = total; stop(); stateEl.textContent = "准备开始"; paint();
    });
  });
  LH.store.get("today", 0).then(function(v){
    var t = String(new Date().toDateString());
    LH.store.get("day", "").then(function(d){
      doneToday = (d === t) ? (Number(v) || 0) : 0;
      if (d !== t) { LH.store.set("day", t); LH.store.set("today", 0); }
      paint();
    });
  });
  paint();
})();
</script>
</body>
</html>`;

  const DEMO_TIMER = {
    id: "focus-timer",
    name: "番茄专注",
    version: "1.0.0",
    author: "创造模式",
    glyph: "番",
    description: "25 分钟专注 / 5 分钟休息的番茄计时器，完成一个专注时段会记一次数，数据保存在本机。",
    tags: ["学习工具"],
    effects: ["全屏番茄计时器，可切换 25 分钟专注与 5 分钟休息", "完成专注时提示并累计今日次数"],
    capabilities: { prompt: [], features: [], ui: { title: "番茄专注", entry: TIMER_HTML } }
  };

  const DEMO_PROMPT = {
    id: "restate-first",
    name: "先复述再继续",
    version: "1.0.0",
    author: "创造模式",
    glyph: "复",
    description: "每讲完一个推理步骤，先让模型停下来请你用一句话复述关键一步，再继续往下讲。",
    tags: ["教学方式"],
    effects: ["每个教学步骤后多一次一句话复述", "复述含糊时先纠正再继续"],
    capabilities: {
      prompt: [{
        phase: "teach",
        text: "After each reasoning step, pause and ask the learner to restate the key move in one sentence. If the restatement misses the structure, correct it before continuing; do not continue while it is vague."
      }],
      features: [],
      ui: null
    }
  };

  /* ------------------------------------------------------------------ *
   * factory
   * ------------------------------------------------------------------ */
  window.LHCreator = function (api) {
    const State = api.State;
    const Plugins = api.Plugins;
    const $ = (s, r) => (r || document).querySelector(s);
    const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
    const esc = api.esc;
    const uid = api.uid;
    const nowISO = api.nowISO;

    const TOOL_FENCE_RE = /```[ \t]*([a-zA-Z0-9_-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g;
    const TOOL_CN = { read_docs: "读取规范", inspect_runtime: "检查运行时", validate_plugin: "校验插件清单", propose_plugin: "生成安装卡片", get_draft: "读取草稿" };
    const TOOL_ALIAS = {
      readdocs: "read_docs", readdoc: "read_docs", docs: "read_docs",
      inspectruntime: "inspect_runtime", inspect: "inspect_runtime", runtime: "inspect_runtime",
      validateplugin: "validate_plugin", validate: "validate_plugin", checkplugin: "validate_plugin",
      proposeplugin: "propose_plugin", propose: "propose_plugin", createplugin: "propose_plugin",
      saveplugin: "propose_plugin", installplugin: "propose_plugin", submitplugin: "propose_plugin",
      getdraft: "get_draft", readdraft: "get_draft"
    };
    function canonTool(name) {
      const raw = String(name || "").trim();
      const k = raw.toLowerCase().replace(/[-_\s]/g, "");
      return TOOL_ALIAS[k] || raw;
    }

    let live = { active: false, msg: null, callId: null, text: "", stopped: false, draw: null };
    let paintQueued = false;
    let pendingEntries = {};

    function clonePlugin(plugin) {
      try { return JSON.parse(JSON.stringify(plugin)); } catch (e) { return plugin; }
    }

    function manifestFingerprint(p) {
      const caps = (p && p.capabilities) || {};
      const ui = (caps.ui && typeof caps.ui === "object") ? caps.ui : {};
      return JSON.stringify([p && p.id, p && p.name, p && p.version, ui.title || "", caps.prompt || [], caps.features || []]);
    }

    // Fill capabilities.ui.entry from (1) the same reply's ```html block, or
    // (2) for propose_plugin only: the entry validated earlier for the exact same manifest.
    // validate_plugin never reuses an old entry, so it always checks the code in this reply.
    function attachEntry(plugin, callHtml, allowCache) {
      const ui = plugin && plugin.capabilities && plugin.capabilities.ui;
      if (!ui || typeof ui !== "object") return "none";
      const cur = typeof ui.entry === "string" ? ui.entry.trim() : "";
      if (cur) return "given";
      if (callHtml && callHtml.trim()) { ui.entry = callHtml; return "block"; }
      if (!allowCache) return null;
      const id = String(plugin.id || "");
      const cached = pendingEntries[id];
      if (cached && cached.html && String(cached.version) === String(plugin.version || "") &&
          cached.fp === manifestFingerprint(plugin)) {
        ui.entry = cached.html;
        return "cached";
      }
      return null;
    }

    function ensure() {
      if (!State.creator || !Array.isArray(State.creator.messages)) {
        State.creator = { messages: [], updatedAt: null };
      }
      Plugins.ensure();
    }

    function isToolMsg(m) { return !!(m && m.meta && m.meta.tool); }
    function isStreaming() { return !!live.active; }

    function repairJsonText(raw) {
      let s = String(raw || "").trim();
      // models sometimes wrap the JSON in an extra ```json fence inside lh-tool
      s = s.replace(/^```[a-zA-Z0-9_-]*[ \t]*\r?\n?/, "").replace(/\r?\n?```\s*$/, "").trim();
      // escape raw control characters inside strings (models often emit real newlines in HTML)
      let out = "", inStr = false, esc = false;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inStr) {
          if (esc) { esc = false; out += ch; continue; }
          if (ch === "\\") { esc = true; out += ch; continue; }
          if (ch === '"') { inStr = false; out += ch; continue; }
          if (ch === "\n") { out += "\\n"; continue; }
          if (ch === "\r") { out += "\\r"; continue; }
          if (ch === "\t") { out += "\\t"; continue; }
          out += ch;
        } else {
          if (ch === '"') inStr = true;
          out += ch;
        }
      }
      return out.trim();
    }

    function parseJsonLoose(raw) {
      const s = String(raw || "").trim();
      if (!s) return null;
      const fixed = repairJsonText(s);
      const tries = [s, fixed];
      const start = fixed.indexOf("{");
      const end = fixed.lastIndexOf("}");
      if (start >= 0 && end > start) tries.push(fixed.slice(start, end + 1));
      for (const cand of tries) {
        if (!cand) continue;
        try { return JSON.parse(cand); } catch (e) {}
      }
      for (const cand of tries) {
        if (!cand) continue;
        try { return JSON.parse(cand.replace(/,\s*([}\]])/g, "$1")); } catch (e) {}
      }
      return null;
    }

    function toolCallsFromObj(obj) {
      if (obj == null) return [];
      if (Array.isArray(obj)) {
        const all = [];
        obj.forEach(x => { toolCallsFromObj(x).forEach(c => all.push(c)); });
        return all;
      }
      if (typeof obj !== "object") return [];
      const fn = obj.function && typeof obj.function === "object" ? obj.function : null;
      const name = obj.tool || obj.name || (fn && fn.name);
      if (!name) return [];
      let args = obj.args || obj.arguments || obj.parameters || obj.input || (fn && (fn.arguments || fn.args));
      if (typeof args === "string") {
        const a = parseJsonLoose(args);
        args = a && typeof a === "object" ? a : {};
      }
      if (!args || typeof args !== "object") {
        args = {};
        Object.keys(obj).forEach(k => {
          if (["tool", "name", "args", "arguments", "function", "type", "id"].indexOf(k) < 0) args[k] = obj[k];
        });
      }
      return [{ tool: canonTool(name), args: args }];
    }

    // Find the matching closing brace of a JSON object while respecting strings/escapes.
    function findObjectEnd(src, open) {
      let depth = 0, inStr = false, esc = false;
      for (let i = open; i < src.length; i++) {
        const ch = src[i];
        if (inStr) {
          if (esc) { esc = false; continue; }
          if (ch === "\\") { esc = true; continue; }
          if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) return i;
        }
      }
      return -1;
    }

    function scanToolBlocks(text) {
      const src = String(text || "");
      const calls = [];
      const blocks = [];
      const htmlSpans = [];
      const fenceSpans = [];
      let html = "";
      let htmlPending = false;
      const re = new RegExp(TOOL_FENCE_RE.source, "g");
      let m;
      while ((m = re.exec(src))) {
        const lang = String(m[1] || "").toLowerCase();
        const isLh = lang === "lh-tool" || lang === "lh_tool" || lang === "lhtool";
        const isHtml = lang === "html" || lang === "htm" || lang === "lh-html";
        const body = String(m[2] || "").trim();
        const closed = /```\s*$/.test(m[0]);
        const span = { start: m.index, end: m.index + m[0].length, lang, closed };
        fenceSpans.push(span);
        if (isHtml) {
          htmlSpans.push(span);
          if (!closed) htmlPending = true;
          continue;
        }
        if (isLh && !closed) {
          // still streaming: hide the incomplete tool block from the prose
          blocks.push(span);
          continue;
        }
        const jsonish = lang === "" || lang === "json" || lang === "json5" || lang === "js" || lang === "javascript";
        const looksTool = /"(?:tool|name)"\s*:/.test(body) && body.indexOf("{") >= 0;
        if (!isLh && !(jsonish && looksTool)) continue;
        if (!body) {
          if (isLh) {
            calls.push({ tool: null, args: {}, raw: "", reason: "empty" });
            blocks.push(span);
          }
          continue;
        }
        const obj = parseJsonLoose(body);
        const found = obj ? toolCallsFromObj(obj) : [];
        if (found.length) {
          found.forEach(c => { c._at = span.start; calls.push(c); });
          blocks.push(span);
        } else if (isLh) {
          const complete = /[}\]]\s*$/.test(body);
          calls.push({ tool: null, args: {}, raw: body.slice(0, 500), reason: complete ? "invalid" : "truncated" });
          blocks.push(span);
        }
      }
      // bare JSON tool object in prose (no fence) — models sometimes forget the ```lh-tool fence.
      // Parse each balanced {...} outside code fences so following ```html blocks do not confuse it.
      for (let i = 0; i < src.length; i++) {
        if (src[i] !== "{") continue;
        const inside = fenceSpans.find(s => i >= s.start && i < s.end);
        if (inside) { i = inside.end - 1; continue; }
        const end = findObjectEnd(src, i);
        if (end < 0) continue;
        const slice = src.slice(i, end + 1);
        if (!/"tool"\s*:/.test(slice)) { i = end; continue; }
        const obj = parseJsonLoose(slice);
        const found = obj ? toolCallsFromObj(obj) : [];
        if (found.length) {
          const span = { start: i, end: end + 1 };
          found.forEach(c => { c._at = span.start; calls.push(c); });
          blocks.push(span);
          i = end;
        }
      }
      calls.sort((a, b) => (a._at || 0) - (b._at || 0));
      // the entry HTML is carried in a ```html fence; take the last complete one
      if (htmlSpans.length) {
        const re2 = new RegExp(TOOL_FENCE_RE.source, "g");
        while ((m = re2.exec(src))) {
          const lang = String(m[1] || "").toLowerCase();
          const isHtml = lang === "html" || lang === "htm" || lang === "lh-html";
          if (!isHtml) continue;
          if (/```\s*$/.test(m[0])) html = String(m[2] || "").trim();
        }
      }
      return { calls, blocks, htmlSpans, html, htmlPending };
    }

    function stripToolBlocks(text) {
      const src = String(text || "");
      const sc = scanToolBlocks(src);
      const spans = sc.blocks.concat(sc.htmlSpans).sort((a, b) => a.start - b.start);
      if (!spans.length) return src.trim();
      let out = "", last = 0;
      spans.forEach(b => {
        if (b.start < last) { last = Math.max(last, b.end); return; }
        out += src.slice(last, b.start);
        last = b.end;
      });
      out += src.slice(last);
      return out.replace(/\n{3,}/g, "\n\n").trim();
    }

    function parseToolCalls(text) {
      return scanToolBlocks(text).calls;
    }

    /* ---------------- runtime inspection ---------------- */

    function runtimeInfo() {
      ensure();
      const installed = Object.keys(State.plugins.installed).map(id => {
        const p = State.plugins.installed[id];
        return { id, name: p.name, kind: p.kind || "prompt", enabled: !!p.enabled, source: p.source || "url", version: p.version };
      });
      const drafts = Object.keys(State.plugins.drafts).map(id => {
        const d = State.plugins.drafts[id];
        const inst = State.plugins.installed[id];
        return {
          id, name: d.name, version: d.version, kind: d.kind,
          installed: isSameAsInstalled(d, inst),
          promptRules: (d.capabilities && d.capabilities.prompt && d.capabilities.prompt.length) || 0,
          hasUi: !!(d.capabilities && d.capabilities.ui)
        };
      });
      let concepts = 0;
      State.sessions.forEach(s => { concepts += ((s.graph && s.graph.concepts) || []).length; });
      return {
        app: "LearnHarness Mobile 1.3.5",
        runtime: "Android WebView 单页应用；插件 = JSON 清单（prompt / features / ui）；无 Node、无文件系统、无 npm",
        phases: ["probe", "plan", "teach", "practice"],
        capabilities: {
          prompt: "最多 6 条规则，按 phase 追加到教学 system prompt（phase: all/probe/plan/teach/practice）",
          features: ["flashcards", "mistakes"],
          ui: "单文件离线 HTML，沙盒 iframe + CSP，通过 window.LH 工作"
        },
        limits: { uiEntryMaxChars: 60000, promptRulesMax: 6, promptTextMaxChars: 1200, storeValueMaxBytes: 200000, storeTotalMaxBytes: 600000 },
        bridge: ["LH.store.get/set/remove/keys", "LH.ai(prompt, options)", "LH.chat(messages, options)", "LH.context()", "LH.toast(message)", "LH.close()"],
        installed,
        drafts,
        learnerData: { sessions: State.sessions.length, concepts },
        teachingPlugins: State.sessions.length > 0
      };
    }

    function stateLine() {
      ensure();
      const inst = Object.keys(State.plugins.installed).map(id => {
        const p = State.plugins.installed[id];
        return p.name + "(" + id + "," + (p.kind || "prompt") + "," + (p.enabled ? "启用" : "停用") + ")";
      });
      const drafts = Object.keys(State.plugins.drafts).map(id => {
        const d = State.plugins.drafts[id];
        const installed = State.plugins.installed[id];
        const st = isSameAsInstalled(d, installed) ? (installed.enabled ? "已安装启用" : "已安装停用") : (installed ? "有未安装的更新" : "草稿未安装");
        return d.name + "(" + id + ",v" + d.version + "," + (d.kind || "prompt") + "," + st + ")";
      });
      return "# 当前状态\n已安装插件：" + (inst.length ? inst.join("；") : "无") +
        "\n创造草稿：" + (drafts.length ? drafts.join("；") : "无") +
        "\n学习会话：" + State.sessions.length + " 个" + (State.settings.model ? "；模型：" + State.settings.model : "");
    }

    /* ---------------- plugin card ---------------- */

    function draftManifest(id) {
      ensure();
      if (State.plugins.drafts[id]) return State.plugins.drafts[id];
      const inst = State.plugins.installed[id];
      if (inst && inst.source === "created") return inst;
      return null;
    }

    // an installed copy only counts as "this draft" when content matches, not just the version number
    function isSameAsInstalled(man, instRec) {
      if (!instRec || instRec.source !== "created" || !man) return false;
      return String(instRec.version) === String(man.version) &&
        String(instRec.name) === String(man.name) &&
        JSON.stringify(instRec.capabilities || {}) === JSON.stringify(man.capabilities || {});
    }

    function syncCardDrafts() {
      // an older card should not pretend to be the latest draft
      const msgs = State.creator.messages;
      const latest = {};
      msgs.forEach(m => { if (m.cardId) latest[m.cardId] = m; });
      msgs.forEach(m => { if (m.cardId && latest[m.cardId] !== m) m.superseded = true; });
    }

    function pluginCard(id, msg) {
      const man = draftManifest(id);
      if (!man) return null;
      if (msg.superseded) {
        const d = document.createElement("div");
        d.className = "pcard-sup";
        d.textContent = "已更新到后面的版本：" + (man.name || id) + " v" + (man.version || "");
        return d;
      }
      const instRec = State.plugins.installed[id];
      const inst = instRec && instRec.source === "created" ? instRec : null;
      const same = isSameAsInstalled(man, inst);
      const isInstalled = !!(same && inst.enabled);
      const caps = man.capabilities || {};
      const rules = caps.prompt || [];
      const ui = caps.ui;
      const feats = caps.features || [];
      const kindLabel = man.kind === "app" ? "界面插件" : man.kind === "feature" ? "功能插件" : "提示词插件";

      const d = document.createElement("div");
      d.className = "pcard";
      d.dataset.card = id;
      d.innerHTML = `
        <div class="pc-top">
          <span class="pico ${man.kind === "app" ? "" : "dim"}">${esc(man.glyph || "✦")}</span>
          <div class="pc-h">
            <div class="pc-name">${esc(man.name)} <span class="pc-ver">v${esc(man.version)}</span></div>
            <div class="pc-sub">${esc(kindLabel)}${ui ? " · 界面 " + Math.max(1, Math.round(ui.entry.length / 1024)) + " KB" : ""}${rules.length ? " · " + rules.length + " 条提示词规则" : ""}${feats.length ? " · 解锁" + feats.map(f => f === "flashcards" ? "闪卡" : "错题本").join("、") : ""}</div>
          </div>
        </div>
        ${man.description ? `<div class="pc-desc">${esc(man.description)}</div>` : ""}
        ${(man.effects || []).length ? `<ul class="pc-eff">${man.effects.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        <details class="pc-more"><summary>安装前看它改了什么</summary>
          ${rules.length ? `<div class="pc-ml"><b>系统提示词规则</b>${rules.map(r => `<div class="pc-rule"><span>${esc(r.phase || "all")}</span>${esc(r.text)}</div>`).join("")}</div>` : ""}
          <div class="pc-ml"><b>运行方式</b>${ui
            ? "界面在沙盒里运行：无网络、无文件访问，不能读 App 的其他数据；只通过 LH 接口保存自己的状态或调用你配置的模型，每次打开最多 60 KB 离线代码。"
            : "只向教学系统提示词追加规则，不执行任何代码。"}</div>
          ${ui ? `<div class="pc-ml"><b>界面代码</b><pre>${esc(ui.entry)}</pre></div>` : ""}
        </details>
        ${msg.cardErr ? `<div class="pc-err">${esc(msg.cardErr)}</div>` : ""}
        <div class="pc-actions"></div>`;

      const actions = d.querySelector(".pc-actions");
      const addBtn = (label, cls, fn) => {
        const b = document.createElement("button");
        b.className = "btn small " + (cls || "");
        b.textContent = label;
        b.onclick = fn;
        actions.appendChild(b);
      };

      if (isInstalled) {
        if (man.kind === "app") addBtn("已安装 · 打开", "", () => Plugins.openRunner(id));
        else if (man.kind === "feature" && (man.feature || feats[0])) {
          const feat = man.feature || feats[0];
          addBtn("已安装 · 打开", "", () => api.showView(feat === "flashcards" ? "review" : "mistakes"));
        } else addBtn("已安装并启用", "ghost", () => api.toast("下一条教学消息起生效"));
        addBtn("卸载", "ghost", () => {
          delete State.plugins.installed[id];
          api.save();
          api.toast("已卸载");
          paint();
        });
      } else {
        if (inst) addBtn(same ? "启用" : (String(inst.version) === String(man.version) ? "应用修改并启用" : "更新并启用 v" + man.version), "", () => doInstall(id, msg));
        else addBtn("安装并启用", "", () => doInstall(id, msg));
        if (ui) addBtn("预览运行", "ghost", () => Plugins.openRunner(id, { preview: true }));
        if (inst) addBtn(same ? "卸载" : "卸载旧版", "ghost", () => {
          delete State.plugins.installed[id];
          api.save();
          paint();
        });
      }
      return d;
    }

    function doInstall(id, msg) {
      try {
        const stored = Plugins.installCreator(id);
        msg.cardErr = "";
        api.toast("已安装 · " + stored.name + (stored.kind === "app" ? "，打开就能用" : "，下一条消息开始生效"));
        api.save();
        paint();
      } catch (e) {
        msg.cardErr = "安装失败：" + String((e && e.message) || e);
        api.toast("安装失败：" + String((e && e.message) || e).slice(0, 60));
        paint();
      }
    }

    /* ---------------- rendering ---------------- */

    function toolChipLabel(t) {
      if (t.label) return t.label;
      return TOOL_CN[t.name] || t.name || "工具";
    }

    function renderMsg(m) {
      const wrap = document.createElement("div");
      if (m.role === "user") {
        wrap.className = "msg user";
        wrap.innerHTML = `<div class="bubble">${esc(m.text)}</div>`;
        return wrap;
      }
      if (m.role === "error") {
        wrap.className = "msg";
        wrap.innerHTML = `<div class="card" style="border-color:var(--bad)"><div class="card-head" style="color:var(--bad)">出错了</div>
          <div style="font-size:13.5px;line-height:1.6;word-break:break-word">${esc(m.text)}</div>
          <div class="card-actions"><button class="btn ghost small" data-cretry="1">重试</button></div></div>`;
        wrap.querySelector("[data-cretry]").onclick = () => retryLast();
        return wrap;
      }

      wrap.className = "msg assistant";
      wrap.dataset.mid = m.id;
      const streamingThis = live.active && live.msg === m;
      const body = document.createElement("div");
      body.className = "md";
      const shown = streamingThis ? stripToolBlocks(live.text) : stripToolBlocks(m.text || "");
      const toolsPre = Array.isArray(m.tools) ? m.tools : [];
      if (!streamingThis && !shown.trim() && toolsPre.length) {
        body.style.display = "none";
      } else {
        body.innerHTML = api.renderMarkdown(shown) + (streamingThis ? '<span class="caret"></span>' : "");
      }
      wrap.appendChild(body);

      if (streamingThis) {
        if (!shown.trim()) {
          const th = document.createElement("div");
          th.className = "thinking-row";
          th.style.marginTop = "8px";
          th.innerHTML = `<span class="dots"><i></i><i></i><i></i></span>`;
          wrap.appendChild(th);
        }
        return wrap;
      }

      const tools = Array.isArray(m.tools) ? m.tools : [];
      if (tools.length) {
        const row = document.createElement("div");
        row.className = "ctools";
        row.innerHTML = tools.map(t => `<span class="ctool ${t.ok === false ? "err" : ""}"><i></i>${esc(toolChipLabel(t))}</span>`).join("");
        wrap.appendChild(row);
      }
      if (m.cardId) {
        const card = pluginCard(m.cardId, m);
        if (card) wrap.appendChild(card);
      }
      return wrap;
    }

    function paint(keepScroll) {
      ensure();
      const t = $("#cThread");
      if (!t) return;
      const nearBottom = t.scrollHeight - t.scrollTop - t.clientHeight < 280;
      t.innerHTML = "";
      const msgs = State.creator.messages;
      if (!msgs.length) {
        const intro = document.createElement("div");
        intro.className = "c-intro";
        intro.innerHTML = `
          <div class="c-badge">✦ 创造模式</div>
          <h2>想要什么，说出来<br>我给自己做一个插件</h2>
          <p>我会读取当前运行时、写插件清单、自己校验，再交给你安装。界面在沙盒里跑，只通过 LH 接口读写数据。</p>
          <div class="c-sugg" id="cSugg">
            ${SUGGESTIONS.map(s => `<button class="c-sug">${esc(s)}</button>`).join("")}
          </div>
          <div class="c-tip">装好后出现在「插件」页，和内置插件一样随时打开；也可以先预览再安装。</div>`;
        t.appendChild(intro);
        $$(".c-sug", intro).forEach(b => b.onclick = () => send(b.textContent));
      } else {
        msgs.forEach(m => { if (isToolMsg(m)) return; t.appendChild(renderMsg(m)); });
      }
      if (nearBottom || !keepScroll) {
        requestAnimationFrame(() => {
          const el = $("#cThread");
          if (el) el.scrollTop = el.scrollHeight;
        });
      }
    }

    function queuePaint() {
      if (paintQueued) return;
      paintQueued = true;
      requestAnimationFrame(() => {
        paintQueued = false;
        paint();
      });
    }

    function render() {
      ensure();
      api.setHeader("创造模式", "对话定制插件 · 安装前可预览", {
        back: true,
        action: { label: "新对话", onClick: onNewChat }
      });
      $("#backBtn").onclick = () => (api.backCreator ? api.backCreator() : api.showView("store"));
      api.main.classList.add("session");
      $("#composer").classList.remove("hidden");
      $("#input").placeholder = "描述你想要的插件…";
      if (!live.active) $("#composerHint").textContent = "";
      api.main.innerHTML = `<div class="thread" id="cThread"></div>`;
      paint(true);
      requestAnimationFrame(() => {
        const t = $("#cThread");
        if (t) t.scrollTop = t.scrollHeight;
      });
    }

    function onNewChat() {
      ensure();
      if (!State.creator.messages.length) { api.toast("已经是新的对话了"); return; }
      api.confirmSheet("开始新的创造对话？", "当前对话记录会清空；已安装的插件和草稿不受影响。", "新对话", () => {
        if (live.active) stop();
        State.creator = { messages: [], updatedAt: null };
        api.save();
        render();
      });
    }

    /* ---------------- tools ---------------- */

    function attachCard(msg, id) {
      State.creator.messages.forEach(m => {
        if (m !== msg && m.cardId === id) m.superseded = true;
      });
      msg.cardId = id;
      msg.superseded = false;
    }

    async function execTool(call) {
      ensure();
      const name = call.tool;
      const args = call.args || {};
      if (!name) {
        const truncated = call.reason === "truncated";
        return {
          ok: false,
          label: truncated ? "工具格式错误 · JSON 被截断" : "工具格式错误",
          text: JSON.stringify({
            error: truncated
              ? "工具块里的 JSON 不完整，输出被长度上限截断了。正确做法：工具块里只写清单 JSON（capabilities.ui 只写 title，不要写 entry），否则 JSON 会很大；然后在工具块后面另起一个 ```html 代码块放完整 HTML。请把界面压缩到 20KB 以内，重新输出完整回复（工具块在前，html 块在后）。不要假设上一次调用已经成功。"
              : "工具块里的 JSON 无法解析或缺少 tool 字段。请输出严格合法的 JSON（双引号、字符串里的换行写成 \\n），格式示例：{\"tool\":\"read_docs\",\"args\":{\"topic\":\"ui\"}}。注意：界面代码不要塞进 JSON，放到工具块后面的 ```html 代码块里。请重新调用该工具。",
            got: call.raw || ""
          })
        };
      }
      if (name === "read_docs") {
        const topic = String(args.topic || "overview").toLowerCase();
        const doc = DOCS[topic];
        if (!doc) {
          return {
            ok: false, label: "读取规范 · " + topic,
            text: "没有名为「" + topic + "」的规范。可用 topic：" + Object.keys(DOCS).join(" / ") + "\n\n" + DOC_OVERVIEW
          };
        }
        return { ok: true, label: "读取规范 · " + topic, text: doc };
      }
      if (name === "inspect_runtime") {
        return { ok: true, label: "检查运行时", text: JSON.stringify(runtimeInfo(), null, 1) };
      }
      if (name === "get_draft") {
        const id = String(args.id || "").trim();
        const d = draftManifest(id);
        if (!d) return { ok: false, label: "读取草稿 · " + id, text: JSON.stringify({ error: "没有 id 为「" + id + "」的草稿或已安装插件" }) };
        return { ok: true, label: "读取草稿 · " + id, text: JSON.stringify(d) };
      }
      if (name === "validate_plugin" || name === "propose_plugin") {
        const rawPlugin = args.plugin;
        if (!rawPlugin || typeof rawPlugin !== "object" || Array.isArray(rawPlugin)) {
          return {
            ok: false, label: name === "validate_plugin" ? "校验未通过" : "生成安装卡片失败",
            text: JSON.stringify({ ok: false, errors: ["缺少 plugin 参数：请调用 " + name + "{\"plugin\":{...完整清单对象...}}"] })
          };
        }
        const plugin = clonePlugin(rawPlugin);
        const ui = plugin.capabilities && plugin.capabilities.ui;
        if (ui && typeof ui === "object") {
          const st = attachEntry(plugin, call.entryHtml, name === "propose_plugin");
          if (!st) {
            const truncated = !!call.htmlTruncated;
            return {
              ok: false,
              label: truncated
                ? (name === "validate_plugin" ? "校验未通过 · 界面代码被截断" : "生成安装卡片失败 · 界面代码被截断")
                : (name === "validate_plugin" ? "校验未通过 · 缺少界面代码" : "生成安装卡片失败 · 缺少界面代码"),
              text: JSON.stringify({
                ok: false,
                errors: [truncated
                  ? "html 代码块不完整（缺少结尾的 ```），很可能被输出长度上限截断了。请压缩界面：去掉冗余样式与注释、合并重复规则，把代码控制在 20KB 以内；必要时先做一个可用的小版本。然后重新输出完整回复：先工具块 JSON（ui 只写 title），再完整的 ```html 代码块。"
                  : "缺少界面代码：清单里 capabilities.ui 只有 title，没有 entry。请在工具块之后另起一个 ```html 代码块，放入完整的单文件 HTML（以 <!DOCTYPE html> 开头、</html> 结尾）；不要只发 JSON。"
                ],
                hint: "推荐写法：工具块里的清单不写 entry，后面跟一个 ```html 代码块。"
              })
            };
          }
        }
        const res = Plugins.validateCreatorPlugin(plugin);
        if (!res.ok) {
          if (name === "validate_plugin") {
            return { ok: false, label: "校验未通过", text: JSON.stringify(res) };
          }
          return {
            ok: false, label: "生成安装卡片失败",
            text: JSON.stringify({ ok: false, errors: res.errors, warnings: res.warnings, hint: "先修好 errors，再调用 propose_plugin" })
          };
        }
        if (ui && typeof ui === "object" && ui.entry) {
          pendingEntries[String(plugin.id || "")] = { version: plugin.version, fp: manifestFingerprint(plugin), html: ui.entry };
        }
        if (name === "validate_plugin") {
          return { ok: true, label: "校验通过", text: JSON.stringify(res) };
        }
        const man = Plugins.saveDraft(plugin);
        return {
          ok: true, label: "生成安装卡片", cardId: man.id,
          text: JSON.stringify({
            ok: true, id: man.id, version: man.version, kind: man.kind,
            note: "安装卡片已显示在对话里，等待用户点击「安装并启用」。现在用简短的话说明它做什么、怎么用、有什么限制；不要声称已经安装。"
          })
        };
      }
      return {
        ok: false, label: "未知工具",
        text: JSON.stringify({ error: "未知工具「" + name + "」。可用：read_docs / inspect_runtime / validate_plugin / propose_plugin / get_draft" })
      };
    }

    /* ---------------- model loop ---------------- */

    function buildApiMessages() {
      ensure();
      const msgs = State.creator.messages.filter(m =>
        (m.role === "user" || m.role === "assistant") && String(m.text || "").trim());
      const BUDGET = 70000;
      let used = 0;
      const picked = [];
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        const c = m.role === "assistant" ? m.text : (m.apiText || m.text);
        if (picked.length && used + c.length > BUDGET) break;
        picked.unshift({ role: m.role, content: c });
        used += c.length;
      }
      while (picked.length && picked[0].role === "assistant") picked.shift();
      return [{ role: "system", content: SYS_PROMPT + "\n\n" + stateLine() }].concat(picked);
    }

    function demoReply(apiMsgs) {
      const lastUser = [...apiMsgs].reverse().find(m => m.role === "user" && !/^【工具结果/.test(m.content));
      const ask = (lastUser && lastUser.content) || "";
      const wantsPrompt = /提示词|复述|教法|反问|苏格拉底|风格|规则/.test(ask);
      const manifest = wantsPrompt ? DEMO_PROMPT : DEMO_TIMER;
      const isApp = !!(manifest.capabilities && manifest.capabilities.ui);
      let assistantCount = 0;
      for (let i = apiMsgs.length - 1; i >= 0; i--) {
        const m = apiMsgs[i];
        if (m.role === "user" && !/^【工具结果/.test(m.content)) break;
        if (m.role === "assistant") assistantCount++;
      }
      if (assistantCount === 0) {
        return "先看一下手机运行时的规范，确认这个想法该用哪种插件能力。\n\n" +
          FENCE + "lh-tool\n" +
          JSON.stringify({ tool: "read_docs", args: { topic: isApp ? "ui" : "manifest" } }) +
          "\n" + FENCE;
      }
      if (assistantCount === 1) {
        return "可以做。我把清单写出来，先自己校验一遍。\n\n" +
          FENCE + "lh-tool\n" +
          JSON.stringify({ tool: "validate_plugin", args: { plugin: manifest } }) +
          "\n" + FENCE;
      }
      if (assistantCount === 2) {
        return FENCE + "lh-tool\n" +
          JSON.stringify({ tool: "propose_plugin", args: { plugin: manifest } }) +
          "\n" + FENCE;
      }
      return isApp
        ? "做好了：**" + manifest.name + "** 是一个单文件界面插件。计时、切换专注/休息、把今日次数存在本机都在手机里完成，不联网，也读不到你的其它数据。\n\n点下面卡片里的「安装并启用」，装完就能打开；也可以先点「预览运行」试一下。想加功能（比如自定义时长、结束提示音）直接说。"
        : "做好了：**" + manifest.name + "** 是一个提示词插件，只在教学阶段追加一条规则，不执行任何代码。\n\n点下面卡片里的「安装并启用」，下一条教学消息开始生效。";
    }

    function demoStream(apiMsgs, onDelta) {
      return new Promise((resolve) => {
        const text = demoReply(apiMsgs);
        const fast = text.length > 2500;
        let i = 0;
        const tick = () => {
          if (live.stopped) { resolve(text.slice(0, i)); return; }
          const step = fast ? 600 : 8 + Math.floor(Math.random() * 8);
          const chunk = text.slice(i, i + step);
          i += step;
          if (chunk) onDelta(chunk);
          if (i < text.length) setTimeout(tick, fast ? 8 : 14);
          else resolve(text);
        };
        setTimeout(tick, 180);
      });
    }

    function liveFlush() {
      if (!live.msg) return;
      const node = document.querySelector('#cThread [data-mid="' + live.msg.id + '"]');
      if (!node) return;
      const body = node.querySelector(".md");
      if (!body) return;
      const shown = stripToolBlocks(live.text);
      body.innerHTML = api.renderMarkdown(shown) + '<span class="caret"></span>';
      if (shown.trim()) {
        const th = node.querySelector(".thinking-row");
        if (th) th.remove();
      }
      const t = $("#cThread");
      if (t) t.scrollTop = t.scrollHeight;
    }

    async function streamAssistant() {
      const apiMsgs = buildApiMessages();
      const msg = { id: uid(), role: "assistant", text: "", createdAt: nowISO(), tools: [] };
      State.creator.messages.push(msg);
      live = { active: true, msg, callId: null, text: "", stopped: false };
      api.setComposerBusy(true, stop);
      paint();

      let raw = "";
      let raf = null;
      const onDelta = (d) => {
        raw += d;
        live.text = raw;
        if (!raf) raf = requestAnimationFrame(() => { raf = null; liveFlush(); });
      };

      try {
        let full = "";
        if (api.isDemo) {
          full = await demoStream(apiMsgs, onDelta);
        } else {
          const req = {
            messages: apiMsgs,
            onDelta,
            onId: (id) => { live.callId = id; },
            // Creator turns are code-heavy: never spend output budget on hidden reasoning.
            noThinking: true
          };
          // DeepSeek allows very long outputs; give UI code plenty of room so it is not truncated.
          if (/deepseek\.com/i.test((State.settings && State.settings.baseUrl) || "")) req.maxTokens = 16384;
          full = await api.chatRequest(req);
        }
        live.active = false;
        api.setComposerBusy(false);
        const text = String(full || raw || "").trim();
        if (!text && !live.stopped) {
          msg.text = "";
          msg.empty = true;
          State.creator.updatedAt = nowISO();
          api.save();
          paint();
          return { msg, empty: true };
        }
        msg.text = live.stopped && !text ? "（已停止）" : (text || "（空响应）");
        State.creator.updatedAt = nowISO();
        api.save();
        paint();
        return { msg };
      } catch (err) {
        const stopped = live.stopped;
        live.active = false;
        api.setComposerBusy(false);
        if (stopped) {
          msg.text = String(raw || "").trim() || "（已停止）";
          State.creator.updatedAt = nowISO();
          api.save();
          paint();
          return { msg };
        }
        msg.role = "error";
        msg.text = (err && err.message) || "请求失败";
        State.creator.updatedAt = nowISO();
        api.save();
        paint();
        return null;
      }
    }

    async function runTurn() {
      ensure();
      if (live.active) return;
      let emptyStreak = 0;
      let formatStreak = 0;
      for (let iter = 0; iter < 8; iter++) {
        const res = await streamAssistant();
        if (!res) return;
        const msg = res.msg;
        if (res.empty) {
          const msgs = State.creator.messages;
          if (msgs[msgs.length - 1] === msg) msgs.pop();
          emptyStreak++;
          if (emptyStreak >= 2) {
            State.creator.messages.push({
              id: uid(), role: "error", createdAt: nowISO(),
              text: "模型连续两次返回了空内容。可能是开启了深度思考占满了输出、服务商限流，或模型名不可用。请点重试；若仍为空，可在设置里关闭深度思考或改用 deepseek-flash。"
            });
            State.creator.updatedAt = nowISO();
            api.save();
            paint();
            return;
          }
          const nudge = "【系统提示】你上一次回复是空的（没有正文也没有工具调用）。请直接继续：需要调用工具就输出 lh-tool 工具块（界面插件再跟一个 ```html 代码块），否则用简洁中文回答。";
          State.creator.messages.push({
            id: uid(), role: "user", createdAt: nowISO(),
            meta: { tool: true, name: "空回复重试" },
            text: nudge, apiText: nudge
          });
          State.creator.updatedAt = nowISO();
          api.save();
          paint();
          continue;
        }
        emptyStreak = 0;
        const sc = scanToolBlocks(msg.text);
        const calls = sc.calls;
        if (!calls.length) {
          // The model tried to call a tool but not in a parseable shape (bare JSON without args wrap,
          // broken fence, html block with no tool call...). Nudge it once/twice instead of ending silently.
          const looksToolish = /"(?:tool|read_docs|inspect_runtime|validate_plugin|propose_plugin|get_draft)"\s*:/.test(msg.text) &&
            /"(?:read_docs|inspect_runtime|validate_plugin|propose_plugin|get_draft)"/.test(msg.text);
          const suspicious = sc.htmlSpans.length > 0 || looksToolish;
          if (suspicious) {
            formatStreak++;
            if (formatStreak >= 2) {
              msg.role = "error";
              msg.text = "模型连续两次没有按工具格式输出，插件还没生成。请点重试；如果仍失败，可在「设置」里换一个模型（如 deepseek-flash / deepseek-v4-pro）再试。";
              msg.tools = [];
              State.creator.updatedAt = nowISO();
              api.save();
              paint();
              return;
            }
            msg.text = stripToolBlocks(msg.text) || "（这条回复里的工具格式无法识别）";
            msg.tools = [{ name: null, label: "工具格式错误", ok: false }];
            const nudge = "【系统提示】你上一条回复没有包含可解析的 lh-tool 工具块，插件还没有生成。请重新输出完整回复：工具调用必须放在 ```lh-tool 代码块里（块内是完整的 JSON 对象，含 tool 和 args 字段；不要发裸 JSON，也不要把 HTML 放进 JSON）；界面插件的 HTML 另起一个 ```html 代码块放在后面。";
            State.creator.messages.push({
              id: uid(), role: "user", createdAt: nowISO(),
              meta: { tool: true, name: "工具格式重试" },
              text: nudge, apiText: nudge
            });
            State.creator.updatedAt = nowISO();
            api.save();
            paint();
            continue;
          }
          return;
        }
        formatStreak = 0;
        calls.forEach(c => {
          c.entryHtml = sc.html || "";
          c.htmlTruncated = !sc.html && !!sc.htmlPending;
        });

        msg.tools = [];
        for (let i = 0; i < calls.length; i++) {
          const c = calls[i];
          let r;
          try {
            r = await execTool(c);
          } catch (err) {
            r = { ok: false, label: "工具出错 · " + (c.tool || "未知"), text: JSON.stringify({ error: String((err && err.message) || err).slice(0, 300) }) };
          }
          if (r.cardId) attachCard(msg, r.cardId);
          const toolName = c.tool || "格式错误";
          msg.tools.push({ name: toolName, label: r.label, ok: r.ok !== false });
          State.creator.messages.push({
            id: uid(), role: "user", createdAt: nowISO(),
            meta: { tool: true, name: toolName },
            text: "【工具结果 · " + toolName + "】\n" + r.text,
            apiText: "【工具结果 · " + toolName + "】\n" + r.text
          });
        }
        syncCardDrafts();
        State.creator.updatedAt = nowISO();
        api.save();
        paint();
      }
    }

    function retryLast() {
      ensure();
      const msgs = State.creator.messages;
      while (msgs.length && msgs[msgs.length - 1].role === "error") msgs.pop();
      api.save();
      paint();
      runTurn();
    }

    function stop() {
      if (!live.active) return;
      live.stopped = true;
      api.abortCall(live.callId);
      // demoStream reads live.stopped on next tick; real request rejects via abortCall
    }

    function send(text) {
      ensure();
      const t = String(text || "").trim();
      if (!t || live.active) return;
      if (!State.settings.apiKey && !api.isDemo) {
        api.toast("先填 API Key");
        api.showView("settings");
        return;
      }
      State.creator.messages.push({ id: uid(), role: "user", text: t, createdAt: nowISO() });
      State.creator.updatedAt = nowISO();
      api.save();
      if (State.view !== "creator") { api.showView("creator"); return; }
      const inp = $("#input");
      if (inp) { inp.value = ""; inp.style.height = "auto"; }
      paint();
      runTurn();
    }

    return { render, send, stop, isStreaming, ensure, runtimeInfo, pluginCard, _paint: paint };
  };
})();
