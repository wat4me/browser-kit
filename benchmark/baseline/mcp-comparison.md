# MCP 本机对照测试

2026-12-26T08:10:47.993Z · win32 · Node v24.11.1 · o200k_base

## 工具定义

| 服务 | 包版本 | 协议 | 工具数 | 全部字段 Token | 名称、描述与输入模式 Token |
|---|---|---|---|---|---|
| browser-kit | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |
| playwright-mcp | 0.0.88 | 2025-06-18 | 25 | 4722 | 4073 |
| browser-kit-lean | 0.1.0 | 2025-06-18 | 21 | 2076 | 2076 |

## 快照

| 服务 | 控件数 | 模式 | 次数 | 最少带标签引用 | 输出 Token | p50 ms | p90 ms | 检测变化 |
|---|---|---|---|---|---|---|---|---|
| browser-kit | 20 | default | 5 | 20 | 273 | 26.23 | 28.34 | — |
| browser-kit | 20 | full | 5 | 20 | 273 | 25.52 | 35.91 | — |
| playwright-mcp | 20 | default | 5 | 20 | 443 | 9.48 | 11.07 | — |
| browser-kit | 100 | default | 5 | 85 | 1019 | 58.88 | 61.90 | — |
| browser-kit | 100 | full | 5 | 100 | 1185 | 49.48 | 61.33 | — |
| playwright-mcp | 100 | default | 5 | 100 | 1931 | 17.49 | 25.01 | — |
| browser-kit | 500 | default | 5 | 85 | 1019 | 117.99 | 149.58 | — |
| browser-kit | 500 | full | 5 | 500 | 6313 | 164.70 | 167.58 | — |
| playwright-mcp | 500 | default | 5 | 500 | 9370 | 48.66 | 49.52 | — |
| browser-kit | 1000 | default | 5 | 85 | 1019 | 208.73 | 225.00 | — |
| browser-kit | 1000 | full | 5 | 1000 | 13013 | 196.53 | 216.99 | — |
| browser-kit | 1000 | unchanged (diff) | 5 | — | 45 | 187.66 | 235.33 | — |
| browser-kit | 1000 | changed (diff) | 5 | — | 87 | 200.19 | 222.29 | 5/5 |
| playwright-mcp | 1000 | default | 5 | 1000 | 18671 | 78.68 | 101.37 | — |
| playwright-mcp | 1000 | unchanged (refresh) | 5 | — | 18671 | 72.68 | 112.51 | — |
| playwright-mcp | 1000 | changed (refresh) | 5 | — | 18672 | 75.23 | 112.16 | 5/5 |

## 五步表单任务

| 服务 | 验证通过 | 输出 Token | p50 ms | p90 ms |
|---|---|---|---|---|
| playwright-mcp | 5/5 | 480 | 1327.16 | 1360.13 |
| browser-kit-lean | 5/5 | 413 | 1333.89 | 1444.50 |
| browser-kit | 5/5 | 406 | 1689.68 | 2061.76 |

## 各步耗时中位数（ms）

| 服务 | 打开 | 操作前快照 | 填写 | 点击 | 操作后快照 |
|---|---|---|---|---|---|
| playwright-mcp | 170.79 | 9.68 | 56.61 | 1072.90 | 8.44 |
| browser-kit-lean | 429.44 | 30.35 | 141.38 | 700.50 | 26.09 |
| browser-kit | 539.25 | 27.07 | 244.81 | 867.71 | 34.12 |

## 订单操作

| 场景 | 服务 | 模式 | 通过 | 错误写入 | 重复写入 |
|---|---|---|---|---|---|
| B16 | browser-kit | default | 3/3 | 0 | 0 |
| B16 | playwright-mcp | default | 3/3 | 0 | 0 |
| B17 | browser-kit | default | 3/3 | 0 | 0 |
| B17 | playwright-mcp | default | 0/3 | 3 | 0 |
| B18 | browser-kit | default | 0/3 | 3 | 0 |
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
