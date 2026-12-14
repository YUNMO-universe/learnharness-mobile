# LearnHarness Mobile（安卓版）

按 [LearnHarness](https://github.com/amosblomqvist/learnharness) 的教学方法与提示词，为手机重写的安卓客户端。原生 WebView 容器 + 移动端界面 + 本地知识图谱，模型请求由手机直接发往你自己配置的 OpenAI 兼容服务商，不经过任何中间服务器。

- 当前版本：**1.3.5**（`versionCode 18`，包名 `ai.learnharness.mobile`，Android 7.0+）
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
| 资料与附件 | 新建目标时可附加 PDF、Word（`.docx`）与文本资料 |
| 插件与创造模式 | 提示词包 / 闪卡 / 错题本等移动端插件，支持对话生成插件并校验安装，可浏览社区插件目录 |
| 其他 | 能力雷达图、流式输出、深色模式、语音听写、OpenAI 兼容接口（OpenAI / DeepSeek / Moonshot / 智谱 / 通义 / Ollama 等） |

未实现：桌面版 Node 插件宿主、MCP 工具、扫描版 PDF OCR、旧版 `.doc` / 加密 Word、图片附件解析、应用内自动更新。

## 截图

| 首页 | 探索五问 | 电脑原版图谱 |
|---|---|---|
| ![首页](预览/01-首页.png) | ![探索五问](预览/39-探索五问进度.png) | ![电脑原版图谱](预览/31-电脑原版图谱.png) |

| 教学阶段修改计划 | 专注模式 | 函数图像 |
|---|---|---|
| ![修改计划](预览/42-修改计划.png) | ![专注模式](预览/37-专注模式.png) | ![函数图像](预览/24-函数图像.png) |

更多截图见 [预览/](预览/)。

## 下载安装

1. 在 [Releases](../../releases) 下载最新的 `LearnHarness-Mobile-1.3.5.apk`，传到手机安装。
2. 首次打开到「设置」选择服务商、填入 API Key，点「保存并测试连接」。
3. 详细步骤见 [docs/使用说明.md](docs/使用说明.md)。

数据只保存在手机上：API Key 存于 SharedPreferences，会话、图谱、插件草稿与插件数据存于应用私有目录。

## 从源码构建

依赖：

- Android SDK：`build-tools/34.0.0`、`platforms/android-34/android.jar`
- JDK 8+（`javac`、`keytool`）
- `zip`、`bash`

```bash
export ANDROID_HOME=/path/to/android-sdk   # 默认 /root/android-sdk
./build.sh                                  # 产物输出到 dist/LearnHarness-Mobile-1.3.5.apk
```

`build.sh` 会用 `keystore/lh-release.jks` 签名；若文件不存在会自动生成一个本地密钥。仓库不包含发布签名密钥，自行构建的 APK 与原安装包签名不同，无法直接覆盖安装。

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

不同脚本覆盖探索五问、教学节奏、追问、绘图、图谱双视图、专注模式、修改探测 / 规划、三种作答方式、插件、PDF / Word 附件等，详见脚本内的输出断言。部分截图脚本会写入本机固定路径，按需自行调整。

## 许可与致谢

- 原项目 [LearnHarness](https://github.com/amosblomqvist/learnharness) © Amos Blomqvist，AGPL-3.0-only。本客户端沿用其教学方法与提示词，同样以 [AGPL-3.0-only](LICENSE) 发布。
- PDF 文字提取使用 Mozilla [pdf.js](https://mozilla.github.io/pdf.js/)（Apache-2.0），Word 解压使用 [fflate](https://github.com/101arrowz/fflate)（MIT），公式渲染使用 [KaTeX](https://katex.org/)（MIT），Markdown 渲染使用 [marked](https://marked.js.org/)（MIT）。许可文件见 `app/assets/www/vendor/` 下各目录。
