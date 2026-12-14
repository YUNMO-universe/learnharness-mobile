# 端到端测试脚本

这些脚本通过 Chrome DevTools Protocol 驱动无头 Chromium，验证界面渲染、交互与发往模型的请求体，不依赖真实 API Key（模型回复由模拟 SSE 队列提供）。

运行前提：

1. 在 `app/assets/www` 上启动静态服务（端口 8712）：`python3 -m http.server 8712 --directory app/assets/www`
2. 启动无头 Chromium 并开启 `--remote-debugging-port=9222`
3. 执行 `node uitest/<name>-test.js`

部分 `*-shots.js` 截图脚本写入的路径为开发时的本机路径，按需修改。
