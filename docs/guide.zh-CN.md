# Browser Kit 使用指南

[返回首页](../README.zh-CN.md) · [English](guide.md) · **简体中文**

[开发路线与验收条件](../DEVELOPMENT.md) · [安全与隐私](../SECURITY.md)

[快速开始](#快速开始) · [给 AI 使用](#给-ai-使用) · [会话与 Studio](#持久会话与-studio) · [执行中心](#执行中心证据与离线回放) · [命令速查](#命令速查) · [JavaScript](#javascript)

## 快速开始

需要 Node.js 22 或更高版本和 Google Chrome，无需模型 API 密钥。在仓库目录运行一次 `npm link`，之后就可以在任意目录使用 `browser-kit`。

```sh
git clone https://github.com/wat4me/browser-kit.git browser-kit
cd browser-kit
npm ci
npm link
browser-kit --version
```

打开一个只含按钮的本地页面，查看控件编号和 Studio 实时画面。

```sh
browser-kit -s=demo open "data:text/html,<button>Hello</button>"
browser-kit -s=demo snap --compact
browser-kit -s=demo show
```

打开 `show` 返回的本机链接。Studio、执行中心和离线报告支持中文和英文，默认跟随浏览器语言，也可在界面切换。查看完毕后运行 `browser-kit -s=demo close`。在仓库根目录运行 `npm test` 可用本机 Chrome 执行测试。

**隐私提醒**　请使用可信页面、插件和模拟数据，妥善保管本机访问链接。截图、Trace 和导出报告可能包含页面数据，分享前请检查内容。详见[安全与隐私说明](../SECURITY.md)。

命名会话按启动命令时的工作目录隔离。两个项目可以各自使用 `-s=demo`，在同一目录再次 `open` 才会导航已有会话。使用 `-s=demo show` 从当前项目的 demo 进入 Studio。

在任意目录运行 `browser-kit show` 或 `browser-kit sessions` 均可看到同一用户、同一 `BROWSER_KIT_HOME` 下的所有项目会话。例如在 `C:\work` 打开执行中心，也能查看、切换和接管从 D 盘启动的浏览器。不同项目存在同名会话时，请核对项目路径。

本地链接指向源码目录，修改源码后新进程直接使用新代码。移动仓库后请在新位置重新执行 `npm link`。取消链接可执行 `npm unlink -g browser-kit-local`。不希望注册全局命令时，也可在仓库根目录使用 `node cli.js` 代替 `browser-kit`。

## MCP Server

让支持 MCP 的客户端启动 `browser-kit mcp`。服务通过标准输入输出通信，无需 Rust、模型密钥或单独配置端口。若客户端使用 `mcpServers`，可以合并以下配置。

```json
{
  "mcpServers": {
    "browser-kit": {
      "command": "browser-kit",
      "args": ["mcp"]
    }
  }
}
```

如果客户端找不到全局命令，可用 `node` 和仓库中 `cli.js` 的绝对路径。以下是使用 TOML 的配置示例，请按实际安装位置和项目目录修改。

```toml
[mcp_servers.browser-kit]
command = "node"
args = ["D:/project/browser-kit/cli.js", "mcp"]
cwd = "D:/project/browser-kit"
```

连接后可让 Agent 试试「打开 https://example.com，读取页面标题并返回一张截图」。服务提供 21 个工具。先用 `browser_open` 导航，再用 `browser_snapshot` 获取控件引用。默认返回紧凑快照，传 `{"diff":true}` 查看变化。通过 `browser_fill`、`browser_click` 等操作页面。用 `browser_screenshot` 获取经过隐私遮挡并归档的 JPEG。

- **独立会话**。首次调用 `browser_open` 时创建，正常断开后自动关闭。可加 `--headed`、`--no-auto-shot`、`--no-learning`。在终端直接运行时，进程会等待 MCP 客户端发送消息。
- **接入已有会话**。在同一工作目录先运行 `browser-kit -s=demo open about:blank`，将参数改为 `["mcp","-s=demo"]`。仅连接本项目当前实例，退出后保留浏览器。旧守护进程需用当前版本重新打开。用 `browser_status` 查看接管状态，`browser-kit show` 可以打开 Studio。
- **调用边界**。仅向可信客户端开放。服务可在当前浏览器中导航和提交表单。仅支持 HTTP、HTTPS 和 `about:blank` 导航，不提供任意脚本、上传、本地文件路径或原始命令工具。页面内容可能传给客户端使用的模型。人工接管期间收到 `PAUSED` 时先等待交还，再取完整快照。取消排队命令会跳过执行，已经发出的操作可能完成。断线后先检查结果，避免重复提交。

## 给 AI 使用

仓库提供项目技能 [browser-kit](../.agents/skills/browser-kit/SKILL.md)，包含会话选择、控件定位、结果验证、人工接管和控件挖掘。使用支持项目技能的 Codex 时，在仓库中新开对话即可尝试调用。其他项目可复制整个 `.agents/skills/browser-kit/` 到对应的项目技能目录，并确保 `browser-kit` 命令可用。

> 用 $browser-kit 检查本机当前用户的浏览器会话，继续 demo 会话，确认订单列表是否加载完成。只查看，不提交或关闭页面。

## 查命令和控制输出

查看帮助不需要启动 Chrome 或创建会话。使用 `browser-kit help --full` 查看命名会话命令和离线工具用法。用 `help --json` 获取版本化的命令清单，适合接入 Agent 或生成补全提示。

```powershell
browser-kit help snap
browser-kit fill --help
$catalog = browser-kit help --json | ConvertFrom-Json
$catalog.commands | Select-Object name, syntax, scope
browser-kit help screenshot --json
```

清单中的 min 和 max 是位置参数数量，max 为 null 表示可变长度。options 是单条命令选项，sessionOptions 是命名会话通用选项。action 表示常规控件输入动作，不能据此判断命令是否安全。例如 eval 也能修改页面。other 列出执行中心、历史和挖掘命令的用法。

在同一个已打开的命名会话中，可按需选择输出方式。

| 目标 | 命令 |
|---|---|
| 只查看标题、表格摘要、弹窗、消息及加载信号 | `browser-kit -s=demo snap --brief` |
| 取得编号和短文本，优先展示关键控件 | `browser-kit -s=demo snap --compact --limit=20` |
| 比较相同范围和额度下的变化 | `browser-kit -s=demo snap --compact --limit=20 --diff` |
| 批处理只关注异常或交接提示 | `browser-kit -s=demo wait-loading 5000 --quiet` |

- `--brief` 可搭配 `--frame`，不与 `--compact`、`--limit`、`--diff` 同用。SDK 可发送 `{cmd:'snap',brief:true}`。摘要不分配引用，也不改变上次控件快照的差异基线。人工交还后仍需执行常规 snap 才能继续写入。
- `--quiet` 只抑制命名会话命令的普通成功输出。错误、警告、需刷新、保留浏览器和人工交接信息仍以 JSON 输出。它不会阻止操作、快照更新或记录写入。脚本请检查进程退出码。标准输入的逐行 JSON 模式始终按请求返回结果。
- 命名会话的文本命令会在连接浏览器前检查选项和参数。带空格的目标请用引号包住。要填写以 `--` 开头的字面内容，可用 `browser-kit -s=demo fill e2 -- --quiet`。启动参数如 `--plugin`、`--run` 只在 open 时设置。

## 持久会话与 Studio

### 人工交接

Studio 人工接管时，命名会话的普通 CLI 操作会等待交还，并向标准错误输出一次 `PAUSED_BY_HUMAN`。可加 `--no-wait` 立即返回 `PAUSED`。SDK 以及通过命令行主动暂停的会话仍立即返回。等待期间仍可查询 status、导出 trace、resume 或 close。交还后先运行 `snap`，旧写操作遇到 `HANDOFF_REQUIRES_SNAP` 时请核对新快照再决定是否执行。

### 监控与恢复

连接失败后，若原进程已退出，或系统报告该 PID 对应进程的启动时间比状态文件的修改时间晚 1 秒以上，实时会话页可清理这条记录。系统无法确认时会保留记录。清理前会再次核对会话身份。

运行 `browser-kit sessions` 查看当前用户的命名会话及来源目录 `projectDir`。列表只返回状态摘要，不输出控制令牌、Studio 链接或步骤内容。running 表示运行中，paused 表示已暂停，legacy 表示旧版会话缺少身份信息，unavailable 表示暂时无法确认连接。列表查询不会清理记录或更改接管状态。

新版 CLI 在向新版守护进程发送命令前会先核对会话标识。遇到 SESSION_IDENTITY_MISMATCH 时停止发送命令并保留会话文件。该检查用于发现端口复用，不能代替本机访问控制。旧版会话仍可按名称操作，但不支持此检查。

当列表中 codeChanged 为 true，或命令返回 DAEMON_CODE_CHANGED，表示当前安装的程序与已启动的守护进程版本不同。DAEMON_VERSION_UNKNOWN 表示旧进程未记录版本。完成现有操作并交还控制权后，执行 close 再 open 可加载新版本。工具不会自动重启会话。版本比较覆盖包元数据、入口、lib 和 studio，不包含本地插件、测试和运行数据。

### 记录与回放

首次使用在本目录运行 `npm ci`。以下 PowerShell 命令使用随包提供的本地订单页面。请在仓库根目录按顺序运行。

```powershell
$url = ([uri](Resolve-Path ./examples/orders.html).Path).AbsoluteUri
browser-kit -s=demo open $url --plugin=./examples/orders.plugin.mjs --run=orders --shots
browser-kit -s=demo snap
$studio = (browser-kit -s=demo show | ConvertFrom-Json).studio
Start-Process $studio
```

在 Studio 点击“接管页面”，再点击预览中的“通过”。填写交还备注并点击“交还控制权”。在右侧时间线选择操作前后截图，点击“返回实时画面”退出回看。切回 PowerShell 执行以下命令。

```powershell
browser-kit -s=demo snap
browser-kit -s=demo status
browser-kit -s=demo capture
browser-kit -s=demo close
browser-kit --run=orders --report
```

- `open` 启动本地守护进程。默认无头，启动时可加 `--headed`。对已启动会话再次执行 open 只传 URL。浏览器保持运行直到 close 或页面被关闭。关闭前请先确认人工操作已完成。
- `show` 返回限本机使用的 Studio 链接，持有链接的人可以查看和接管页面，请勿分享链接及 ~/.browser-kit/.sessions 文件。Chrome 通过 CDP 推送 JPEG 帧，本机服务用带鉴权的 HTTP 流分发。多个查看窗口共用一个采集连接，慢客户端会丢帧。静止时会补帧，发现密码框、验证码框或插件隐私字段时改用遮挡截图。后台标签页和历史回看会暂停订阅。接管后可点按、滚动、向焦点控件输入文字、发送方向键及 Enter 等按键。其他独立窗口保持只读。接管窗口丢失时可用 `browser-kit -s=demo resume` 解除接管。
- 接管时可以切换标签页、右键点击、直接键入字符，中文可用输入栏发送。窗口每 15 秒续期，刷新或关闭会尝试释放控制权。异常断开 75 秒后租约到期，自动化仍暂停。点击“继续接管”或在 CLI 执行 resume。交还后先用 snap 获取新引用和 previousHandoff，此前写操作会得到 HANDOFF_REQUIRES_SNAP。
- status 默认返回最近 150 条记录。Studio 可加载更早记录，搜索只覆盖已加载内容。只有接管窗口能删除成功步骤，确认后同步当前时间线、任务归档、关键证据、启动时指定的 trace 文件及后续导出。剩余步骤保留原编号。删除失败时尝试回滚。删除不会撤销页面操作，也不会清除交接摘要、原始 JSONL、截图或独立导出。关闭后可从执行中心查看归档。
- 命名会话默认开启自动截图（`--shots` / `--auto-shot`），保存打开页面后和部分写操作前后的 JPEG，可用 `--no-auto-shot` 停用。`screenshot` 手动截图也会同步归档到执行中心。文件位于 .browser-kit/任务名/，省略 --run 时位于 .browser-kit/_local/。关闭后可用 --report 输出合并时间线，按 before 和 after 文件名打开图片。
- 截图遮挡密码框、一次性验证码输入框及插件 privateSelectors 命中的区域。普通文本、页面业务数据仍可能可见。仅在可信页面操作，使用模拟数据，按需清理本地文件。

## 判断是否打开了新页面

点击、双击或按键后，先检查返回的 `newTabs`。结果页可能延迟创建，可执行 `browser-kit -s=demo tab-list --timeout=4000`，最长等待 30000 毫秒。已有新增页时立即返回，省略超时则只列出现有页面。列表中 `active` 指示当前操作页，`added` 按页面对象判断自最近一次点击、双击或按键以来新增的页面。手动选择标签或执行 `open`、`tab-new` 后重新开始观察。即时弹窗沿用原有自动切换行为，延迟出现的页面可通过 `snap`、`tab-list` 发现，查询不会切换页面。

核对标题和地址后再用 `tab-select 索引`、`wait-for 目标` 或 `text` 检查实际结果。后台页面也可能与本次操作无关。`timedOut: true` 只表示期限内未发现新增页，同页导航也会出现这种情况，不要据此重复提交。

## 跨项目关闭与清理会话

在任意目录执行 `browser-kit sessions`，通过 `projectDir` 和 `name` 找到对应的完整 `instance` ID。会话重新启动后 ID 会变化，旧 ID 不能关闭新实例。

```bash
browser-kit kill --stale --dry-run   # 预览所有项目中已确认死亡的会话记录
browser-kit kill --stale             # 只清除这些记录，保留运行中和暂停的会话
browser-kit kill INSTANCE            # 用完整实例 ID 替换 INSTANCE，正常关闭一个会话
browser-kit kill INSTANCE --force    # 强制关闭指定实例，忽略 keep-open
browser-kit kill --all --dry-run     # 预览全部项目将受影响的会话
browser-kit kill --all --force       # 强制关闭所有项目的会话并清理死亡记录
```

范围限定在同一用户的 `BROWSER_KIT_HOME`。只处理当前目录可用 `browser-kit close-all`。全局强制关闭会中断人工接管和执行中的操作，可能丢失未保存的页面内容和最后的 Trace。清理死亡记录不会删除历史归档或截图。

`stale` 表示守护进程已退出或 PID 已被复用。`unavailable` 表示无法确认状态，连接超时不会触发清理。强制关闭通过已验证的守护进程执行，新版守护进程可绕过阻塞的命令队列。若守护进程完全无响应或身份不匹配，命令会报告失败，不会直接按 PID 杀进程。批量操作逐项返回结果，任一目标失败时退出码为 1。

## 执行中心、证据与离线回放

同一用户在任意目录运行 `browser-kit show` 都复用同一个执行中心。打开命令返回的本机链接即可查看和管理历史，请勿外发。`--port=0` 自动选择端口。首次 `browser-kit show` 返回 `reused: false` 并保持运行。后续调用返回 `reused: true` 和已运行的地址，随后退出。启动时设置的端口在该实例运行期间保持不变。可用 `--run=任务名` 打开当前目录的任务。首次启动的终端按 Ctrl+C 停止服务。实例、会话状态和项目索引位于用户目录 `~/.browser-kit`，可用环境变量 `BROWSER_KIT_HOME` 指定其他位置，请勿共享。

执行中心和实时会话默认汇总各项目，顶部可按目录筛选。不同项目的同名任务各自独立，批量管理前先选定项目。Trace、截图、任务历史和学习样本仍保存在创建会话的项目中。`run`、`mine`、`close-all` 和关闭后的 `trace` 按当前目录执行。升级后，在有旧记录的目录运行一次 `browser-kit show` 即可登记该项目，无需移动数据。

### 实时会话

点击顶部「实时会话」可查看所有已登记项目的命名会话。左侧按名称、标题、域名或状态筛选会话，单击后在右侧查看画面和详情。双击会话或点击「进入 Studio」可打开调试台。窄屏下单击在线会话直接进入 Studio。页面约每 3 秒刷新一次，仅获取选中会话的预览，切到后台后暂停轮询。预览不会写入操作历史或截图目录。旧版守护进程需要关闭后重新启动才能提供预览。

「关闭会话」会关闭该会话的所有标签页，包括设为保持打开的会话（需确认强制关闭）。只有确定进程已退出时才提供「清理记录」，清理会保留任务历史和截图。暂时连接失败的会话不会被自动清理。

### 任务与证据

在实时 Studio 时间线、执行中心和导出的离线 HTML 中，同时有操作前后截图的步骤都可以点“前后对比”。拖动滑杆同步缩放，滚动任意一侧同步查看另一侧。窄窗口下两张图上下排列，按 Esc 关闭。

命名会话自动建立独立档案。用相同的 --run 让不同角色加入任务。任务可使用 --task 指定展示名。执行中心支持搜索、筛选、收藏、设置封面、合并归档、预览存储清理建议和删除受保护范围以外的任务。回放按步骤截图展示，不会重新执行页面操作。可调整播放间隔、筛选会话和异常、对照操作前后截图、放大、编辑证据说明和人工判定。删除档案不会清除另存的 JSONL、截图和导出文件。

```powershell
browser-kit run list
browser-kit run detail orders
browser-kit run shots orders
browser-kit run finish orders --result=unknown --summary="已完成采集，待复核"
browser-kit run export orders orders.html
browser-kit run storage
```

可通过 `browser-kit run evidence orders evidence.json` 替换一组证据。先由 run shots 获取 sid、seq 和 side，按下面的格式生成文件。多会话必须指定 sid，结果使用 pass、fail 或 unknown。同一张图不能重复标记。校验失败保留原证据。

```json
[{"sid":"S-0123456789ab","seq":2,"side":"after","title":"订单已提交","result":"unknown"}]
```

手动结束前先关闭全部相关会话，已结束的任务不能继续追加。可用 `run favorite orders on` 收藏保护，`run favorite orders off` 取消，`run merge ID1 ID2` 生成独立任务。离线 HTML 自带图片和播放器，分享前请审查截图、定位器、任务名、备注及证据内容。

## Trace 和公共流程挖掘

可用 `browser-kit -s=demo inspect e1` 查看当前节点的定位依据。target.locator 是首选 CSS，target.candidates 按优先级列出候选，包含来源、总匹配数 matchCount、可见匹配数 visibleCount 和位置依赖 positional。选择器在当前文档或 Shadow Root 中实际命中该节点后才会列出。优先使用唯一匹配的非位置选择器，重复属性可结合祖先限定范围。插件选择器必须唯一命中目标。当前匹配唯一不保证刷新或换行后仍稳定。

`browser-kit -s=demo trace --md review.md` 会导出步骤、窗口切换、定位器、iframe 路径、诊断和截图文件名。拖拽保留起点 target 与终点 to。执行中心显示两端，mine 也会区分不同终点。scroll 返回 scroll.moved，Trace 在 params 中记录实际移动的帧、容器类型、轴向及滚动前后位置。到达边界时可能执行成功但 moved 为 false。旧版轨迹缺失的字段不会推测补全。

命名会话历史保存在启动会话的项目目录的 .browser-kit/.history。每个会话独立存储 session.trace.json、session.json 和 images。动作记录包括窗口、定位方式、候选选择器、唯一性、iframe 路径、异常类别和截图引用。优先选用稳定的测试属性和 ID。位置选择器可能随布局变化，使用前请复核。手工接管只记录动作种类和点击位置，不保留输入明文。页面属性、frame 名称仍可能带有业务标识，私密控件可通过插件指定 privateSelectors。

- 命名会话默认开启自动截图，--auto-shot 等同于 --shots，--no-auto-shot 可停用。`screenshot` 命令的输出也会同步归档到执行中心（不受自动截图开关影响）。--shot-dir=目录 可另存图片。启用自动截图时，操作前图在可获取坐标时标注目标框或操作点。截图失败时检查 warning。
- `--keep-open` 仅阻止常规关闭。如果宿主在任务退出时终止整个进程树，请从持续运行的外部终端预先启动会话，再让 Agent 在同一项目中接入。跨进程交接时用 `sessions` 对照原实例 ID，并用 `snap` 核对页面。若出现 `SESSION_STALE`，先核实上次操作结果。原会话无法恢复，`open` 不会替换失效实例。确认后在原目录执行 `browser-kit -s=demo close` 清理记录，再按需新建会话。
- close --force 可显式关闭保留中的会话，close --finish 尝试结束任务。--trace-file=新文件 在启动时指定额外的 JSON 轨迹文件，不覆盖已存在的路径。
- `browser-kit mine` 默认扫描本地任务，`browser-kit mine --dir=目录 --min-sessions=2 --since=14d --mark --md --out=mine.md` 输出分析报告。外部目录需要提供 *.trace.json，最多下探两层。支持 `--since=14d|24h|30m|ISO时间|last` 跳过过期文件（基于 mtime 与时间戳），`--mark` 将本次抽取时间记录到 `.browser-kit/.mine-state.json`，下次可直接用 `--since=last` 做增量抽取。
- 公共转移比例为包含相邻动作 A→B 的会话数除以含 A 的会话数。过滤快照等观察步骤后，达到最少会话数且比例至少 65% 时列入公共候选。合并任务里的重复 sessionId 只计算一次。报告还列出异常类别、CSS 兜底、手动等待和不稳定定位器。候选需要人工验证，不能视为业务断言或成功率。

## 控件识别覆盖率与漏识别候选

`browser-kit mine --controls` 统计**实际操作过的目标**。它和默认的流程挖掘分别读取控件样本和 Trace。旧 Trace 没有操作前的识别证据，不会用 CSS 次数推算漏识别。这里的覆盖率无法代表整个网站，也不代表操作达成了业务目标。

```powershell
browser-kit mine --controls
browser-kit mine --controls --min-sessions=3 --md --out=controls.md
browser-kit mine --controls --since=last --unresolved --mark
browser-kit mine --controls --prune=30d
browser-kit mine --controls --dir=./saved-samples --min-sessions=1
```

长期运行时，样本会记录当前扫描规则指纹 `ruleStamp`，`mine --controls` 会标记在较新样本中已被识别的候选（`resolvedLater: true`），加 `--unresolved` 可只查看仍未解决的漏识别候选。支持 `--since=SPAN|last` 跳过过期文件、`--mark` 更新 `.browser-kit/.mine-state.json` 水位线，以及 `--prune=30d` 清理过期的 `.jsonl` 样本文件。

CLI 默认采集。新建命名会话时用 `browser-kit -s=demo open about:blank --no-learning` 可关闭本次会话的采集，管道模式用 `browser-kit --no-learning`。JS SDK 默认不写入学习样本，调用 `launch({learning:true})` 或 `createSession(page,{learning:{dir:'./saved-samples'}})` 启用。

操作前，工具检查目标或它所属的控件是否在该帧最近一次扫描中出现，区分以下情况。

| 原因 | 含义 | 统计方式 |
|---|---|---|
| `recognized` | 已识别并展示 | 计入已识别 |
| `omitted` | 已识别，受输出额度限制未展示 | 计入已识别 |
| `unlabeled` | 已识别并展示，缺少名称 | 计入已识别 |
| `not-discovered` | 目标及祖先均未匹配当前扫描规则 | 成功操作可成为漏识别候选 |
| `not-observed` | 符合规则，但缺少同一节点的快照记录，例如刚插入的按钮 | 单独统计 |
| `hidden`、`disabled`、`offscreen`、`obscured` | 隐藏、禁用、视口外或遮挡 | 单独统计 |

只用可判断的成功样本计算 `overview.coverage`，分母为已识别数与漏识别数之和。分母为零时返回 null。失败样本单列，未解析出节点的操作没有样本。拖拽两端分别记录。Studio 点击按实际坐标查找节点，合并的连续输入只观察首次输入。

结构指纹涵盖目标、两层子元素和归一化类名，忽略元素 ID、文本及输入值，归一化数字、UUID 和常见动态状态类。语义指纹涵盖角色、类型、鼠标指针、焦点和部分 ARIA 属性的存在性。两个指纹相同的样本合并，保留操作方式和来源分布。默认至少两个独立会话都出现漏识别才进入 `candidates`。同一会话的重复点击会增加次数，但不会增加会话数。可按 `examples` 中的会话标识、序号和目标端回查。候选需人工核验，不会自动改写插件或启用新规则。

样本按会话追加到 `.browser-kit/.learning/samples/<sessionId>.jsonl`。每个文件独立于 Trace 和任务归档，删除步骤或任务不会删除样本。需要清除某次学习数据时，关闭会话后删除对应样本文件。样本只在本机保存，类名等结构信息仍可能包含业务标识，请勿公开。采集失败不会阻断操作，写入失败会在步骤中标记 `LEARNING_WRITE_FAILED`。

## Studio 控件检查与快照

在画面上方打开「更多」，可切换当前会话的自动截图、保持浏览器打开，查看并复制当前 Trace JSON，或只重连实时画面。重连不改变人工接管状态。左侧会话栏可直接关闭指定会话或清理失效记录，操作前会提示确认。

「快捷命令」支持 `snap --compact`、`inspect`、`text`、`tab-list` 和等待命令。接管后可执行点击、填写、拖拽、键盘、滚动、标签页操作、刷新和 HTTP(S) 导航。先在命令栏执行 `snap` 获取独立的 eN 编号，接管或交还后需要重新获取。例如输入 `fill "label:Full name" "Ada Lovelace"`。上下键可翻阅当前窗口最近 50 条命令，Esc 收起。命令栏不执行 shell、eval、文件上传或本地文件读写。

时间线默认跟随最新步骤。向下滚动后保留阅读位置，点击「回到最新」恢复跟随。筛选器分别统计已加载记录里的执行错误、步骤警告和保存失败。保存失败时，当前窗口能看到的记录可能没有写入磁盘。

- `wait-for e1 --state=hidden` 优先使用扫描时验证唯一的稳定属性跟踪重建后的节点。缺少可用定位器且引用失效时返回错误。点击和填写始终复核原节点与记录绑定。指定帧未出现时会继续等待。帧脱离或文档导航可能返回 `FRAME_DETACHED` 或 `FRAME_NAVIGATED`，应重新观察页面。
- `snap --frame=outer` 包含可见的嵌套子帧。动作的帧限制仍只匹配指定帧。
- `snap --diff` 的 `textChanges` 报告每帧前 32000 个可见文本字符的增删，每个方向最多 12 条，每条最多 160 字。普通输入值发生变化时控件会标记 `valueChanged`，不输出输入内容。控件变动超过 60 项，或超过 15 项且多于当前展示数的 60% 时返回完整列表，仍遵守输出额度。
- 命名会话返回裁剪、精简或增量快照时，`snapshotFile` 指向 `.browser-kit/.snapshots/会话名.json`，保存该范围未裁剪的控件和页面摘要。下一次写入会覆盖同名文件。文件可能包含业务信息，请勿共享。

### 性能基准

多步任务可以使用可选的 [Rust 客户端](../native/README.md)，启动一次 `browser-kit -s=名称 pipe` 并保持进程运行。每行发送一个 JSON 参数数组，例如 `["snap","--compact"]`。运行 `npm run native:ipc` 可对比单次 HTTP、单次 IPC 和常驻连接。

对比四种工具的快照大小、耗时、订单误操作和 Agent 任务，见[跨工具基准测试](../benchmark/README.md)。

运行 `npm run benchmark`，用本机 Chrome 和合成页面测试快照、增量扫描、点击和 JPEG 采集耗时，并比较一万条记录的时间线首屏与空增量大小。每项计时先预热再采样 10 次，结果依赖本机负载。

Studio 首次加载最近 150 条记录，之后按游标同步，删除或合并步骤时刷新已加载范围。开启自动截图后，操作前可复用 450 毫秒内同页的遮挡截图，画面刷新或文档切换会使缓存失效。操作后重新截图，后图写盘可与前图标注并行。Trace 只引用已成功写入并归档的图片。

### 体验采购台

用本地采购台体验同名控件定位。示例在内存里模拟审批，刷新页面即可重置。

```powershell
$url = ([uri](Resolve-Path ./examples/workspace.html).Path).AbsoluteUri
browser-kit -s=desk open $url --run=desk --shots
Start-Process (browser-kit -s=desk show | ConvertFrom-Json).studio
browser-kit -s=desk snap --compact
```

在 Studio 右侧选择“控件”，搜索 PO-1042，点选对应的“查看详情”。蓝框只标记位置，不会点击页面。可按编号、角色、名称、表格首列或状态过滤。时间线可按人工、CLI、失败、有截图筛选。交还后执行 snap，结束时执行 `browser-kit -s=desk close`。

### 实时画面与输入

**切换会话**。运行 `browser-kit -s=demo show`，打开返回的 Studio 链接即可从侧栏切换会话。也可以从执行中心进入。会话名只决定最先打开的页面，持有链接的人可以查看和接管当前用户的所有会话，请勿分享。切换时，原会话会释放当前窗口的接管权并保持暂停，返回后可继续接管。旧命令中的 `--workspace` 仍可使用。

**控件操作**。接管后打开“控件”，搜索并选中目标，再明确点击“点击”“双击”“右键”“悬停”或“填写”。单独选择只标记控件。填写会替换原内容，空文本会清空字段。每次动作复查节点和记录绑定，目标失效时重新选择。操作写入人工时间线，也遵守自动截图设置。连续输入在同一窗口、同一焦点节点且相邻间隔不超过 5 秒时合并为一条 insert，显示输入次数。切换焦点、其他动作或更换接管者会中断合并。原始 JSONL 和交接动作仍按实际操作记录。

**显示偏好**。页头可切换亮色和暗色，右侧下方可调整侧栏宽度。主题、侧栏布局、控件框模式和缩放比例保存在本机浏览器的显示偏好 Cookie 中，供同一主机不同端口复用。禁用 Cookie 时仅当前页面生效。此偏好不含令牌、会话名或输入内容。

- “全部控件框”显示当前视口中的控件，“悬停控件框”只显示鼠标下最小的控件。绿色 eN 对应 CLI 引用。橙色 vN 只在本次预览有效，刷新可能重新编号，不能作为 CLI 目标。接管后旧 eN 失效。覆盖层不写入目标页、截图或回放，刷新预览也不会消费 CLI 的差异基线。
- 使用加减按钮缩放，点击百分比恢复适应窗口。观看时可按 F 切换全屏，H 切换悬停框，0 适应窗口，1 按原始尺寸显示，+ 和 − 缩放。缩放范围为 25% 到 400%。接管或编辑输入框时停用这些快捷键。
- 接管时普通滚轮操作目标页。按住 Alt 滚动可上下移动本地画面，Alt + Shift 滚动可左右移动。点击画面里的输入框即可使用中文输入法，也可以用下方输入栏一次发送文字。候选框位置会根据点击、按键、滚动和输入后的光标坐标调整，自绘控件可能无法精确定位。
- 密码框、一次性验证码框及标记为隐私的输入框使用控件起点定位。输入内容不会作为按键参数写入 Trace。普通文本可能出现在截图、页面标签或摘要中，请使用模拟数据。

### 读懂快照

- 默认 JSON 快照附带 context，按 frame 汇总标题、表格列名和渲染行数、弹窗及消息。signals 可包含 modal、mask、alert。表格只统计已渲染的可见 DOM 行，虚拟列表未加载的记录不计入。
- 弹窗内控件优先，视口外和中心被挡的控件靠后。默认最多展示 85 个，单帧 200 个。用 `snap --limit=30` 调整，`--limit=0` 查看全部。省略数量见 omitted。额度只限制输出，扫描和引用仍覆盖完整控件集。Studio 检查不消耗 CLI 基线。
- `--diff` 比较上次展示的列表。排序变化可让控件进入或退出列表，removed 不一定表示节点销毁。切换页面、URL、文档、帧范围或额度后，先返回全量。SDK 使用 `{cmd:'snap',limit:30,diff:true}`。
- `snap --compact` 输出精简 lines，叠加 `--diff` 后用 +、~、- 标记新增、改变和移除。SDK 对应 `{cmd:'snap',compact:true,diff:true}`。页面摘要按当前状态给出。匿名 iframe 可用快照中的 `--frame=@frame-1` 等别名定位。
- 支持原生控件、ARIA 角色和部分 Ant Design、Element Plus 类名。显式角色优先。控件状态包括选中、展开、只读、必填、无效、禁用、遮挡等。obscured 是控件中心点的启发式判断，不能保证页面可点击。滚动或切换布局后可手动刷新。
- 标签和摘要会略去 data-private 及插件 privateSelectors 指定区域的文本。普通可见业务内容可能进入页面概览、行标签、截图或命令输出，勿在真实敏感数据上测试。

## 通用操作

### 输入策略和失败诊断

Playwright 是默认输入方式。Chromium 页面可为单次 click、dblclick、rightclick、hover、drag、fill、type、press 指定 `--input=cdp`，SDK 对应 `input:'cdp'`。两种策略共用引用和目标校验。工具不会在失败后自动重试另一种输入方式。

```powershell
browser-kit -s=demo click e1 --input=cdp
browser-kit -s=demo fill e2 "测试文字" --input=cdp
browser-kit -s=demo press Enter --input=cdp
```

默认 Playwright 和 CDP 双击都会在每次按下前复核目标节点、记录绑定和位置。若已经尝试派发首击，后续校验或派发失败会返回 `DOUBLE_CLICK_UNCERTAIN` 和 `executed: null`。第一击可能已经生效，先核实记录状态，禁止自动补点。

CDP 通过浏览器输入协议派发鼠标事件、插入文本和发送按键。拖拽要求起点、终点在同一视口中。按键支持英文字母、数字、方向键、常用编辑键及 Control、Shift、Alt、Meta 组合，复杂快捷键可用默认策略。文件上传和滚动保持原来的专用实现。

失败时查看 error、category、hint。READ_ONLY 表示只读，NOT_EDITABLE 表示目标不能填写，OCCLUDED 表示被遮挡，OFFSCREEN 表示超出视口，FOCUS_LOST 表示填写时焦点已变化。命令可能已部分执行时先核对页面，再决定是否重试。SDK 可通过导出的 diagnose(error) 获得相同诊断。

### 命令速查

下表展示持久会话命令中 `browser-kit -s=demo` 后的参数。控件编号以最新快照为准。支持编号、文本、`label:名称` 和 `css:选择器`，多处匹配会拒绝写入。指定 `--frame=MAIN` 限制在主页面，其他值按 frame 名或 URL 片段匹配。只有快照编号带业务绑定校验，按文字和 CSS 操作时以当下页面为准。

| 类别 | 用法 |
|---|---|
| 页面 | `open URL`、`reload`、`snap --diff --frame=child` |
| 鼠标 | `click e1`、`dblclick e1`、`rightclick e1`、`hover e1`、`drag e1 e2 22` |
| 表单 | `fill "label:姓名" "张三"`、`type "追加文字"`、`press Control+A`、`fill e3 -- --literal` |
| 上传 | `upload "css:input[type=file]" a.txt b.txt` 或 `upload "选择文件" a.txt` |
| 滚动 | `scroll down`、`scroll -300 --frame=child`，支持 up、left、right、top、bottom |
| 等待 | `wait 250`、`wait-loading 5000`、`wait-for "完成" --exact --state=visible --timeout=3000`、`wait-for css:.loading --state=hidden` |
| 查询 | `text --frame=child`、`text --sel=css:main --html`、`inspect e1`、`eval "document.title"` |
| 标签 | `tab-list [--timeout=毫秒]`、`tab-new URL`、`tab-select 0`、`tab-close 1`，索引从 0 开始。最后一个标签使用 close |
| 截图 | `screenshot page.png --full-page`、`screenshot item.png --sel=e2 --padding=8`、`screenshot crop.jpg --clip=0,0,640,360` |
| 记录 | `trace`、`trace --md steps.md`。持久会话正常 close 后仍可导出最近一次同名会话记录 |
| 清理 | `close` 关闭当前会话。单独执行 `browser-kit close-all` 关闭此目录全部命名会话 |

等待时间单位为毫秒，显式等待最多 30000。导航、重载、上传、点击、双击和按键后会探测可见帧的加载遮罩，包括 aria-busy、不定进度条和插件 maskSelectors。点击、双击和按键同时监听来源页的弹窗，探测窗口约 450 毫秒，其他操作通常约 300 毫秒。导航和重载时，若单帧页面已加载完成，未启用插件，未观察到数据请求或加载遮罩，且 DOM 持续 120 毫秒没有变化，等待可以提前结束。仍有遮罩时最多等待约 10 秒，超时返回 warnings。定时任务可能在安静期后才启动，可用 wait-for 或 wait-loading 确认具体结果。页面崩溃后，下次命令会尝试新建空白标签并使旧引用失效。遇到 PAGE_CRASHED 或 PAGE_REPLACED 后请重新打开目标页面并核对结果，工具不会重放原操作。

滚动优先查找可见子帧和可滚动的内部容器，再尝试文档。用 --frame 限制范围。拖拽使用鼠标插值，适用于同屏目标。inspect 不返回表单值。eval 支持页面表达式或函数，仅使用可信代码。上传会将本地文件交给目标页面。截图可能包含可见业务数据，已有同名截图会被覆盖。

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

### 自定义感知和执行

下列钩子均可异步执行。初始化钩子不依赖 detect，其他钩子按插件顺序调用。导航和弹窗切换后会重新检测。避免在摘要、控件描述或定位器中写入隐私数据。

| 钩子 | 输入和返回值 |
|---|---|
| setupContext、setupPage | 分别接收 `{context}`、`{page,context}`。每个会话初始化一次上下文，每个激活过的页面初始化一次。附加已有页面时首次使用才执行。 |
| describeControl、resolveLabel、resolveRole | 接收 `{page,frame,node,control}`。node 是 ElementHandle。返回包含 label、role、description 的对象，或单独返回标签、角色字符串。隐私控件跳过这些钩子。 |
| rankControl | 同上，返回数值加到排序得分。弹窗加 100，视口外减 10，中心被挡减 5。 |
| summarizeFrame | 接收 `{page,frame}`，返回可序列化内容，位于对应 context 项的 plugins 下。 |
| resolveTarget | 接收 `{page,frames,target,cmd}`，首个非空返回值作为 CSS 选择器。eN 始终走原生绑定校验。 |
| buildLocator | 接收 `{node,frame}`，返回原生 CSS。仅在唯一命中当前非隐私节点时用于 Trace。 |
| waitForReady | 接收 `{page,cmd}`，写操作或导航后、扫描前执行。自行设置超时。失败返回 PLUGIN_READY_FAILED 警告。 |

参见 [订单插件](../examples/orders.plugin.mjs)。在示例订单页面可以用 `click "@approve"` 定位审批按钮。使用 eN 可以额外检查记录是否已切换。

通过 SDK 创建自己的 CLI 入口，插件文件保持在业务应用内。

```js
import { createCLI } from './index.js'
import { fileURLToPath } from 'node:url'
const pluginPaths = [fileURLToPath(new URL('./examples/orders.plugin.mjs', import.meta.url))]
await createCLI({ pluginPaths }).run()
```

## 体验订单换行保护

在仓库根目录打开 PowerShell，执行以下命令。

```powershell
npm ci
npm test
$url = ([uri](Resolve-Path ./examples/orders.html).Path).AbsoluteUri
browser-kit --headed --run=orders --key=data-order-id $url
```

1. 在首份快照中找到“通过”的编号，初始为 e1。直接在浏览器点击“切换订单”，保持按钮节点不变。
2. 在工具终端输入 `click e1`，应收到 STALE_REF。页面审批记录保持为空。
3. 输入 `snap --diff` 查看新编号，再输入 `pause`。手工在浏览器点击“通过”。
4. 输入 `resume 已审批` 查看交接计数和新快照。此前所有编号均失效。不要在备注中填写秘密。
5. 输入 `close` 退出。在同一工作目录再次指定相同 run 名即可归入同一任务。执行 `browser-kit --run=orders --report` 离线查看合并时间线。

## 命令协议

交互终端支持 `open URL`、`snap`、`snap --diff`、`click e1`、`fill e2 text`、`pause`、`resume 备注`、`close`。非交互模式从标准输入逐行读取 JSON，标准输出每行一条结果。EOF 或 close 结束会话。示例使用纯本地页面。

```powershell
@'
{"cmd":"open","url":"data:text/html,<button>Hello</button>"}
{"cmd":"click","ref":"e1"}
{"cmd":"snap","diff":true}
{"cmd":"close"}
'@ | browser-kit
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
- 快照覆盖主页面和可见 iframe 中的常见控件。除控件属性外，增量快照还比较可见正文和普通输入的变化。输入值在页面内比较，快照只报告变更标记。页面在其他位置回显的文字仍可能进入正文差异。点击前先用 Playwright 试运行并复查绑定。不提供业务断言或撤销。
- --headed 模式下 pause 阻止会话命令写入，resume 分配新引用。计数只汇总人工阶段收到的 click、change 和 submit 事件，页面可影响计数，不能作为可信审计依据。仅操作本地可信页面。
- --run 可选，按会话写入当前目录 .browser-kit/任务名/*.jsonl。记录时间、序号、命令名、结果、交接统计及可选截图文件名。终端仍可能显示页面标签和备注。勿输入真实凭据。时间线只能说明工具执行情况，不能证明业务成功。
- npm 包保持 private。尚未发布。源码及依赖的再分发授权需在公开前确认。
