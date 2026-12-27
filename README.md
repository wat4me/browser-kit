# <img src="studio/logo.svg" width="36" height="36" align="absmiddle" alt=""> Browser Kit

**English** · [简体中文](README.zh-CN.md)

**Share a browser with your AI agent.** Browser Kit runs Chrome locally. Watch the agent work in Studio, take over when a decision needs you, then hand back the same page.

![Browser Kit Studio highlighting the View details button for purchase request PO-1042](docs/images/studio-en.png)

## Four identical buttons. Which one should the agent click?

Ask your agent to open purchase request **PO-1042**. All four rows say *View details*. Browser Kit gives each button a reference tied to its row. If the table reuses the button for another order, Browser Kit checks the record key before clicking and rejects the stale reference.

You can **take over** to review the request yourself. Once you hand it back, the agent can verify the new status. Later, replay the steps and compare screenshots in an offline report without submitting anything again.

## Try it locally

You'll need Node.js 22+ and Google Chrome. Browser Kit includes a CLI and JavaScript SDK and requires no model API key.

```sh
git clone https://github.com/wat4me/browser-kit.git
cd browser-kit
npm ci
npm link
```

Open this repository in Codex and try the included [Browser Kit skill](.agents/skills/browser-kit/SKILL.md).

> Use $browser-kit to open the local demo at examples/workspace.html. Find PO-1042 and show me its details in Studio. Leave the page open for me to review. Do not approve it.

Prefer the terminal? [Run the purchasing demo](docs/guide.md#try-the-purchasing-demo). The bundled sample page uses Chinese labels.

Keep Studio links private. Anyone with local access to a link can control your sessions.

[User guide](docs/guide.md) · [MCP Server](docs/guide.md#mcp-server) · [CLI reference](docs/guide.md#command-reference) · [JavaScript SDK](docs/guide.md#javascript) · [Security](SECURITY.md) · [Development (中文)](DEVELOPMENT.md)
