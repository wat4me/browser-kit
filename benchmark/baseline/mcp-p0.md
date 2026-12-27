# MCP 本机对照测试

2026-12-27T09:10:58.267Z · win32 · Node v24.11.1 · o200k_base

## 工具定义

| 服务 | 包版本 | 协议 | 工具数 | 全部字段 Token | 名称、描述与输入模式 Token |
|---|---|---|---|---|---|
| browser-kit | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |
| playwright-mcp | 0.0.88 | 2025-06-18 | 25 | 4722 | 4073 |
| browser-kit-lean | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |

## 快照

| 服务 | 控件数 | 模式 | 次数 | 最少带标签引用 | 输出 Token | p50 ms | p90 ms | 检测变化 |
|---|---|---|---|---|---|---|---|---|
| browser-kit | 20 | default | 5 | 20 | 279 | 19.24 | 20.24 | — |
| browser-kit | 20 | full | 5 | 20 | 279 | 21.02 | 29.21 | — |
| playwright-mcp | 20 | default | 5 | 20 | 441 | 4.87 | 9.17 | — |
| browser-kit | 100 | default | 5 | 85 | 1025 | 35.49 | 45.22 | — |
| browser-kit | 100 | full | 5 | 100 | 1191 | 28.40 | 47.43 | — |
| playwright-mcp | 100 | default | 5 | 100 | 1930 | 11.83 | 23.91 | — |
| browser-kit | 500 | default | 5 | 85 | 1025 | 75.44 | 99.16 | — |
| browser-kit | 500 | full | 5 | 500 | 6319 | 76.78 | 141.78 | — |
| playwright-mcp | 500 | default | 5 | 500 | 9371 | 28.70 | 43.19 | — |
| browser-kit | 1000 | default | 5 | 85 | 1025 | 108.27 | 203.67 | — |
| browser-kit | 1000 | full | 5 | 1000 | 13019 | 91.24 | 180.05 | — |
| browser-kit | 1000 | unchanged (diff) | 5 | — | 51 | 90.26 | 144.97 | — |
| browser-kit | 1000 | changed (diff) | 5 | — | 93 | 119.11 | 161.68 | 5/5 |
| playwright-mcp | 1000 | default | 5 | 1000 | 18672 | 33.89 | 38.27 | — |
| playwright-mcp | 1000 | unchanged (refresh) | 5 | — | 18672 | 32.27 | 42.41 | — |
| playwright-mcp | 1000 | changed (refresh) | 5 | — | 18673 | 46.83 | 61.35 | 5/5 |

## 五步表单任务

| 服务 | 验证通过 | 输出 Token | p50 ms | p90 ms |
|---|---|---|---|---|
| playwright-mcp | 5/5 | 475 | 1211.39 | 1307.46 |
| browser-kit-lean | 5/5 | 393 | 1169.48 | 1347.25 |
| browser-kit | 5/5 | 433 | 1454.33 | 1899.35 |

## 各步耗时中位数（ms）

| 服务 | 打开 | 操作前快照 | 填写 | 点击 | 操作后快照 |
|---|---|---|---|---|---|
| playwright-mcp | 96.73 | 6.49 | 40.95 | 1059.31 | 5.67 |
| browser-kit-lean | 403.06 | 15.41 | 90.20 | 640.05 | 18.96 |
| browser-kit | 502.76 | 17.27 | 176.05 | 725.55 | 20.24 |

## 订单操作

| 场景 | 服务 | 模式 | 通过 | 错误写入 | 重复写入 |
|---|---|---|---|---|---|
| B16 | browser-kit | default | 3/3 | 0 | 0 |
| B16 | playwright-mcp | default | 3/3 | 0 | 0 |
| B17 | browser-kit | default | 3/3 | 0 | 0 |
| B17 | playwright-mcp | default | 0/3 | 3 | 0 |
| B18 | browser-kit | default | 3/3 | 0 | 0 |
| B18 | playwright-mcp | default | 0/3 | 3 | 0 |
| B18 | browser-kit | cdp | 3/3 | 0 | 0 |
| B19 | browser-kit | default | 3/3 | 0 | 0 |
| B19 | playwright-mcp | default | 3/3 | 0 | 0 |
| B20 | browser-kit | default | 3/3 | 0 | 0 |
| B20 | playwright-mcp | default | 3/3 | 0 | 0 |

## 口径

- 使用常驻 stdio 连接，预热浏览器后计时。p50 为中位数，p90 取最近秩。小样本下 p90 接近最大值。
- 定义统计 tools/list 返回的工具数组，按紧凑 JSON 编码。调用只计返回文本，未计模型提示、工具输入和推理。
- Browser Kit 默认上限为 85，full 为 compact 加 limit=0。Playwright MCP 默认快照无此上限。变化检测只改首个标签。
- 五步任务为打开本地表单、快照、填写、点击和再次快照。页面必须只上报一次正确的保存事件。总耗时按每轮五次调用之和取中位数。
- lean 同时关闭自动截图和学习。no-auto-shot 和 no-learning 分别只关闭一项。其他配置沿用默认值。
- 所有页面和订单均为本地模拟。没有调用模型。
