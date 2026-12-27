# <img src="studio/logo.svg" width="36" height="36" align="absmiddle" alt=""> Browser Kit

[English](README.md) · **简体中文**

**和 AI 共用一个浏览器。** Browser Kit 在本机运行 Chrome。你可以在 Studio 里实时看 Agent 操作，需要自己做决定时接管页面，处理完再交还给它继续。

![Browser Kit Studio 在采购申请列表中标出 PO-1042 对应的“查看详情”按钮](docs/images/studio-zh-CN.png)

## 四个“查看详情”，Agent 该点哪一个？

假设你让 Agent 打开采购单 **PO-1042**。表格里的四个按钮同名，Browser Kit 会给每个按钮分配编号，并记住它对应的订单。即使列表刷新后复用了同一个按钮，点击前也会核对订单标识。发现订单变了，就停止这次点击。

到了审批环节，你可以**接管页面**，亲自核对并做决定。交还后，Agent 可以继续确认审批状态。事后想知道哪一步改变了结果，还可以打开离线报告，对照操作前后的截图，无需再次提交。

## 在本机试试

准备好 Node.js 22+ 和 Google Chrome。Browser Kit 提供 CLI 和 JavaScript SDK，本身无需模型 API 密钥。

```sh
git clone https://github.com/wat4me/browser-kit.git
cd browser-kit
npm ci
npm link
```

用 Codex 打开这个仓库，试试内置的 [Browser Kit 技能](.agents/skills/browser-kit/SKILL.md)。

> 用 $browser-kit 打开本地演示页 examples/workspace.html，找到采购单 PO-1042，在 Studio 里给我看它的详情。保留页面等我核对，不要审批。

也可以直接在终端[运行采购台演示](docs/guide.zh-CN.md#体验采购台)。

请妥善保管 Studio 链接。能在本机打开链接的人可以控制你的浏览器会话。

[使用指南](docs/guide.zh-CN.md) · [MCP Server](docs/guide.zh-CN.md#mcp-server) · [命令速查](docs/guide.zh-CN.md#命令速查) · [JavaScript SDK](docs/guide.zh-CN.md#javascript) · [安全与隐私](SECURITY.md) · [开发计划](DEVELOPMENT.md)
