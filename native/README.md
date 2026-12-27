# Browser Kit 原生客户端

这是可选的 Rust 客户端。它复用本仓库的 Node.js Daemon、Playwright、插件和归档流程。需要 Node.js 22+、项目依赖、Chrome 和 Rust stable 工具链。Windows 使用 MSVC 工具链时还需要安装 C++ Build Tools。

在仓库根目录运行以下命令。Windows PowerShell 示例把可执行文件目录加到当前终端的 PATH，关闭终端后恢复原状。

```powershell
npm run native:build
$env:Path = "$(Resolve-Path ./native/target/release);$env:Path"
Get-Command browser-kit
browser-kit -s=demo open about:blank
browser-kit -s=demo snap --compact
browser-kit -s=demo close
```

macOS / Linux 可在构建后运行 `export PATH="$PWD/native/target/release:$PATH"`。也可直接执行 `native/target/release/browser-kit`。二进制文件绑定编译时的仓库目录，移动仓库后需重新构建。全局 npm 链接保持不变。

## 常驻连接

多步任务可以启动一次 Rust 客户端，保持标准输入打开，按行发送 UTF-8 JSON 参数数组。每条命令都会收到一行 JSON 响应。先用 `Get-Command browser-kit` 确认选中的是原生程序。以下 PowerShell 示例也可以直接在仓库根目录运行。

```powershell
$bk = './native/target/release/browser-kit.exe'
& $bk -s=demo open about:blank
@(
  '["status","--limit=1"]'
  '["snap","--compact"]'
  '["snap","--compact","--diff"]'
) | & $bk -s=demo pipe
& $bk -s=demo close
```

Agent 可用子进程调用 `browser-kit -s=demo pipe`，每次读取响应后再决定下一步。三个独立的 shell 调用仍会启动三个进程。用 `browser-kit help pipe` 查看原生入口。

- 参数按 CLI 顺序传入，省略会话名。支持 `["fill","e2","--","--literal"]`。固定绑定启动时的项目和会话实例，不能在输入中切换会话。`open`、`close`、`trace`、`show` 在连接外调用。
- 按输入顺序串行执行。即使带有 `--quiet` 也会响应，以保持一一对应。格式或命令错误会返回 `ok:false` 并继续读取。输入结束后断开连接，浏览器保持运行。全部成功退出码为 0，有失败为 1。
- 单行及封装后的 IPC 请求各有 256 KiB 限制。超长输入、连接中断或请求超时会终止客户端。不会自动重连或重放。若执行状态未知，先通过新的客户端查看会话状态和快照。不要预先排入有依赖关系的写操作。

## 路由与兼容

- 新会话由 Node 启动。Rust 按当前项目真实路径查找会话，检查 PID、协议版本与运行时代码指纹。Windows 使用命名管道并核验服务端 PID，Unix 使用当前用户私有目录中的域套接字。客户端先核验实例，服务端再校验 CLI 令牌。Studio 查看令牌不能用于 IPC。所有命令复用 Daemon 的参数解析、执行队列和归档流程。
- `open`、`close`、`trace`、`show`、帮助、非命名会话、其他参数顺序、旧 Daemon 和指纹不一致时，客户端在发送前交给 Node 处理。需要启用原生路径的旧会话，请在完成当前任务后关闭再重新打开。
- 禁用 HTTP 代理、重定向和网络重试。发送后断线会返回错误，执行状态可能未知，请先查看页面和记录。人工接管期间默认等待，`--no-wait` 立即返回。交还后沿用原有重新观察要求。
- 原生单次命令优先使用 IPC。若 Daemon 未提供 IPC 或设置了 `BROWSER_KIT_NATIVE_HTTP=1`，单次调用使用回环 HTTP。常驻 `pipe` 只使用 IPC，收到 `IPC_UNAVAILABLE` 时请确认已用当前仓库版本打开会话。`--version` 和 `-v` 直接读取仓库的 package.json。

## 验证与测量

```sh
npm run native:test
npm run native:startup
npm run native:bench
npm run native:ipc
```

测试使用临时工作区和本地页面。基准交替调用 Node 和 Rust 访问同一会话的 20、100 和 1000 个控件，关闭自动截图和学习，逐行对比完整 compact 输出。每组预热一轮，取五轮端到端中位数。另测三轮分段中位数，统计进程内初始化与会话查找、身份校验和命令请求。Node 通过预加载脚本测量 fetch 至收到响应头，Rust 从 main 入口计时且命令阶段包含读取和输出。分段数据用于定位瓶颈，不能直接相加得到端到端耗时。

### 对比三种连接方式

`native:ipc` 在同一浏览器会话中轮换测试 Rust 单次 HTTP、单次 IPC 和常驻 pipe。分别测量 status、20 和 1000 控件的全量 compact 快照。各轮检查会话或逐行对比输出。首次常驻进程启动耗时单列，预热后各取九轮，p90 为九轮中的最大值。

### 单独测量客户端启动

`native:startup` 使用临时会话和本机 HTTP 模拟服务，保留真实的项目查找、代码指纹、身份校验和一次 status 请求，不启动 Chrome。每次启动新进程，预热两轮后记录 21 轮。可以在修改代码前将旧版二进制复制到其他路径，然后用 `npm run native:startup -- 旧版可执行文件路径` 交替测量两个版本。旧版需支持原生计时并使用同一份运行时代码。

| 指标 | 统计范围 |
| --- | --- |
| p50Ms / p90Ms | 从父进程发起调用到子进程结束并关闭管道 |
| beforeMainMs | 发起调用到 Rust main 入口的估算，使用系统时钟，受时钟精度影响 |
| mainToPostMs | main 入口到身份校验完成，包含 lookupMs 和 identityMs |
| commandMs | 发送命令到输出结果 |
| outsideMs | 总耗时扣除进程内计时，包含进入 main 前、退出和父进程调度等开销 |

设置环境变量 `BROWSER_KIT_NATIVE_PROFILE=1` 时，原生直连命令会在 stderr 输出以微秒为单位的计时 JSON，其中 `entryUnixUs` 为 main 入口时间戳。回退到 Node 时没有该行。
