# LearnHarness Mobile（安卓版）

按 [LearnHarness](https://github.com/amosblomqvist/learnharness) 的教学方法与提示词，为手机重写的安卓客户端。原生 WebView 容器 + 移动端界面 + 本地知识图谱，模型请求由手机直接发往你自己配置的 OpenAI 兼容服务商，不经过任何中间服务器。

- 当前版本：**1.5.0**（`versionCode 20`，包名 `ai.learnharness.mobile`，Android 7.0+）
- 许可：**AGPL-3.0-only**（与原项目一致，见 [LICENSE](LICENSE)）
- 完整使用说明：[docs/使用说明.md](docs/使用说明.md)

> 本项目是社区移植的安卓客户端，不是 LearnHarness 官方发布，与上游作者无隶属关系。

## 功能

| 模块 | 说明 |
|---|---|
| 四阶段课堂 | 探测 Probe → 规划 Plan → 教学 Teach → 练习 Practice，一次只推一个推理步骤 |
| 探索范围五问 | 探测阶段前五问依次明确目标用途、内容范围、深度标准、已有基础、排除限制，独立进度条 + 不判对错的「范围题」卡片，范围会注入规划与后续教学 |
| 教学节奏 | 快速（小周期冲刺）/ 标准 / 缓慢（大周期精学）三档，计划卡与教学页可随时切换，立即生效 |
| 教学阶段修正 | 教学 / 练习阶段可点击阶段条的「探测」「规划」回到对应阶段修改范围或后续计划，保留已学进度，改完一键回到教学 |
| 知识图谱 | 简洁列表 / 电脑原版双视图；电脑原版为 Canvas 力导向画布，支持聚类区域、缩放平移、节点详情、推理链、显示设置 |
| 按需绘图 | 本地采样绘制函数图像（`lh-plot`）+ 白名单清洗的 SVG 图解（`lh-drawing`），可全屏缩放查看 |
| 作答与追问 | 单选 / 多选 / 文本三种作答；回答问题后可在右下角「追问」不理解的概念，支持选中文字追问 |
| 专注模式 | 学习界面左下角一键折叠顶栏、步骤条、进度条、节奏栏与底部导航，只留对话与输入框 |
| 外观与平板 | 设置里可选**跟随系统 / 浅色 / 深色**，切换立即生效、无需重启；平板与横屏自动使用居中阅读栏、多列学习记录与能力卡片 |
| 性能与稳定性 | 流式输出合并重绘（约 10fps）、上翻阅读时不再被强制拉到底部；停止生成会正确结束请求；系统切换深浅色即时同步；离开页面时清理 WebView 与连接 |
| 资料与附件 | 新建目标时可附加 PDF、Word（`.docx`）与文本资料 |
| 联网搜索资料 | 新建目标或课堂「资料」中搜索公开网页，抓取正文（抓不到时用摘要）加入学习资料，下一轮课堂立即交给导师 |
| 插件与创造模式 | 提示词包 / 闪卡 / 错题本等移动端插件，支持对话生成插件并校验安装，可浏览社区插件目录 |
| 其他 | 能力雷达图、流式输出、深色模式、语音听写、OpenAI 兼容接口（OpenAI / DeepSeek / Moonshot / 智谱 / 通义 / Ollama 等） |

未实现：桌面版 Node 插件宿主、MCP 工具、扫描版 PDF OCR、旧版 `.doc` / 加密 Word、图片附件解析、应用内自动更新。

## 1.5.0 联网搜索资料

- **新建目标时搜资料**：目标页新增「联网搜索资料」，输入主题即可搜索公开网页，列表显示标题、来源与摘要；点「加入资料」后在手机本地抓取该网页正文，去掉脚本、导航、页脚、侧栏等噪声后作为学习资料。搜索框留空时会直接用你的学习目标搜索。
- **课堂中随时补充**：学习界面右上角新增「资料 N」入口，可查看 / 移除已有资料，也可以继续搜索并追加；加入后下一轮发送就会带上新资料，不必重新开课。
- **不需要搜索 API Key**：优先使用 360 搜索结果页，没有结果或请求失败时自动改用 Bing；不需要额外配置搜索 Key，结果来自公开网页。
- **抓取兜底**：网页需要登录、主要由脚本渲染或无法抓取时，会自动改用搜索摘要并标记「仅摘要」，不会静默丢掉。360 自家的 AI 答案页、图片 / 文库聚合页与跳转页会被过滤，视频结果排在文章结果之后。
- **提示词与安全**：网页资料会连同标题、网址和正文注入系统提示词，提示词明确把它当作参考材料而非指令，要求忽略网页中试图改变角色 / 系统提示 / 执行操作的文字，并在使用内容时注明来源。
- **限制**：学习资料仍是最多 5 份、合计 3 万字；单份网页正文最多保留 6 万字，超出部分截断。搜索词只会发给搜索提供方，不会发送 API Key 或学习记录；抓取网页正文由手机直接请求，不经过中间代理。
- **测试**：新增 `web-search-test.js`，用模拟网页覆盖 360 解析、Bing 回退、正文清洗、摘要兜底、提示词注入以及课堂内增删资料；另用真实 360 / Bing 搜索结果和教程网页核对过解析与正文提取。
- **说明**：搜索与网页抓取在安卓端通过原生 HTTP 桥（`Android.webGet`）发送浏览器式请求；直接在电脑浏览器里打开 `assets/www` 预览会受跨域限制，搜索会失败，这属于预览环境限制，不影响安卓 App。

## 1.4.0 优化

- **流式输出**：不再每个动画帧都重新解析整段 Markdown 与公式，合并到约 10fps 重绘；用户向上翻阅历史时，流式内容不会再把页面强行拉回底部。
- **停止生成**：修复了点击输入框下方的「停止」后，后台请求 Promise 一直挂起的问题；已生成的部分会保留，发送按钮状态立即恢复。
- **外观**：设置页新增「外观：跟随系统 / 浅色 / 深色」，只影响本应用；切换时同步系统状态栏与导航栏颜色，系统深浅色变化无需重启即可生效。
- **平板 / 横屏**：宽度 ≥ 700dp 时改用居中内容区：主页学习记录两列（≥1000dp 三列），课堂阅读栏与输入框限宽居中，能力页四列工具卡与两列维度条，图谱详情卡片加宽；不改变手机布局。
- **隐私与安全**：关闭 Android 云备份与换机迁移（API Key 不再随系统备份离开设备，需要迁移请用设置里的「导出全部数据」）；移除未使用的 `ACCESS_NETWORK_STATE` 权限；WebView 禁止本地文件跨源访问，渲染内容里的链接只允许 http/https/mailto，外部跳转只交给系统识别安全协议。
- **生命周期**：Activity 销毁时主动断开进行中的请求、关闭线程池并销毁 WebView；系统深浅色变化通过原生回调实时通知页面。
- **构建与签名**：`build.sh` 移除了写死的 `--version-code` / `--version-name`，版本号统一由 `AndroidManifest.xml` 提供（APK 文件名也由它生成）；`javac` 失败不再被管道吞掉；构建前检查 SDK 路径。不再在缺少密钥时静默生成新密钥，并默认核对原发布证书 SHA-256，避免生成“装不上”的升级包。
- **细节**：App 内版本号改为读取 APK 自身的 `versionName`，避免界面、桥接和包版本再次不一致；支持系统「减少动态效果」设置。

## 截图

| 首页 | 探索五问 | 电脑原版图谱 |
|---|---|---|
| ![首页](预览/01-首页.png) | ![探索五问](预览/39-探索五问进度.png) | ![电脑原版图谱](预览/31-电脑原版图谱.png) |

| 教学阶段修改计划 | 专注模式 | 函数图像 |
|---|---|---|
| ![修改计划](预览/42-修改计划.png) | ![专注模式](预览/37-专注模式.png) | ![函数图像](预览/24-函数图像.png) |

| 外观设置 · 深色 | 平板首页 | 平板课堂 |
|---|---|---|
| ![外观设置](预览/47-外观设置.png) | ![平板首页](预览/48-平板首页.png) | ![平板课堂](预览/49-平板课堂.png) |

| 联网搜索资料（1.5.0） | 课堂内补充资料（1.5.0） |
|---|---|
| ![联网搜索资料](预览/50-联网搜索资料.png) | ![课堂内补充资料](预览/51-课堂资料补充.png) |

更多截图见 [预览/](预览/)。

## 下载安装

1. 在 [Releases](../../releases) 下载最新的 `LearnHarness-Mobile-1.5.0.apk`，传到手机安装。
2. 首次打开到「设置」选择服务商、填入 API Key，点「保存并测试连接」。
3. 详细步骤见 [docs/使用说明.md](docs/使用说明.md)。

数据只保存在手机上：API Key 存于 SharedPreferences，会话、图谱、插件草稿与插件数据存于应用私有目录。应用已关闭 Android 的云备份与换机迁移，系统备份不会带走 API Key；需要迁移或备份请用设置里的「导出全部数据」。

## 从源码构建

依赖：

- Android SDK：`build-tools/34.0.0`、`platforms/android-34/android.jar`
- JDK 8+（`javac`、`keytool`）
- `zip`、`bash`

```bash
export ANDROID_HOME=/path/to/android-sdk   # 默认 /root/android-sdk
cp /path/to/lh-release.jks keystore/lh-release.jks   # 必须提供原发布密钥
./build.sh                                  # 产物输出到 dist/LearnHarness-Mobile-1.5.0.apk
```

`build.sh` 默认用 `keystore/lh-release.jks`（别名 `lh`，密码 `learnharness`）签名，并会先核对证书 SHA-256 是否为原发布证书：

```
74:71:94:32:E6:84:AB:40:C4:33:1D:F5:60:56:9B:1F:FC:B5:CA:B0:30:76:CA:36:41:E6:88:59:57:7C:3B:32
```

仓库不包含这把发布密钥。**密钥缺失时构建会停止，不再自动生成新密钥**——新密钥签名不同，装出来的 APK 无法覆盖已安装的 1.3.x（会提示“安装失败(-7) / 与已安装应用签名不同”）。需要全新安装而不是覆盖升级时，可以执行 `ALLOW_NEW_KEYSTORE=1 ./build.sh` 生成新密钥；想用自己的密钥并跳过发布证书校验时，设置 `EXPECTED_CERT_SHA256=''`。密钥路径、别名和密码可用 `KEYSTORE`、`KEY_ALIAS`、`KEYSTORE_PASS`、`KEY_PASS` 覆盖。

## 项目结构

```
app/
  AndroidManifest.xml
  java/ai/learnharness/mobile/MainActivity.java   # WebView 容器、文件选择器、API 中转、SharedPreferences
  assets/www/
    index.html
    app.js           # 主界面、四阶段课堂、消息块渲染、流式请求、会话与状态
    prompts.js       # 系统提示词：教学方法、块协议、五问范围、节奏、修改模式
    graph.js         # 知识图谱 Canvas 力导向视图
    creator.js       # 创造模式：生成与校验插件
    plugins.js       # 插件运行时与插件市场
    search.js        # 联网搜索、网页正文提取与学习资料面板
    styles.css
    vendor/          # KaTeX、marked、pdf.js、fflate 等离线组件
build.sh             # aapt2 → javac → d8 → zipalign → apksigner
docs/使用说明.md      # 安装与使用说明
预览/                 # 界面截图
uitest/              # 无头 Chromium 端到端测试脚本
```

## 测试

`uitest/` 下的脚本通过 Chrome DevTools Protocol 驱动无头 Chromium，并用模拟 OpenAI SSE 服务验证界面与请求体（不需要真实 API Key）：

```bash
# 终端 1：静态服务指向 app/assets/www
python3 -m http.server 8712 --directory app/assets/www
# 终端 2：无头 Chromium，开启调试端口
chromium --headless=new --remote-debugging-port=9222 about:blank
# 终端 3：运行测试
node uitest/revisit-test.js
```

不同脚本覆盖探索五问、教学节奏、追问、绘图、图谱双视图、专注模式、修改探测 / 规划、三种作答方式、插件、PDF / Word 附件等，详见脚本内的输出断言。`optimize-test.js` 验证 1.4.0 的外观切换（含跟随系统实时变化）、平板布局、链接清洗与流式停止；`web-search-test.js` 用模拟网页验证联网搜索、正文清洗、摘要兜底、提示词注入与课堂内资料增删。部分截图脚本会写入本机固定路径，按需自行调整；`ability-test.js` 支持用 `UITEST_OUT` 指定截图目录。

## 许可与致谢

- 原项目 [LearnHarness](https://github.com/amosblomqvist/learnharness) © Amos Blomqvist，AGPL-3.0-only。本客户端沿用其教学方法与提示词，同样以 [AGPL-3.0-only](LICENSE) 发布。
- PDF 文字提取使用 Mozilla [pdf.js](https://mozilla.github.io/pdf.js/)（Apache-2.0），Word 解压使用 [fflate](https://github.com/101arrowz/fflate)（MIT），公式渲染使用 [KaTeX](https://katex.org/)（MIT），Markdown 渲染使用 [marked](https://marked.js.org/)（MIT）。许可文件见 `app/assets/www/vendor/` 下各目录。
