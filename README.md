# Browser Kit

Browser Kit is a local browser automation CLI and JavaScript SDK for agents and human operators. Inspect controls, pause for manual interaction, then resume with fresh references. Review multi-session tasks offline.

Browser Kit 在本地运行。Agent 可读取控件快照和差异，操作前复核控件对应的记录。用户可在 Studio 接管浏览器，交还后用新快照继续任务。多个会话可以归入同一个任务，导出离线回放。

## Quick start · 快速开始

Requires Node.js 22+ and Google Chrome. Run these commands from one working directory. No global installation or model API key is required.

```sh
git clone https://github.com/wat4me/browser-kit-.git browser-kit
cd browser-kit
npm ci
node cli.js -s=demo open "data:text/html,<button>Hello</button>"
node cli.js -s=demo snap --compact
node cli.js -s=demo show
node cli.js -s=demo close
```

Open the local link returned by `show` before running `close`. The Studio UI and detailed guide below are in Chinese. Run `npm test` to exercise the local Chrome fixtures.

**Privacy** — Use trusted pages and plugins. Keep local access links private. Screenshots, traces, and exported reports can contain page data. Review them before sharing. See [SECURITY.md](SECURITY.md).

## 持久会话与 Studio

首次使用在本目录运行 `npm ci`。以下 PowerShell 命令使用随包提供的本地订单页面。每条命令可以独立运行，请保持相同的工作目录。

```powershell
$url = ([uri](Resolve-Path ./examples/orders.html).Path).AbsoluteUri
node cli.js -s=demo open $url --plugin=./examples/orders.plugin.mjs --run=orders --shots
node cli.js -s=demo snap
$studio = (node cli.js -s=demo show | ConvertFrom-Json).studio
Start-Process $studio
```

在 Studio 点击“接管页面”，再点击预览中的“通过”。填写交还备注并点击“交还控制权”。在右侧时间线选择操作前后截图，点击“返回实时画面”退出回看。切回 PowerShell 执行以下命令。

```powershell
node cli.js -s=demo snap
node cli.js -s=demo status
node cli.js -s=demo capture
node cli.js -s=demo close
node cli.js --run=orders --report
```

- `open` 启动本地守护进程。默认无头，启动时可加 `--headed`。对已启动会话再次执行 open 只传 URL。浏览器保持运行直到 close 或页面被关闭。关闭前请先确认人工操作已完成。
- `show` 返回限本机使用的 Studio 链接，持有链接的人可以查看和接管页面，请勿分享链接及 .browser-kit/.sessions 文件。Chrome 通过 CDP 推送 JPEG 帧，本机服务用带鉴权的 HTTP 流分发。多个查看窗口共用一个采集连接，慢客户端会丢帧。静止时会补帧，发现密码框、验证码框或插件隐私字段时改用遮挡截图。后台标签页和历史回看会暂停订阅。接管后可点按、滚动、向焦点控件输入文字、发送方向键及 Enter 等按键。其他独立窗口保持只读。接管窗口丢失时可用 `node cli.js -s=demo resume` 解除接管。
- Studio 交还后，先用 snap 获取新引用和 previousHandoff。此前写操作会得到 HANDOFF_REQUIRES_SNAP。status 不消费交接记录，显示最近 150 步。Studio 的回看限当前运行中的会话。关闭后可从执行中心查看归档。
- `--shots` 选择保存打开页面后和部分写操作前后的 JPEG。未启用时仅 capture 手动保存。文件位于 .browser-kit/任务名/，省略 --run 时位于 .browser-kit/_local/。关闭后可用 --report 输出合并时间线，按 before 和 after 文件名打开图片。
- 截图遮挡密码框、一次性验证码输入框及插件 privateSelectors 命中的区域。普通文本、页面业务数据仍可能可见。仅在可信页面操作，使用模拟数据，按需清理本地文件。

## 执行中心、证据与离线回放

在同一工作目录运行 `node cli.js show`，复制终端输出的本地链接打开执行中心。前台进程通过 Ctrl+C 退出。链接持有人可读写本地历史及查看活动会话，请勿外发。加 `--run=orders` 直接查看指定任务，`--port=0` 自动选择本机端口。

命名会话自动建立独立档案。用相同的 --run 让不同角色加入任务。任务可使用 --task 指定展示名。执行中心支持搜索、筛选、收藏、设置封面、合并归档、预览存储清理建议和删除受保护范围以外的任务。回放按步骤截图展示，不会重新执行页面操作。可调整播放间隔、筛选会话和异常、对照操作前后截图、放大、编辑证据说明和人工判定。删除档案不会清除另存的 JSONL、截图和导出文件。

```powershell
node cli.js run list
node cli.js run detail orders
node cli.js run shots orders
node cli.js run finish orders --result=unknown --summary="已完成采集，待复核"
node cli.js run export orders orders.html
node cli.js run storage
```

可通过 `node cli.js run evidence orders evidence.json` 替换一组证据。先由 run shots 获取 sid、seq 和 side，按下面的格式生成文件。多会话必须指定 sid，结果使用 pass、fail 或 unknown。同一张图不能重复标记。校验失败保留原证据。

```json
[{"sid":"S-0123456789ab","seq":2,"side":"after","title":"订单已提交","result":"unknown"}]
```

手动结束前先关闭全部相关会话，已结束的任务不能继续追加。可用 `run favorite orders on` 收藏保护，`run favorite orders off` 取消，`run merge ID1 ID2` 生成独立任务。离线 HTML 自带图片和播放器，分享前请审查截图、定位器、任务名、备注及证据内容。

## Trace 和公共流程挖掘

命名会话历史保存在当前目录的 .browser-kit/.history。每个会话独立存储 session.trace.json、session.json 和 images。动作记录包括窗口、定位方式、候选选择器、唯一性、iframe 路径、异常类别和截图引用。优先选用稳定的测试属性和 ID。位置选择器可能随布局变化，使用前请复核。手工接管只记录动作种类和点击位置，不保留输入明文。页面属性、frame 名称仍可能带有业务标识，私密控件可通过插件指定 privateSelectors。

- --auto-shot 等同于 --shots。--no-auto-shot 停用自动截图。--shot-dir=目录 可另存图片。启用自动截图时，操作前图在可获取坐标时标注目标框或操作点。截图失败时检查 warning。
- --keep-open 使 close 保留会话，close --force 可显式关闭，close --finish 尝试结束任务。--trace-file=新文件 在启动时指定额外的 JSON 轨迹文件，不覆盖已存在的路径。
- `node cli.js mine` 默认扫描本地任务，`node cli.js mine --dir=目录 --min-sessions=2 --md --out=mine.md` 输出分析报告。外部目录需要提供 *.trace.json，最多下探两层。
- 公共转移比例为包含相邻动作 A→B 的会话数除以含 A 的会话数。过滤快照等观察步骤后，达到最少会话数且比例至少 65% 时列入公共候选。合并任务里的重复 sessionId 只计算一次。报告还列出异常类别、CSS 兜底、手动等待和不稳定定位器。候选需要人工验证，不能视为业务断言或成功率。

## Studio 控件检查与快照

用本地采购台体验同名控件定位。示例在内存里模拟审批，刷新页面即可重置。

```powershell
$url = ([uri](Resolve-Path ./examples/workspace.html).Path).AbsoluteUri
node cli.js -s=desk open $url --run=desk --shots
Start-Process (node cli.js -s=desk show | ConvertFrom-Json).studio
node cli.js -s=desk snap --compact
```

在 Studio 右侧选择“控件”，搜索 PO-1042，点选对应的“查看详情”。蓝框只标记位置，不会点击页面。可按编号、角色、名称、表格首列或状态过滤。时间线可按人工、CLI、失败、有截图筛选。控件检查不会消费 CLI 的差异基线。人工接管时旧编号已清除，新控件显示“未编号”。交还后执行 snap，结束时执行 `node cli.js -s=desk close`。

- 默认 JSON 快照附带 context，按 frame 汇总标题、表格列名和渲染行数、弹窗及消息。signals 可包含 modal、mask、alert。表格只统计已渲染的可见 DOM 行，虚拟列表未加载的记录不计入。
- `snap --compact` 输出精简 lines，叠加 `--diff` 后用 +、~、- 标记新增、改变和移除。SDK 对应 `{cmd:'snap',compact:true,diff:true}`。页面摘要按当前状态给出。匿名 iframe 可用快照中的 `--frame=@frame-1` 等别名定位。
- 支持原生控件、ARIA 角色和部分 Ant Design、Element Plus 类名。显式角色优先。控件状态包括选中、展开、只读、必填、无效、禁用、遮挡等。obscured 是控件中心点的启发式判断，不能保证页面可点击。滚动或切换布局后可手动刷新。
- 标签和摘要会略去 data-private 及插件 privateSelectors 指定区域的文本。普通可见业务内容可能进入页面概览、行标签、截图或命令输出，勿在真实敏感数据上测试。

## 通用操作

下表展示持久会话命令中 `node cli.js -s=demo` 后的参数。控件编号以最新快照为准。支持编号、文本、`label:名称` 和 `css:选择器`，多处匹配会拒绝写入。指定 `--frame=MAIN` 限制在主页面，其他值按 frame 名或 URL 片段匹配。只有快照编号带业务绑定校验，按文字和 CSS 操作时以当下页面为准。

| 类别 | 用法 |
|---|---|
| 页面 | `open URL`、`reload`、`snap --diff --frame=child` |
| 鼠标 | `click e1`、`dblclick e1`、`rightclick e1`、`hover e1`、`drag e1 e2 22` |
| 表单 | `fill "label:姓名" "张三"`、`type "追加文字"`、`press Control+A`、`fill e3 -- --literal` |
| 上传 | `upload "css:input[type=file]" a.txt b.txt` 或 `upload "选择文件" a.txt` |
| 滚动 | `scroll down`、`scroll -300 --frame=child`，支持 up、left、right、top、bottom |
| 等待 | `wait 250`、`wait-loading 5000`、`wait-for "完成" --exact --state=visible --timeout=3000`、`wait-for css:.loading --state=hidden` |
| 查询 | `text --frame=child`、`text --sel=css:main --html`、`inspect e1`、`eval "document.title"` |
| 标签 | `tab-list`、`tab-new URL`、`tab-select 0`、`tab-close 1`，索引从 0 开始。最后一个标签使用 close |
| 截图 | `screenshot page.png --full-page`、`screenshot item.png --sel=e2 --padding=8`、`screenshot crop.jpg --clip=0,0,640,360` |
| 记录 | `trace`、`trace --md steps.md`。持久会话正常 close 后仍可导出最近一次同名会话记录 |
| 清理 | `close` 关闭当前会话。单独执行 `node cli.js close-all` 关闭此目录全部命名会话 |

等待时间单位为毫秒，单次最多 30000。wait-loading 检查 aria-busy、不定进度条和插件 maskSelectors。页面动态加载需显式等待。手动切换标签后重新 snap。滚动作用于窗口，拖拽使用鼠标插值，适用于同屏目标。inspect 不返回表单值。eval 支持页面表达式或函数，仅使用可信代码。上传会将本地文件交给目标页面。截图可能包含可见业务数据，已有同名截图会被覆盖。

JSON 管道和 SDK 使用相同的 cmd 名，例子见下。trace 仅记录操作元数据和可选截图文件名，不记录脚本、输入值或文件内容。正常关闭命名会话会写入 .browser-kit/.traces/，同名会话关闭时替换旧记录。指定 --run 可另存分会话记录。

```jsonl
{"cmd":"wait-for","ref":"css:#ready","state":"visible","timeout":3000}
{"cmd":"fill","ref":"label:姓名","value":"张三","frame":"child"}
{"cmd":"drag","ref":"e1","to":"e2","steps":15}
{"cmd":"upload","ref":"css:input[type=file]","files":["a.txt"]}
{"cmd":"tab-select","index":0}
{"cmd":"screenshot","path":"page.png","fullPage":true}
```

## 插件接口

只加载明确指定的受信任本地模块。插件以当前用户权限运行。可重复传入 `--plugin=路径`，兼容 ESM 默认导出和 CommonJS 的 module.exports。SDK 用 `launch({ plugins: [plugin] })` 或 `createSession(page, { plugins: [plugin] })`。

```js
import { definePlugin } from './index.js'
const plugin = definePlugin({
  name: 'orders',
  selectors: ['.order-action'],
  recordKeys: ['data-order-id'],
  modalSelectors: ['.order-confirm'],
  maskSelectors: ['.order-loading'],
  privateSelectors: ['[data-private]']
})
```

selectors 补充控件，recordKeys 指定记录属性。可见弹窗和遮罩分别在 signals 中报告 modal 和 mask。插件名不能重复。插件可提供异步 detect、beforeAction、afterAction、onError 和 summarize，接收 {page, cmd}。detect 返回 false 时跳过本次钩子，声明式选择器仍对当前会话有效。beforeAction 抛错会中止操作，后置钩子异常通过 warnings 提示，避免重复写入。summarize 的结果放在快照的 plugins 字段。插件具有 Node 进程权限，只使用受信任模块。

通过 SDK 创建自己的 CLI 入口，插件文件保持在业务应用内。

```js
import { createCLI } from './index.js'
import { fileURLToPath } from 'node:url'
const pluginPaths = [fileURLToPath(new URL('./examples/orders.plugin.mjs', import.meta.url))]
await createCLI({ pluginPaths }).run()
```

## 体验订单换行保护

在本目录打开 PowerShell，执行以下命令。

```powershell
npm ci
npm test
$url = ([uri](Resolve-Path ./examples/orders.html).Path).AbsoluteUri
node cli.js --headed --run=orders --key=data-order-id $url
```

1. 在首份快照中找到“通过”的编号，初始为 e1。直接在浏览器点击“切换订单”，保持按钮节点不变。
2. 在工具终端输入 `click e1`，应收到 STALE_REF。页面审批记录保持为空。
3. 输入 `snap --diff` 查看新编号，再输入 `pause`。手工在浏览器点击“通过”。
4. 输入 `resume 已审批` 查看交接计数和新快照。此前所有编号均失效。不要在备注中填写秘密。
5. 输入 `close` 退出。在同一工作目录再次指定相同 run 名即可归入同一任务。执行 `node cli.js --run=orders --report` 离线查看合并时间线。

## 命令协议

交互终端支持 `open URL`、`snap`、`snap --diff`、`click e1`、`fill e2 text`、`pause`、`resume 备注`、`close`。非交互模式从标准输入逐行读取 JSON，标准输出每行一条结果。EOF 或 close 结束会话。示例使用纯本地页面。

```powershell
@'
{"cmd":"open","url":"data:text/html,<button>Hello</button>"}
{"cmd":"click","ref":"e1"}
{"cmd":"snap","diff":true}
{"cmd":"close"}
'@ | node cli.js
```

写操作成功返回 executed=true。引用过期或暂停返回 false。执行状态不确定时返回 null，应先核实页面，避免自动重复提交。refreshRequired 表示操作已发出但快照失败。管道中任一命令出错时进程最终以非零状态退出。

## JavaScript

```js
import { launch } from './index.js'

const session = await launch({ recordKeys: ['data-order-id'] })
try {
  const view = await session.send({ cmd: 'open', url: 'data:text/html,<button>Hello</button>' })
  console.log(await session.send({ cmd: 'click', ref: view.controls[0].ref }))
} finally {
  await session.close()
}
```

已有 Playwright 页面可用 createSession(page, { headed: true }) 接入。调用 dispose() 释放控件句柄，页面生命周期由调用方管理。手动接入时不安装事件统计。SDK 错误以异常返回。

## 行为和边界

- 默认检查常见行键、记录 ID 和索引，可重复指定 --key。控件或绑定变化要求重新观察。页面缺少可靠标识、记录切换后又切回或检查与实际输入间发生变化时，无法保证识别。引用仅在同一次会话内有效。
- 快照覆盖主页面和可见 iframe 中的常见控件。差异仅比较公开控件属性，不读取输入值、不比较正文。点击前先用 Playwright 试运行并复查绑定。不提供业务断言或撤销。
- --headed 模式下 pause 阻止会话命令写入，resume 分配新引用。计数只汇总人工阶段收到的 click、change 和 submit 事件，页面可影响计数，不能作为可信审计依据。仅操作本地可信页面。
- --run 可选，按会话写入当前目录 .browser-kit/任务名/*.jsonl。记录时间、序号、命令名、结果、交接统计及可选截图文件名。终端仍可能显示页面标签和备注。勿输入真实凭据。时间线只能说明工具执行情况，不能证明业务成功。
- npm 包保持 private。尚未发布。源码及依赖的再分发授权需在公开前确认。
