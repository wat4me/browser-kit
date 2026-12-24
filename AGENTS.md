# AGENTS.md

Browser Kit 是一个基于 Node.js 22+ ESM 的本地浏览器自动化 CLI 与 JS SDK（唯一运行时依赖为 `playwright`），`studio/` 为零框架原生前端。

## 开发与关键不变量

- **国际化（i18n）**：[studio/center-i18n.mjs](studio/center-i18n.mjs) 是 Studio、执行中心与离线报告的共享模块，仅支持 `zh` 与 `en`，默认跟随浏览器语言（用户通过 `#langToggle` 手动切换后以 Cookie/`localStorage` 为准）。
  - 修改文案时保持 `zh` / `en` 字典键完全一致。
  - 新增 `studio/center-*.mjs` / `.css` 模块时，需同步维护 [lib/run-api.cjs](lib/run-api.cjs) 的离线 importmap 清单与 [lib/center.js](lib/center.js) 静态路由正则（以及需要内联到 Studio 的 [lib/daemon.js](lib/daemon.js)）。
- **截图与归档**：命名会话默认开启自动截图（`shots = true`，可用 `--no-auto-shot` 关闭）；`screenshot` 命令输出必须同步归档到执行中心并保留原输出文件。
- **安全与隐私边界**：不得削弱本机 loopback 校验、令牌鉴权、CSP、隐私区域遮挡（`data-private` / 密码框 / 验证码框 / `privateSelectors`），不得把输入明文写入 Trace 或学习样本。
- **挖掘与规则/插件演进**：执行周期性 `mine` / `mine --controls` 分析、编写业务插件或修改控件识别规则时，遵循 [.agents/skills/browser-kit/references/evolution.md](.agents/skills/browser-kit/references/evolution.md)。
- **常驻进程生效机制**：全局 `browser-kit` 通过 `npm link` 指向本仓库，新进程自动使用最新代码；已运行的守护进程和执行中心不会自动重启，需 `close` → `open` 或重启 `browser-kit show`。

## 验证命令

- 全部测试：`npm test`（`node --test test/*.test.js`）
- 性能基准：`npm run benchmark`（涉及 `lib/controls.js`、`lib/perception.js` 等扫描热路径时运行）
