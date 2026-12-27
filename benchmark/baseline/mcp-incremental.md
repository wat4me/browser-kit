# MCP 本机对照测试

2026-12-27T14:50:31.426Z · win32 · Node v24.11.1 · o200k_base

## 工具定义

| 服务 | 包版本 | 协议 | 工具数 | 全部字段 Token | 名称、描述与输入模式 Token |
|---|---|---|---|---|---|
| browser-kit | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |
| playwright-mcp | 0.0.88 | 2025-06-18 | 25 | 4722 | 4073 |
| browser-kit-lean | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |

## 快照

| 服务 | 控件数 | 模式 | 次数 | 最少带标签引用 | 输出 Token | p50 ms | p90 ms | 检测变化 |
|---|---|---|---|---|---|---|---|---|
| browser-kit | 20 | default | 5 | 20 | 280 | 23.68 | 36.78 | — |
| browser-kit | 20 | full | 5 | 20 | 280 | 30.87 | 39.11 | — |
| playwright-mcp | 20 | default | 5 | 20 | 443 | 8.07 | 18.24 | — |
| browser-kit | 100 | default | 5 | 85 | 1026 | 50.69 | 94.82 | — |
| browser-kit | 100 | full | 5 | 100 | 1192 | 41.24 | 85.67 | — |
| playwright-mcp | 100 | default | 5 | 100 | 1930 | 16.96 | 26.48 | — |
| browser-kit | 500 | default | 5 | 85 | 1026 | 86.71 | 172.33 | — |
| browser-kit | 500 | full | 5 | 500 | 6320 | 113.52 | 194.50 | — |
| playwright-mcp | 500 | default | 5 | 500 | 9371 | 30.92 | 75.50 | — |
| browser-kit | 1000 | default | 5 | 85 | 1026 | 147.56 | 289.80 | — |
| browser-kit | 1000 | full | 5 | 1000 | 13020 | 151.78 | 266.73 | — |
| browser-kit | 1000 | unchanged (diff) | 5 | — | 52 | 39.37 | 51.56 | — |
| browser-kit | 1000 | changed (diff) | 5 | — | 94 | 41.05 | 87.33 | 5/5 |
| playwright-mcp | 1000 | default | 5 | 1000 | 18672 | 53.10 | 113.47 | — |
| playwright-mcp | 1000 | unchanged (refresh) | 5 | — | 18672 | 58.76 | 152.68 | — |
| playwright-mcp | 1000 | changed (refresh) | 5 | — | 18673 | 51.32 | 111.00 | 5/5 |

## 五步表单任务

| 服务 | 验证通过 | 输出 Token | p50 ms | p90 ms |
|---|---|---|---|---|
| playwright-mcp | 5/5 | 470 | 1310.84 | 1348.01 |
| browser-kit-lean | 5/5 | 406 | 1239.27 | 1269.05 |
| browser-kit | 5/5 | 439 | 1629.05 | 1822.05 |

## 各步耗时中位数（ms）

| 服务 | 打开 | 操作前快照 | 填写 | 点击 | 操作后快照 |
|---|---|---|---|---|---|
| playwright-mcp | 139.89 | 8.65 | 51.67 | 1075.93 | 6.97 |
| browser-kit-lean | 415.48 | 19.53 | 125.32 | 645.91 | 20.48 |
| browser-kit | 503.01 | 23.58 | 228.37 | 819.66 | 16.94 |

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
