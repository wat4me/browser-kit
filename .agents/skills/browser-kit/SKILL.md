---
name: browser-kit
description: 使用 Browser Kit 本地 CLI 操作并验证网页、管理跨项目浏览器会话。适用于用户指定 browser-kit、继续命名会话、通过 Studio 查看或接管浏览器、清理失效会话、回看 Trace 或分析控件漏识别的任务。用户指定其他工具时遵循其选择。
---

# Browser Kit

## 选择会话

- **全局查看**。在任意目录运行 `browser-kit sessions` 获取同一用户、同一 `BROWSER_KIT_HOME` 下的会话。用 `browser-kit show` 打开执行中心，按目录筛选、切换或接管。只查看时无需创建会话。
- **继续已有会话**。核对 `projectDir` 和 `name`，在该工作目录运行 `browser-kit -s=名字 snap`。不同项目可以同名，目标不明确时先确认项目。`open` 会导航离开当前页面。`-s=名字 show` 从该项目的指定会话进入 Studio，链接可控制所有项目的会话。
- **宿主退出后继续**。短生命周期宿主可能同时终止守护进程。需要跨任务保留时，从外部终端预启动并核对原实例 ID 和页面。`--keep-open` 只影响关闭请求。遇到 `SESSION_STALE` 时说明原会话已失效，先核实上次操作，不能把新开页面当作恢复。
- **新建会话**。选择当前目录未占用的名字。多角色任务在同一项目首次 `open` 时共用 `--run=任务ID`。命名会话默认自动截图，可用 `--no-auto-shot` 关闭。手动 `screenshot` 仍会归档。历史、截图和学习样本保存在创建会话的项目中，`run`、`mine` 和关闭后的 `trace` 在原目录执行。

## 关闭与清理

按用户要求选择范围。例行收尾只关闭自己创建且已用完的会话，保留用户已有、要求保留或仍待交接的页面。

| 目标 | 操作 |
|---|---|
| 清理死亡会话 | 在任意目录用 `browser-kit kill --stale --dry-run` 预览，再用 `browser-kit kill --stale` 清理已确认死亡的记录。历史归档保留。 |
| 关闭当前项目会话 | 单个用 `browser-kit -s=名字 close`，整个当前项目用 `browser-kit close-all`。 |
| 从任意目录关闭指定实例 | 从 `sessions` 核实项目与名称，用完整的 `instance` 值替换 `browser-kit kill INSTANCE` 中的占位符。需要强制中断时加 `--force`，会忽略 `keep-open`。 |
| 强制关闭所有项目 | 仅在用户明确要求时使用。先用 `browser-kit kill --all --dry-run` 核对范围，再用 `browser-kit kill --all --force`。这会中断执行中的操作和人工接管。 |

- `stale` 表示进程已退出或 PID 已被复用。`paused` 可能正在人工接管，`unavailable` 可能只是超时。无法确认身份时保留记录，不根据 PID 直接结束进程。
- 遇到 `SESSION_CHANGED`，重新列出会话，避免关闭同名的新实例。批量操作可能部分成功，检查每项的 `ok` 和 `error`，再用 `sessions` 核对剩余实例。

## 本地演练

按用户目标替换页面和会话名，先读上一步输出再操作。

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
- 点击或按 Enter 后检查 `newTabs`。预期有新页时运行 `tab-list --timeout=4000`，对照 `active`、`added`、标题和地址，必要时 `tab-select 索引`。再用 `wait-for`、`snap`、`text` 核实目标。同页变化、空差异和等待超时都不能作为重新提交的依据。
- `DOUBLE_CLICK_UNCERTAIN` 表示首击可能已生效。核对原业务记录，不自动补点或重放双击。
- 列表被裁剪时看 `snapshotFile` 或用 `snap --limit=0`。仍无目标时检查加载状态、滚动区域和子帧，再考虑唯一的 `label:字段名`、精确文本或验证过的 `css:选择器`。避免用位置序号猜测目标。
- 输入含空格时加引号，值以 `--` 开头时使用 `fill e2 -- "--literal"`。等待已知页面变化可用 `wait-for`，加载遮罩用 `wait-loading`。普通写操作已经更新差异基线，后续 `snap --diff` 只反映之后的变化。
- 操作成功后验证用户关心的结果，如目标记录状态、保存后的字段或新页面内容。仅凭 `ok`、点击成功、空差异或截图文件存在，无法确认业务成功。
- 遇到 `STALE_REF`、`FRAME_NAVIGATED` 或 `FRAME_DETACHED`，重新取快照并确认同一业务对象。遇到 `OCCLUDED` 先定位遮挡来源。若 `executed` 为 null、收到 `refreshRequired` 或请求中断，先查实际结果。提交、删除等可能重复生效的操作在结果不明时停止重试，说明仍需核实的内容。

## 人工交接和收尾

- 需要用户操作时，运行 `browser-kit -s=demo show`，提供本机 Studio 链接和需要完成的步骤。人工接管时 CLI 会等待，可用 `status` 检查状态。需要立即返回时加 `--no-wait`。不要擅自解除用户接管。
- 交还后运行普通 `snap`，阅读 `previousHandoff` 并核对页面。遇到 `HANDOFF_REQUIRES_SNAP` 时同样处理。`--brief` 不会解除写操作限制。Studio 检查器的 vN 和快捷命令的 eN 都不能拿来当 CLI 编号。
- 用 `browser-kit -s=demo trace --md` 查看当前会话记录。
- CLI 默认在本地采集控件样本。若任务要求禁用学习，在首次 `open` 加 `--no-learning`。分析漏识别时运行 `browser-kit mine --controls --md`（长期运行可加 `--since=last --unresolved --mark` 做增量抽取，`--prune=30d` 清理过期样本），按独立会话数及样本序号复核候选。区分未识别、被裁剪和缺少名称。分析常见操作流程用 `browser-kit mine --md`（同样支持 `--since` / `--mark`）。执行规则沉淀或插件进化前，先阅读 [references/evolution.md](references/evolution.md)。
- 汇报已验证的结果、未确认事项和保留的会话名。不要把本机控制链接、令牌或含业务数据的原始记录写进公开报告。
