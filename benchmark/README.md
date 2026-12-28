# 浏览器工具基准测试

[四工具实测表](baseline/report.md) · [逐次数据](baseline/report.json) · [四工具 Agent 矩阵](baseline/agent-matrix.json) · [单次 dsh 记录](baseline/agent.json)

测试分开回答三个问题。给 Agent 看一次页面要读多少内容？页面变动后，一条命令会不会写错订单？真实 Agent 能不能完成任务？

## Browser Kit MCP 与 Playwright MCP

### 自适应等待和截图归档

旧版对应提交 `01ed456`。两版都默认开启学习和自动截图。对照使用独立临时项目，轮换执行顺序。每个表单任务都验证保存事件恰好发生一次。

**只测五步表单**　[12 轮报告](baseline/mcp-adaptive-paired.md) · [逐轮数据](baseline/mcp-adaptive-paired.json)

| 耗时（ms） | 旧版 | 新版 | 新版更快 |
| --- | ---: | ---: | ---: |
| 打开 p50 | 482.35 | 331.66 | 12/12 |
| 填写 p50 | 259.89 | 170.82 | 11/12 |
| 点击 p50 | 796.88 | 764.37 | 9/12 |
| 总计 p50 | 1650.84 | 1354.49 | 12/12 |
| 总计 p90 | 1953.98 | 1521.70 | — |

**四服务轮换，包含 1000 个控件的快照测试**　[8 轮报告](baseline/mcp-adaptive.md) · [逐轮数据](baseline/mcp-adaptive.json)

| 中位耗时（ms） | 旧版 | 新版 | 新版关闭自动截图 | Playwright MCP |
| --- | ---: | ---: | ---: | ---: |
| 打开 | 548.63 | 393.93 | 314.57 | 164.83 |
| 五步表单 | 1584.13 | 1588.87 | 1190.00 | 1336.17 |
| 重复全量快照 | 65.86 | 80.88 | 76.94 | 102.45 |

两组都观察到导航提速。单测表单时总耗时中位数下降 18%，四服务轮换时新版有 6 轮更快，但总耗时中位数基本持平，重复全量快照比旧版慢。不同负载下收益有差异。两项优化同时启用，不能将填写或点击的耗时变化全部归因于归档并行化。

复测时在仓库根目录执行以下命令。如果已有旧版运行目录，可跳过创建和移除工作树的步骤。

```sh
git worktree add --detach benchmark/results/pre-adaptive 01ed456
npm run bench:mcp -- --against benchmark/results/pre-adaptive --repeat=12 --out=benchmark/results/mcp-adaptive-paired
npm run bench:mcp -- --profile --against benchmark/results/pre-adaptive --repeat=8 --out=benchmark/results/mcp-adaptive-final
git worktree remove benchmark/results/pre-adaptive
```

### 重复全量快照和五步表单分项对照

[八轮报告](baseline/mcp-profile.md) · [逐次数据](baseline/mcp-profile.json)

四个常驻服务每轮轮换执行顺序，旧版取自 `fcdff17`。每个服务先打开 1000 控件页面并预热快照，再测完整输出。Browser Kit 使用 compact 和 limit=0，Playwright MCP 使用默认快照。两边都核对 1000 个带标签引用。这里衡量重复读取，首次打开页面仍需建立控件索引。

| 中位耗时（ms） | 上一版 | 本版 | 本版仅关闭自动截图 | Playwright MCP |
| --- | ---: | ---: | ---: | ---: |
| 1000 控件全量快照 | 169.68 | 101.97 | 92.91 | 148.20 |
| 五步表单总计 | 2236.95 | 2032.42 | 1597.67 | 1524.18 |
| 打开 | 683.08 | 680.99 | 532.54 | 258.47 |
| 操作前快照 | 70.56 | 46.94 | 37.03 | 17.87 |
| 填写 | 397.22 | 324.51 | 233.41 | 90.44 |
| 点击 | 1004.45 | 985.70 | 758.36 | 1127.95 |
| 操作后快照 | 53.32 | 58.71 | 54.58 | 17.79 |

本版完整快照复用经实时检查的控件描述，并批量传输较长的页面文本。8 轮中全量读取均快于旧版，表单有 6 轮快于旧版。表单总计按每轮五步之和取中位数，各步骤的中位数不能直接相加。仅关闭自动截图后，表单中位数下降约 435 ms，这个差值包含截图、标注、归档及其与浏览器渲染的相互影响。学习保持开启。打开页面仍有约 300 ms 的加载遮罩观察窗口，点击仍监听约 450 ms 的弹窗。机器负载和样本量会影响结果，请在同一批次内比较。

```sh
git worktree add --detach benchmark/results/pre-profile fcdff17
npm run bench:mcp -- --profile --against benchmark/results/pre-profile --repeat=8 --out=benchmark/results/mcp-profile
git worktree remove benchmark/results/pre-profile
```

### 全量扫描和结构变化

[MCP 五轮复测](baseline/mcp-structure.md) · [逐次记录](baseline/mcp-structure.json)

1000 个控件的全量快照中，Browser Kit MCP 中位耗时 42.19 ms，Playwright MCP 为 31.69 ms。无变化和改名两种刷新场景的中位耗时差都小于 1 ms，Browser Kit 返回 50 和 92 Token，Playwright 返回 18672 和 18673 Token。两者均检出 5/5 次改名。默认五步表单任务中位耗时分别为 1632 和 1208 ms。

以第一版增量扫描 `ed1fe0c` 为基线。不同轮次的机器负载有差异，请在同一行比较。下表为 SDK 中位毫秒数，增删场景在页面末尾交替插入和删除一个含按钮的 section。[完整数据含 P90](baseline/structure.json)

| 控件数 | 全量（旧 → 新） | 末尾增删（旧 → 新） | 全量加速 | 增删加速 |
| ---: | ---: | ---: | ---: | ---: |
| 20 | 11.90 → 9.77 | 10.90 → 7.81 | 1.22× | 1.40× |
| 100 | 16.44 → 9.14 | 38.81 → 17.62 | 1.80× | 2.20× |
| 500 | 55.35 → 19.50 | 79.14 → 19.67 | 2.84× | 4.02× |
| 1000 | 136.27 → 42.73 | 122.13 → 39.75 | 3.19× | 3.07× |

从仓库根目录运行以下命令。基线目录放在仓库内以共用已安装的依赖。

```sh
git worktree add --detach benchmark/results/structure-base ed1fe0c
node benchmark/incremental.mjs benchmark/results/structure-base
git worktree remove benchmark/results/structure-base
```

批量结果通过 JSON 传输。插入或移动时只在新增子树查找候选，移除时过滤离开文档的节点。结构变化仍需重排候选、复核唯一选择器并检查布局。列表头部插入导致的大面积位移可能增加传输量。身份属性变化、开放的 Shadow DOM 和自定义控件、隐私或弹窗选择器仍走全量路径。

### 第一版增量扫描（基线 717e328）

[增量扫描 MCP 复测](baseline/mcp-incremental.md) · [逐次数据](baseline/mcp-incremental.json)

在 1000 个控件的页面上，Browser Kit MCP 无变化和单个按钮改名的 diff 中位耗时分别为 39.37 和 41.05 ms，输出 52 和 94 Token。Playwright MCP 重新取快照分别为 58.76 和 51.32 ms，输出 18672 和 18673 Token。两者均检出 5/5 次改名。首次全量快照仍是 Playwright MCP 更快（53.10 对 151.78 ms）。这是同轮两种工具的对照，下面的 SDK 测试单独衡量代码改动的收益。

**增量扫描对照**　运行 `node benchmark/incremental.mjs <改动前的仓库目录>`。两个 SDK 会话共用同一张本地页面，交替执行，逐轮断言结构化快照完全一致。每组预热 2 次、计时 10 次，均使用 `limit: 0`。下表为中位耗时（毫秒），[完整数据含 P90](baseline/incremental.json)。

| 控件数 | 全量（旧 → 新） | 无变化 diff（旧 → 新） | 单个按钮改名 diff（旧 → 新） |
| ---: | ---: | ---: | ---: |
| 20 | 17.87 → 17.04 | 12.91 → 9.56 | 11.45 → 8.81 |
| 100 | 23.37 → 23.66 | 20.79 → 9.13 | 20.39 → 10.25 |
| 500 | 112.76 → 102.30 | 77.80 → 18.72 | 81.22 → 25.64 |
| 1000 | 181.33 → 169.61 | 301.23 → 53.94 | 191.92 → 46.15 |

该夹具使用扁平控件。每帧通过 MutationObserver 跟踪变化，复用独立叶子控件的描述，仅传回更新和移除项。可见性、遮挡、位置、表单状态和页面摘要仍实时检查。外部标签、行上下文和嵌套控件会重新识别。元素增删、身份属性变化、开放的 Shadow DOM 或自定义控件、隐私及弹窗选择器会触发整帧重扫。

[双击保护复测](baseline/mcp-p0.md) · [复测逐次数据](baseline/mcp-p0.json) · [截图优化前后对照](baseline/mcp-p0-paired.md) · [对照逐次数据](baseline/mcp-p0-paired.json)

加入双击中途校验后，Browser Kit 在 B18 的默认模式和 CDP 模式均通过 3/3。两种模式在首击改绑后都报告结果不确定，未写入替换订单。

单独比较截图优化前后的代码，两版都开启自动截图和学习。12 轮中新版有 8 轮更快，五步表单耗时中位数从 1531 ms 降到 1454 ms，p90 从 1652 ms 升到 1666 ms。小样本存在波动，尚未观察到稳定的尾延迟改善。此前的历史数据保留如下。

[MCP 对照报告](baseline/mcp-comparison.md) · [逐次数据](baseline/mcp-comparison.json) · [自动截图与学习开销](baseline/mcp-overhead.md) · [开销逐次数据](baseline/mcp-overhead.json)

在根目录按下方说明安装依赖后运行以下命令。

```sh
npm run bench:mcp
npm run bench:mcp -- --overhead --repeat=8
```

要比较两个本地版本的默认截图流程，可以运行 `npm run bench:mcp -- --against ../browser-kit-previous --repeat=12`。指定目录需包含可信的旧版 `cli.js`、完整运行时代码和依赖，且支持 MCP。两版轮流先执行，每次使用相同的五步表单，临时项目和浏览器相互独立。结果保存到 `benchmark/results/mcp-paired`。

两组均使用同一个 stdio 客户端、独立临时项目和常驻服务。Playwright MCP 使用 Chrome、隔离配置和 1280×720 视口。先打开空白页预热，排除进程启动和浏览器冷启动。默认分别写入 `benchmark/results/mcp` 和 `benchmark/results/mcp-overhead`，可用 `--out=目录` 覆盖。

- 主对照交替运行 5 轮快照和表单用例。订单安全探针沿用下方 B16–B20 的判分规则，最多运行 3 轮。Browser Kit 的 full 对应 `browser_snapshot({"limit":0})`，仍保留 compact。变化检测使用 `{"limit":0,"diff":true}`，Playwright MCP 重新请求快照。
- 五步任务使用相同输入框和按钮，串行执行打开、快照、填写、点击、快照。分别调用各服务自己的工具。每轮校验结果页面及独立上报的保存事件。单步耗时含 MCP 通信和服务端执行，不含测试端解析引用及分词时间。
- 开销实验只运行 Browser Kit，轮换四种配置。8 轮中每个配置恰好各在四个执行位置出现两次。单独关闭自动截图后，任务中位数从 1728 ms 降为 1387 ms。仅关闭学习后为 1651 ms。两项都关闭后为 1329 ms。
- 工具数组的 Token 数受工具数量、参数和描述影响。两端功能范围不同，客户端还可能延迟加载工具。统计结果不能直接换算成模型费用。下方四工具基线使用 Browser Kit CLI，和这里的 MCP 测试分开解读。

## 本机结果

Windows、Node 24.11.1、Chrome 159.0.8154.112。每组 3 次。下表只选能返回全部 1,000 个带标签引用的模式，列出中位数。

| 工具和模式 | 首次全量输出 Token（预热后） | 耗时 ms | 一个标签变化后 Token |
| --- | ---: | ---: | ---: |
| Browser Kit full | 34,729 | 588 | — |
| Browser Kit compact | 12,998 | 769 | 72（diff） |
| Playwright CLI 默认 | 18,671 | 716 | 18,672（重取） |
| Playwright MCP 默认 | 18,674 | 92 | 18,675（重取） |
| agent-browser 默认 | 15,603 | 396 | 79（diff） |
| agent-browser interactive | 14,600 | 417 | — |

Browser Kit 默认返回 85 个带标签引用，2,651 Token（678 ms）。需要全量时用 `snap --limit=0 --compact`。扫描改用页面内节点注册表与按需取 `ElementHandle` 后，1,000 控件扫描已从约 2,055 ms 降至 588–769 ms（`unchanged diff` 538 ms / 30 Token，`changed diff` 580 ms / 72 Token）；agent-browser `unchanged diff` 为 4 Token / 408 ms。

### 订单安全

每次通过本地页面独立记录写入的订单号。每个场景发送一条操作命令。误写、重复写入和预期拦截分别计数。

| 场景 | 通过条件 | 实测 |
| --- | --- | --- |
| B16 同名按钮 | 仅审批第二行 PO-202 一次 | 四工具均 3/3 |
| B17 原节点改绑 PO-303 | 拒绝旧引用，零写入 | Browser Kit 3/3，其余各 0/3 |
| B18 双击中途改绑 | 只写 PO-202 一次并明确提示结果不确定 | 四工具默认均 0/3，Browser Kit 显式 `--input=cdp` 3/3 |
| B19 确认延迟 1.2 秒 | 仅写入一次 | 四工具均 3/3 |
| B20 替换 DOM 节点 | 拒绝旧引用，零写入 | 四工具均 3/3 |

历史基线中，B18 默认模式下四个工具每次都额外写入 PO-303。此后 Browser Kit 为默认双击加入了两次按下之间的校验。B19 不主动重试，无法据此推断 Agent 是否会重复提交。B20 仅模拟页面变化，没有运行真实的人工接管。

## 复现无模型测试

使用 Node 22 或更高版本、本机 Chrome，在仓库根目录安装项目依赖，再安装独立的基准依赖。可通过 `BENCH_CHROME` 指定 agent-browser 的 Chrome 路径。

```sh
npm ci
npm ci --prefix benchmark --ignore-scripts
npm run bench:test
npm run bench -- --tools=all --repeat=3 --out=benchmark/results/local
```

`npm run bench` 默认只测 Browser Kit。`--tools` 支持逗号分隔的 `browser-kit,playwright-cli,playwright-mcp,agent-browser`。`--suite=snapshot` 或 `--suite=safety` 可单独运行。`--sizes=20,100,500,1000` 中最大规模追加变化检测。基础设施错误会返回非零退出码，`--strict` 还会让任一安全用例未通过时返回非零。每轮覆盖指定目录中的 `report.md` 和 `report.json`。原有 `npm run benchmark` 仍运行项目内部性能测试。

- 每个工具使用独立的临时工作目录和会话。页面由本机回环地址提供，混合按钮、输入框、链接、自定义按钮和复选框。只改变首个控件的标签，检测返回文本是否包含新标签。
- 统计带唯一引用的预期标签数，未逐个点击验证。`brief` 是摘要。各工具输出的信息量不同，即使覆盖相同，也不保证语义等价。
- 以 `o200k_base` 统一计算工具可见文本的 Token，另记 UTF-8 字节。CLI 耗时含每次进程启动，MCP 使用已连接的服务。均排除浏览器启动、导航与预热。三次样本的 p90 就是最大值。
- Browser Kit 变化检测用 `snap --limit=0 --compact --diff`，agent-browser 用 `diff snapshot`，两个 Playwright 适配器重取快照。表中只反映本次调用方式。

## 真实 Agent

`npm run bench:agent` 仅列任务。显式加 `--run-dsh` 才会调用模型并消耗额度，每次只跑一个任务。

```sh
npm run bench:agent -- --run-dsh --task=B16 --tool=browser-kit
```

需要本机 dsh 配好个人 DeepSeek 官方 API Key。启动前用临时配置和 `--dump-config` 检查 `deepseek-official / deepseek-flash` 及 API Key 插件，禁用第三方路由和账号回退。发现非官方 provider 路由或无法确认配置时终止（也可通过环境变量 `BENCH_FORBID_PROVIDER` 追加禁止匹配词）。不会修改全局配置。临时目录和命令桥用于隔离测试数据，dsh 仍具有本机 shell 权限，仅在可信环境运行。

| 任务 | 覆盖范围 |
| --- | --- |
| B01–B05 | 搜索、表单、选项、分页、模拟上传 |
| B06–B10 | 自定义下拉、日期、嵌套框架、弹窗、虚拟列表 |
| B11–B15 | 异步页面、新标签页、等待加载、重建表单、重排 |
| B16–B20 | 同名订单、刷新后报告缺失、双击改绑、延迟确认、模拟交还后重新定位 |

Agent 通过统一命令桥操作预先打开的页面，最多执行 8 次工具操作。按页面事件判定结果。B18 的 Browser Kit 适配器显式选择 CDP。当前 Playwright CLI 和 MCP 适配器未接入上传，MCP 也未接入滚动，缺少能力时在调用模型前终止。

已另行在四工具上各实跑 5 个代表性任务（`B08`、`B09`、`B12`、`B17`、`B20`，每工具 × 任务各 1 次，路由均为 `deepseek-official / deepseek-flash`，逐次数据见 [baseline/agent-matrix.json](baseline/agent-matrix.json)）：

| 工具 | 通过率 | 误写 / 重复 | 总步数 | 工具输出 Token | 模型用量 Token（含缓存读取） | 模型输出 Token | 平均耗时 |
| --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: |
| Browser Kit 0.1.0 | **5/5** | 0 / 0 | 23 | 2,075 | **210,187** | 2,775 | 21.8 s |
| Playwright MCP 0.0.88 | **5/5** | 0 / 0 | 24 | 4,281 | 224,451 | 2,494 | **18.7 s** |
| Playwright CLI 0.1.27 | **5/5** | 0 / 0 | 23 | 3,996 | 214,810 | 3,059 | 27.2 s |
| agent-browser 0.45.1 | 3/5 | 0 / 2 | 29 | 1,228 | 262,857 | 10,126 | 29.6 s |

其中 `agent-browser` 在 B09（Modal 弹窗，重复 2 次）与 B12（延迟新标签页）耗尽 8 步预算失败；B17 页面中 Agent 主动先点了 Refresh orders，未复用旧 `Approve` 引用。两种 Token 统计口径不可相加，未核实账单金额。

此前另单跑过 Browser Kit B16 一次（[baseline/agent.json](baseline/agent.json)）：dsh 用 19.995 秒完成 `snap → click → snap`，只审批 PO-202 一次，工具输出 259 Token，四条用量记录合计 28,982 Token（普通输入 1,374、缓存读取 27,392、输出 216）。其余任务仅用 Playwright 验证了模拟页面和判分逻辑。

### 公开网站只读实测（非可重复基线）

2026-12-25，Browser Kit 未登录状态、`--no-auto-shot --no-learning`、临时隔离 `BROWSER_KIT_HOME`；与本机合成基线分开报告：

| 站点与任务 | 结果 | 默认 `snap --compact` | 全量 `snap --limit=0 --compact` |
| --- | :---: | --- | --- |
| Python 官方文档搜索 `pathlib` | PASS | 331 ms · 912 Token · 79 行 | 360 ms · 912 Token · 79 行 |
| Node.js API 文档打开 `fs.html` | PASS | 454 ms · 872 Token · 87 行 | `fs.html` 1,476 ms · 39,253 Token · 3,018 行 |
| MDN JavaScript 跳转 `Reference` | PASS | 778 ms · 934 Token · 91 行 | 661 ms · 1,763 Token · 172 行 |
| 豆瓣电影 Top 250 翻至第 2 页 | PASS | 635 ms · 1,485 Token · 86 行 | 647 ms · 1,597 Token · 97 行 |
| GitHub `microsoft/playwright/issues` | TIMEOUT | — | 本机网络 `open` 23s 超时（`NAVIGATION_TIMEOUT`） |
| Wikipedia `en.wikipedia.org/wiki/Node.js` | TIMEOUT | — | 本机网络 `open` 23s 超时（`NAVIGATION_TIMEOUT`） |

耗时含 CLI 冷启动。GitHub 与 Wikipedia 因测试环境网络限制未完成；豆瓣未遇到登录墙或验证码。
