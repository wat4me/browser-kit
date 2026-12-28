# MCP 本机对照测试

2026-12-28T01:18:23.233Z · win32 · Node v24.11.1 · o200k_base

## 工具定义

| 服务 | 包版本 | 协议 | 工具数 | 全部字段 Token | 名称、描述与输入模式 Token |
|---|---|---|---|---|---|
| browser-kit-previous | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |
| browser-kit | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |
| playwright-mcp | 0.0.88 | 2025-06-18 | 25 | 4722 | 4073 |
| browser-kit-no-auto-shot | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |

## 快照

| 服务 | 控件数 | 模式 | 次数 | 最少带标签引用 | 输出 Token | p50 ms | p90 ms | 检测变化 |
|---|---|---|---|---|---|---|---|---|
| browser-kit-previous | 1000 | default | 8 | 85 | 1026 | 165.10 | 188.54 | — |
| browser-kit-previous | 1000 | full | 8 | 1000 | 13020 | 169.68 | 225.34 | — |
| browser-kit-previous | 1000 | unchanged (diff) | 8 | — | 52 | 112.23 | 138.70 | — |
| browser-kit-previous | 1000 | changed (diff) | 8 | — | 94 | 109.75 | 165.61 | 8/8 |
| browser-kit | 1000 | default | 8 | 85 | 1021 | 76.10 | 143.57 | — |
| browser-kit | 1000 | full | 8 | 1000 | 13015 | 101.97 | 139.18 | — |
| browser-kit | 1000 | unchanged (diff) | 8 | — | 47 | 95.50 | 145.29 | — |
| browser-kit | 1000 | changed (diff) | 8 | — | 89 | 111.05 | 155.01 | 8/8 |
| playwright-mcp | 1000 | default | 8 | 1000 | 18670 | 148.20 | 264.27 | — |
| playwright-mcp | 1000 | unchanged (refresh) | 8 | — | 18670 | 158.77 | 224.97 | — |
| playwright-mcp | 1000 | changed (refresh) | 8 | — | 18671 | 136.67 | 223.20 | 8/8 |
| browser-kit-no-auto-shot | 1000 | default | 8 | 85 | 1023 | 88.40 | 168.31 | — |
| browser-kit-no-auto-shot | 1000 | full | 8 | 1000 | 13017 | 92.91 | 167.00 | — |
| browser-kit-no-auto-shot | 1000 | unchanged (diff) | 8 | — | 49 | 64.72 | 146.43 | — |
| browser-kit-no-auto-shot | 1000 | changed (diff) | 8 | — | 91 | 77.99 | 158.86 | 8/8 |

## 五步表单任务

| 服务 | 验证通过 | 输出 Token | p50 ms | p90 ms |
|---|---|---|---|---|
| browser-kit-previous | 8/8 | 434 | 2236.95 | 2594.28 |
| browser-kit | 8/8 | 417 | 2032.42 | 2471.45 |
| playwright-mcp | 8/8 | 475 | 1524.18 | 1725.16 |
| browser-kit-no-auto-shot | 8/8 | 425 | 1597.67 | 2049.87 |

## 各步耗时中位数（ms）

| 服务 | 打开 | 操作前快照 | 填写 | 点击 | 操作后快照 |
|---|---|---|---|---|---|
| browser-kit-previous | 683.08 | 70.56 | 397.22 | 1004.45 | 53.32 |
| browser-kit | 680.99 | 46.94 | 324.51 | 985.70 | 58.71 |
| playwright-mcp | 258.47 | 17.87 | 90.44 | 1127.95 | 17.79 |
| browser-kit-no-auto-shot | 532.54 | 37.03 | 233.41 | 758.36 | 54.58 |

## 口径

- 使用常驻 stdio 连接，预热浏览器后计时。p50 为中位数，p90 取最近秩。小样本下 p90 接近最大值。
- 定义统计 tools/list 返回的工具数组，按紧凑 JSON 编码。调用只计返回文本，未计模型提示、工具输入和推理。
- Browser Kit 默认上限为 85，full 为 compact 加 limit=0。Playwright MCP 默认快照无此上限。变化检测只改首个标签。
- 五步任务为打开本地表单、快照、填写、点击和再次快照。页面必须只上报一次正确的保存事件。总耗时按每轮五次调用之和取中位数。
- lean 同时关闭自动截图和学习。no-auto-shot 和 no-learning 分别只关闭一项。其他配置沿用默认值。
- 所有页面和订单均为本地模拟。没有调用模型。
