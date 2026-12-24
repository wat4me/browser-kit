# Security and privacy

Browser Kit controls a real browser. Use isolated test accounts and synthetic data. Treat pages, plugins and local integrations as trusted code.

- Keep Studio and execution center links private. They grant local access to browser controls or archives. Do not proxy these services onto a network.
- Every Studio link grants viewing and takeover access to all sessions in the current user's Browser Kit home. The session name only selects the initial view. Keep ~/.browser-kit (or BROWSER_KIT_HOME), the project index, and each project's .browser-kit private. Only register trusted working directories.
- Plugins run with Node.js privileges. Review modules before loading them. Use `eval` only with trusted expressions. File upload sends local content to the target page.
- Masking is best effort. Labels, DOM attributes, screenshots, command output and offline reports may contain sensitive information. Never commit live session state or real task artifacts.
- CLI sessions collect local control samples in `.browser-kit/.learning/samples` by default. These contain normalized DOM classes, structure and interaction metadata. Use `--no-learning` at startup to opt out. Samples are independent of trace deletion. Review them before sharing.
- During takeover, Studio forwards committed text to the active page. To position the local IME, the page estimates the caret using a temporary text mirror for ordinary inputs up to 4096 characters. Password, one-time-code and designated private fields use the field origin. Only coordinates are returned by the caret helper. Mark custom sensitive widgets with `data-private` or a plugin's `privateSelectors`.
- The execution center can preview and close sessions and manage task archives across registered projects. Close sessions there or with `browser-kit -s=NAME close`. Stop the execution center with Ctrl+C. Review local artifacts in `.browser-kit/` and any custom output paths after testing.

For sensitive issues, contact the maintainer privately or use GitHub private vulnerability reporting if enabled. Do not post credentials, live links, or private traces in a public issue.
