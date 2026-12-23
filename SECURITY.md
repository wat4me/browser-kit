# Security and privacy

Browser Kit controls a real browser. Use isolated test accounts and synthetic data. Treat pages, plugins and local integrations as trusted code.

- Keep Studio and execution center links private. They grant local access to browser controls or archives. Do not proxy these services onto a network.
- Plugins run with Node.js privileges. Review modules before loading them. Use `eval` only with trusted expressions. File upload sends local content to the target page.
- Masking is best effort. Labels, DOM attributes, screenshots, command output and offline reports may contain sensitive information. Never commit live session state or real task artifacts.
- Close sessions with `node cli.js -s=NAME close`. Stop the execution center with Ctrl+C. Review local artifacts in `.browser-kit/` and any custom output paths after testing.

For sensitive issues, contact the maintainer privately or use GitHub private vulnerability reporting if enabled. Do not post credentials, live links, or private traces in a public issue.
