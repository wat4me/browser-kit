# 浏览器工具基准测试

[四工具实测表](baseline/report.md) · [逐次数据](baseline/report.json) · [四工具 Agent 矩阵](baseline/agent-matrix.json) · [单次 dsh 记录](baseline/agent.json)

测试分开回答三个问题。给 Agent 看一次页面要读多少内容？页面变动后，一条命令会不会写错订单？真实 Agent 能不能完成任务？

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

B18 默认模式下，四个工具每次都额外写入 PO-303（本次均在同一轮四工具基线中实测）。B19 不主动重试，无法据此推断 Agent 是否会重复提交。B20 仅模拟页面变化，没有运行真实的人工接管。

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
