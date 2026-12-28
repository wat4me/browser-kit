# MCP 本机对照测试

2026-12-28T01:39:04.052Z · win32 · Node v24.11.1 · o200k_base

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
| browser-kit-previous | 1000 | default | 8 | 85 | 1022 | 53.80 | 152.09 | — |
| browser-kit-previous | 1000 | full | 8 | 1000 | 13016 | 65.86 | 110.93 | — |
| browser-kit-previous | 1000 | unchanged (diff) | 8 | — | 48 | 52.42 | 106.50 | — |
| browser-kit-previous | 1000 | changed (diff) | 8 | — | 90 | 71.43 | 139.41 | 8/8 |
| browser-kit | 1000 | default | 8 | 85 | 1024 | 56.76 | 118.94 | — |
| browser-kit | 1000 | full | 8 | 1000 | 13018 | 80.88 | 109.45 | — |
| browser-kit | 1000 | unchanged (diff) | 8 | — | 50 | 65.23 | 100.42 | — |
| browser-kit | 1000 | changed (diff) | 8 | — | 92 | 88.25 | 108.31 | 8/8 |
| playwright-mcp | 1000 | default | 8 | 1000 | 18673.5 | 102.45 | 137.00 | — |
| playwright-mcp | 1000 | unchanged (refresh) | 8 | — | 18673.5 | 102.20 | 119.74 | — |
| playwright-mcp | 1000 | changed (refresh) | 8 | — | 18674.5 | 98.20 | 120.63 | 8/8 |
| browser-kit-no-auto-shot | 1000 | default | 8 | 85 | 1022 | 55.52 | 87.32 | — |
| browser-kit-no-auto-shot | 1000 | full | 8 | 1000 | 13016 | 76.94 | 97.25 | — |
| browser-kit-no-auto-shot | 1000 | unchanged (diff) | 8 | — | 48 | 55.32 | 115.22 | — |
| browser-kit-no-auto-shot | 1000 | changed (diff) | 8 | — | 90 | 66.89 | 112.66 | 8/8 |

## 五步表单任务

| 服务 | 验证通过 | 输出 Token | p50 ms | p90 ms |
|---|---|---|---|---|
| browser-kit-previous | 8/8 | 421 | 1584.13 | 2562.93 |
| browser-kit | 8/8 | 427 | 1588.87 | 1993.49 |
| playwright-mcp | 8/8 | 465 | 1336.17 | 1457.68 |
| browser-kit-no-auto-shot | 8/8 | 421 | 1190.00 | 1545.14 |

## 各步耗时中位数（ms）

| 服务 | 打开 | 操作前快照 | 填写 | 点击 | 操作后快照 |
|---|---|---|---|---|---|
| browser-kit-previous | 548.63 | 29.69 | 233.12 | 757.56 | 30.11 |
| browser-kit | 393.93 | 32.83 | 224.22 | 853.13 | 30.95 |
| playwright-mcp | 164.83 | 11.21 | 61.83 | 1089.91 | 9.39 |
| browser-kit-no-auto-shot | 314.57 | 27.94 | 138.62 | 669.72 | 30.77 |

## 口径

- 使用常驻 stdio 连接，预热浏览器后计时。p50 为中位数，p90 取最近秩。小样本下 p90 接近最大值。
- 定义统计 tools/list 返回的工具数组，按紧凑 JSON 编码。调用只计返回文本，未计模型提示、工具输入和推理。
- Browser Kit 默认上限为 85，full 为 compact 加 limit=0。Playwright MCP 默认快照无此上限。变化检测只改首个标签。
- 五步任务为打开本地表单、快照、填写、点击和再次快照。页面必须只上报一次正确的保存事件。总耗时按每轮五次调用之和取中位数。
- lean 同时关闭自动截图和学习。no-auto-shot 和 no-learning 分别只关闭一项。其他配置沿用默认值。
- 所有页面和订单均为本地模拟。没有调用模型。
