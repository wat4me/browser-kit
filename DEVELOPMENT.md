# Browser Kit 开发指南

## 回归要求

命名会话按工作目录隔离，不同项目可复用同一名称。`sessions` 与执行中心跨项目展示会话，Studio 按实例 ID 切换或关闭目标。旧实例 ID 不能命中同名的新会话。`close-all` 只作用于当前项目。跨项目清理见 [中文指南](docs/guide.zh-CN.md#跨项目关闭与清理会话)。

改动前阅读 [AGENTS.md](AGENTS.md) 和 [安全与隐私说明](SECURITY.md)。使用 Node.js 22+ 和 Chrome，在仓库根目录运行以下命令。

```sh
npm ci
node --test test/global.test.js test/kill.test.js test/sessions.test.js
npm test
```

手工复测使用临时项目和独立的 `BROWSER_KIT_HOME`。不要提交真实会话记录、控制链接、截图、输入明文或本机配置。

## 下一阶段

以下是开发计划。先用可重复的本地页面证明问题，再验证修复。公开网站用于补充验证，不依赖固定排名、控件编号或响应时间。

### P0 · 操作安全与会话连续性

1. **CDP 双击时重新校验业务记录**。[当前实现](lib/input.js)在双击循环之前校验记录。用同一个按钮在首击后切换行键，确认第二击不会命中新记录。每次按下前复核节点、行键和位置。若已发出第一击，返回部分执行或不确定状态，避免自动重试。在[输入测试](test/input.test.js)中覆盖正常双击和行复用两条路径。
2. **验证宿主退出后的会话存续**。Windows 下由 dsh headless 启动的会话在任务结束后失联，单独加 `--keep-open` 复测仍为 `stale`。外部终端预先启动、交给 dsh 操作的会话则能继续读取。当前 `--keep-open` 只控制关闭请求。对照普通终端、dsh 和外部预启动三种方式，记录父进程、守护进程和浏览器退出顺序，再决定是否需要独立宿主。验收时从第二个进程核对原实例 ID、页面状态和 Studio 接管能力。无法保留时明确报告限制，避免静默创建空白会话。
3. **识别延迟打开的标签页**。B 站搜索按 Enter 后，结果页已创建，首页仍是当前页。原任务重复点击搜索且等待超时。检查[动作处理](index.js)与[等待逻辑](lib/runtime.js)，覆盖即时弹窗、延迟新页、后台新页和同页导航。验收要求能区分新增页和原活动页，即使没有自动切换也能发现目标，避免重复提交和抢占人工操作的页面。

### P1 · 页面感知与 Agent 决策

| 观察 | 改进与验收 |
| --- | --- |
| GitHub 筛选和进入详情后，URL 已变而正文仍旧。首次打开超时还收到了检查遮罩的通用提示。 | 分开诊断导航超时、遮挡和内容未更新。用延迟替换列表的测试页验证路由变化与正文变化能分别感知。支持等待目标标题、行或状态，避免统一加长固定等待。 |
| Python 文档搜索页初始截图为空。独立复跑发现 URL 已带查询词，等待后结果自行出现。 | 在快照或动作结果中提供当前标签、标题及导航变化。默认省略敏感 URL 参数，避免在 Trace 中新增输入内容。验证 Agent 可以等待结果而不重复填表。 |
| B 站搜索图标需要 CSS 定位，记录为 `not-discovered`。 | 按[规则演进流程](.agents/skills/browser-kit/references/evolution.md)核验样本。为非原生按钮增加通用正反例，排除装饰图标和普通容器。验证已识别按钮不会重复编号。 |
| Agent 在原标签页等待，或看到空差异后重新操作。 | 更新 [Skill](.agents/skills/browser-kit/SKILL.md)。提交后先用 `tab-list` 核对页面，再按需使用 `wait-for`、`snap` 和 `text`。仅在确认可安全重复的只读页面考虑重载。写操作结果不明时先核实，不自动重放。 |

### P2 · 大页面快照

豆瓣电影分页和详情核验用 5 条已记录命令完成，但 Agent 直接读取单行快照文件时遇到输出截断。评估按角色、关键词或区域筛选控件。验收时用长列表核对匹配数量、裁剪提示和原有引用的稳定性。只读筛选不能意外改变后续差异基线。

## P0 回归记录

- `test/input.test.js` 覆盖 CDP 正常双击、悬停换行和首击换行。后者要分别验证引用、CSS 和文本定位，且第二条记录收到零次点击。
- `test/tabs.test.js` 覆盖即时弹窗、Enter 延迟开页、后台新页和同页导航。只有即时弹窗沿用原有跟随逻辑。`tab-list --timeout=4000` 用页面对象区分新旧标签，不按标题或 URL 去重。
- `test/host.test.js` 用不同进程启动、复查、接管和关闭。`test/kill.test.js` 用已退出的进程模拟失效记录，验证 `snap` 和 `open` 都不会悄悄替换旧实例。

### Windows 宿主对照

在全新的临时目录内运行以下命令，每组使用不同目录。脚本固定使用目录内的 `.probe-home`，不读取日常会话。启动阶段记录宿主、启动器、守护进程及 Chrome 的 PID，检查阶段核对原实例 ID、仅存于页面内存的标记及 Studio 接管和交还。不在终端打印令牌或链接。

```powershell
# 在仓库根目录解析脚本路径，随后进入本组的临时目录
$probe = (Resolve-Path .\test\host-probe.mjs).Path
$dir = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
Set-Location -LiteralPath $dir.FullName
node $probe start
# 等待被测宿主退出，在另一个终端回到同一临时目录
node $probe check
node $probe stop
```

普通终端组在终端执行 start。任务内启动组在 dsh headless 任务内执行 start，任务结束后从外部终端执行 check。外部预启动组在外部终端执行 start，在 dsh 任务内执行 check，任务结束后从外部终端再次执行 check。检查结束后只停止本组实例。对照 probe.json 中记录的 PID 与进程退出时间，无法观察退出顺序时保留未知。

本轮 Windows 对照中，PowerShell 后台作业和启动器退出后，守护进程与 Chrome 仍存活，外部检查成功。两组真实 dsh headless 探针结果如下。

| 启动方式 | 任务内 | 宿主退出后 |
| --- | --- | --- |
| dsh 内启动 | 已进入启动器并登记项目，未写出实例 ID | 无可验证的会话记录，守护进程和 Chrome 的退出顺序未知 |
| 外部预启动 | 检查返回 `EPERM`，未确定触发的系统调用 | 守护进程与 Chrome 存活，原实例 ID、页面标记和 Studio 接管均验证通过 |

上述 dsh 结果采集于 PID 权限兼容改动之前。拒绝 PID 探测的场景已用本地模拟测试覆盖，仍需在 dsh 内确认实际失败位置。当前证据不能证明 dsh 一定终止进程树，也不能证明独立宿主是必要方案。

## 公开站点复测

每个任务使用独立会话和任务 ID，记录由 Agent 创建还是外部预先启动。只操作公开页面，遇登录墙或验证码停止。区分 Agent 自述、命令记录和独立复核。任务结束后从另一个进程核验状态，保留脱敏结论，再清理本次测试实例。

| 入口 | 复测路径 | 结果核对 |
| --- | --- | --- |
| [豆瓣电影](https://movie.douban.com/top250) | 分页到第二页，进入第一项详情 | 排名、标题和详情一致 |
| [Python 文档](https://docs.python.org/3/) | 搜索 `itertools.groupby`，打开匹配项 | 正文签名与目标锚点一致 |
| [哔哩哔哩](https://www.bilibili.com/) | 搜索公开关键词，按最多播放排序 | 新标签页、排序选中态及首张非广告卡片一致 |
| [GitHub Issues](https://github.com/microsoft/playwright/issues) | 切换 Closed，进入第一条非置顶记录 | 列表和详情的编号、标题及关闭状态一致 |
