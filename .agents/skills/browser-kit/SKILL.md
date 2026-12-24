---
name: browser-kit
description: 使用 Browser Kit 本地 CLI 操作和验证网页。适用于用户指定 browser-kit、继续命名浏览器会话、用 Studio 人工接管、回看 Trace 或分析控件漏识别的任务。用户指定其他工具时遵循其选择。
---

# Browser Kit

## 选择会话

先运行 `browser-kit sessions` 并核对 `projectDir`。当前用户的活动会话名全局唯一，任意目录的 `-s=名字` 都连接同一个浏览器。新任务使用未占用的名字。`browser-kit show` 汇总所有已登记项目，可按目录筛选。历史、截图和学习数据留在创建会话的项目。`run`、`mine`、`close-all` 和关闭后的 `trace` 在原项目目录执行。继续用户指定的会话时先用 `snap` 查看现场。在已有会话上执行 `open` 会导航离开当前页面。

新任务用未占用的会话名。命名会话默认开启自动截图（可用 `--no-auto-shot` 关闭），`screenshot` 手动截图也会自动归档到执行中心；多会话或多角色任务请在首次 `open` 时共用同一个 `--run=任务ID`。以下是本地演练，实际操作时按用户目标替换页面和会话名。每次先读上一步输出。

```sh
browser-kit -s=demo open "data:text/html,<button onclick='this.textContent=42'>Run</button>"
browser-kit -s=demo snap --compact
```

如果快照显示唯一的 Run 按钮为 e1，执行下列操作并核对页面显示的结果。

```sh
browser-kit -s=demo click e1
browser-kit -s=demo wait-for "42" --exact --timeout=3000
browser-kit -s=demo text
browser-kit -s=demo close
```

若命令不在 PATH，且已知源码位置，可改用 `node <仓库绝对路径>/cli.js`。只为查询语法时使用 `browser-kit help <命令>`，需要完整参数定义时使用 `browser-kit help --json`。

## 观察、操作和验证

- 先读操作返回的快照和差异。优先使用当前标签页中已核实的 eN，结合角色、行、弹窗和记录标识判断目标。重名时用 `inspect eN` 或 `snap --frame=帧名` 缩小范围。要切换标签页，先 `tab-list` 再 `tab-select 索引`。
- 列表被裁剪时看 `snapshotFile` 或用 `snap --limit=0`。仍无目标时检查加载状态、滚动区域和子帧，再考虑唯一的 `label:字段名`、精确文本或验证过的 `css:选择器`。避免用位置序号猜测目标。
- 输入含空格时加引号，值以 `--` 开头时使用 `fill e2 -- "--literal"`。等待已知页面变化可用 `wait-for`，加载遮罩用 `wait-loading`。普通写操作已经更新差异基线，后续 `snap --diff` 只反映之后的变化。
- 操作成功后验证用户关心的结果，如目标记录状态、保存后的字段或新页面内容。仅凭 `ok`、点击成功、空差异或截图文件存在，无法确认业务成功。
- 遇到 `STALE_REF`、`FRAME_NAVIGATED` 或 `FRAME_DETACHED`，重新取快照并确认同一业务对象。遇到 `OCCLUDED` 先定位遮挡来源。若 `executed` 为 null、收到 `refreshRequired` 或请求中断，先查实际结果。提交、删除等可能重复生效的操作在结果不明时停止重试，说明仍需核实的内容。

## 人工交接和收尾

- 需要用户操作时，运行 `browser-kit -s=demo show`，提供本机 Studio 链接和需要完成的步骤。人工接管时 CLI 会等待，可用 `status` 检查状态。需要立即返回时加 `--no-wait`。不要擅自解除用户接管。
- 交还后运行普通 `snap`，阅读 `previousHandoff` 并核对页面。遇到 `HANDOFF_REQUIRES_SNAP` 时同样处理。`--brief` 不会解除写操作限制。Studio 检查器的 vN 和快捷命令的 eN 都不能拿来当 CLI 编号。
- 命名会话默认开启自动截图，`--no-auto-shot` 可关闭；`screenshot` 也会同步归档到执行中心。多会话任务在首次 `open` 传相同的 `--run=任务ID`，可用 `trace --md` 查看当前会话记录。只关闭自己创建且已用完的会话。保留用户已有会话、明确要求保留的会话和仍待交接的页面。
- CLI 默认在本地采集控件样本。若任务要求禁用学习，在首次 `open` 加 `--no-learning`。分析漏识别时运行 `browser-kit mine --controls --md`（长期运行可加 `--since=last --unresolved --mark` 做增量抽取，`--prune=30d` 清理过期样本），按独立会话数及样本序号复核候选。区分未识别、被裁剪和缺少名称。分析常见操作流程用 `browser-kit mine --md`（同样支持 `--since` / `--mark`）。执行规则沉淀或插件进化前，先阅读 [references/evolution.md](references/evolution.md)。
- 汇报已验证的结果、未确认事项和保留的会话名。不要把本机控制链接、令牌或含业务数据的原始记录写进公开报告。
