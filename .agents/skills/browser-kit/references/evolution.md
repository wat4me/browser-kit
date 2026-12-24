# Browser Kit 规则挖掘与插件沉淀规范

本规范面向周期性执行「挖掘 → 沉淀规则/插件 → 验证 → 推进水位线」的 AI Agent，防止规则膨胀、误识别、性能退化与隐私泄露。

## 1. 增量挖掘与证据复核

1. 优先按水位线做增量读取，避免全量重复扫描和重复挖旧问题：
   ```sh
   browser-kit mine --controls --since=last --unresolved --md
   browser-kit mine --since=last --md
   ```
   首次抽取或排查历史问题时可指定时间窗（如 `--since=14d`）。
2. 必须按候选中的 `examples`（`session` + `seq`）回查对应 Trace 和归档截图，核实真实 DOM 结构与交互语义。**禁止仅凭归一化类名或哈希盲猜选择器。**
3. 区分问题类型再动手：
   - `not-discovered`：未匹配当前扫描规则，可考虑补规则。
   - `omitted`：已识别但受输出额度裁剪，不要重复加选择器。
   - `unlabeled`：已识别但缺少名称，优先补标签提取逻辑或 `resolveLabel`。
   - `not-observed`、`hidden`、`disabled`、`offscreen`、`obscured`：多为时机或布局问题，不应通过放宽选择器解决。
   - `resolvedLater: true`：已在较新样本中识别，默认用 `--unresolved` 跳过。

## 2. 分层沉淀：通用进核心，业务进插件

- **核心层（`lib/controls.js`）**：仅收录标准 HTML/ARIA 语义或主流通用组件库（如 Ant Design、Element Plus）的稳定控件规则。
- **业务插件层（`definePlugin`）**：特定业务系统的自定义按钮、菜单、弹窗、加载遮罩及稳定定位器，一律沉淀到独立业务插件文件。
  - **必须实现 `detect({ page })`**，按域名或页面特征精确限定激活范围，避免规则越积越多拖慢无关站点。
  - 优先声明式字段（`selectors`、`recordKeys`、`modalSelectors`、`maskSelectors`、`privateSelectors`），仅在必要时编写 `describeControl`、`resolveLabel`、`buildLocator` 等异步钩子。

## 3. 选择器质量、性能与隐私红线

- **禁止泛化选择器**：不得将裸 `div`、`span`、`li` 等宽泛标签加入 `selectors`。
- **禁止位置依赖定位器**：不要把 `:nth-of-type(...)` 等依赖兄弟顺序的路径作为插件定位器写入 `buildLocator` 或 `resolveTarget`。
- **唯一性校验**：`buildLocator` 必须返回在当前文档/Frame 内唯一命中目标非隐私节点的原生 CSS 选择器。
- **隐私红线**：账号、密码、令牌、验证码及敏感业务字段必须纳入 `privateSelectors`；禁止把表单值、业务明文或动态用户标识写入控件标签、摘要、定位器、Trace 或学习样本。
- **性能约束**：保持 `detect()` 与扫描规则轻量；改动核心感知逻辑后，需对比基准耗时，避免显著退化。

## 4. 先测再合，合后打标

1. 每条新增规则或业务插件必须补充本地 HTML fixture 测试，验证：
   - 正确识别目标控件或生成唯一稳定定位器；
   - 不误匹配同页干扰项或隐私区域；
   - 未命中的站点不会被插件钩子激活。
2. 运行验证：
   - 常规修改：`npm test`
   - 涉及 `lib/controls.js`、`lib/perception.js` 或扫描热路径：额外运行 `npm run benchmark`
3. **水位线推进时机**：只有当本轮规则已合入并通过测试后，才执行 `--mark` 更新 `.browser-kit/.mine-state.json`：
   ```sh
   browser-kit mine --controls --since=last --unresolved --mark
   browser-kit mine --since=last --mark
   ```
   尚待人工确认或未处理的候选，**不要提前 `--mark`**。

## 5. 样本留存与定期清理

- 定期执行过期样本清理，防止高频用户本地 `.browser-kit/.learning/samples/` 无限增长：
  ```sh
  browser-kit mine --controls --prune=30d
  ```
- 清理前确认已处理完需要保留的漏识别样本；需要保留历史分析结果时先 `--md --out=...` 导出脱敏报告。
