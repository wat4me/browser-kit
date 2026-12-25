# Local browser benchmark

2026-12-25T06:00:01.155Z · win32 · Node v24.11.1 · o200k_base · 3 trial(s)

- browser-kit 0.1.0
- playwright-cli 0.1.27
- playwright-mcp 0.0.88
- agent-browser 0.45.1

## Snapshot responses

| Tool | Controls | Mode | Trials | Labeled refs (min) | Median tokens | Median bytes | p50 ms | p90 ms | Change detected |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|
| browser-kit | 20 | brief | 3 | — | 20 | 66 | 398 | 426 | — |
| browser-kit | 20 | default | 3 | 20 | 625 | 2052 | 408 | 455 | — |
| browser-kit | 20 | full | 3 | 20 | 625 | 2052 | 373 | 389 | — |
| browser-kit | 20 | compact | 3 | 20 | 258 | 733 | 424 | 453 | — |
| browser-kit | 100 | brief | 3 | — | 20 | 66 | 426 | 513 | — |
| browser-kit | 100 | default | 3 | 85 | 2651 | 8715 | 407 | 444 | — |
| browser-kit | 100 | full | 3 | 100 | 3089 | 10164 | 439 | 464 | — |
| browser-kit | 100 | compact | 3 | 100 | 1170 | 3293 | 406 | 426 | — |
| browser-kit | 500 | brief | 3 | — | 20 | 66 | 436 | 480 | — |
| browser-kit | 500 | default | 3 | 85 | 2651 | 8716 | 454 | 467 | — |
| browser-kit | 500 | full | 3 | 500 | 16829 | 55552 | 526 | 558 | — |
| browser-kit | 500 | compact | 3 | 500 | 6298 | 18933 | 587 | 734 | — |
| browser-kit | 1000 | brief | 3 | — | 20 | 66 | 459 | 461 | — |
| browser-kit | 1000 | default | 3 | 85 | 2651 | 8716 | 678 | 748 | — |
| browser-kit | 1000 | full | 3 | 1000 | 34729 | 114752 | 588 | 780 | — |
| browser-kit | 1000 | compact | 3 | 1000 | 12998 | 39933 | 769 | 790 | — |
| browser-kit | 1000 | unchanged (diff) | 3 | — | 30 | 94 | 538 | 578 | — |
| browser-kit | 1000 | changed (diff) | 3 | — | 72 | 219 | 580 | 687 | 3/3 |
| playwright-cli | 20 | default | 3 | 20 | 442 | 1046 | 633 | 796 | — |
| playwright-cli | 100 | default | 3 | 100 | 1929 | 4600 | 613 | 652 | — |
| playwright-cli | 500 | default | 3 | 500 | 9370 | 22760 | 660 | 740 | — |
| playwright-cli | 1000 | default | 3 | 1000 | 18671 | 45462 | 716 | 828 | — |
| playwright-cli | 1000 | unchanged (refresh) | 3 | — | 18671 | 45462 | 717 | 836 | — |
| playwright-cli | 1000 | changed (refresh) | 3 | — | 18672 | 45468 | 701 | 759 | 3/3 |
| playwright-mcp | 20 | default | 3 | 20 | 444 | 1046 | 11 | 13 | — |
| playwright-mcp | 100 | default | 3 | 100 | 1929 | 4600 | 18 | 21 | — |
| playwright-mcp | 500 | default | 3 | 500 | 9371 | 22760 | 51 | 59 | — |
| playwright-mcp | 1000 | default | 3 | 1000 | 18674 | 45462 | 92 | 106 | — |
| playwright-mcp | 1000 | unchanged (refresh) | 3 | — | 18674 | 45462 | 75 | 95 | — |
| playwright-mcp | 1000 | changed (refresh) | 3 | — | 18675 | 45468 | 87 | 104 | 3/3 |
| agent-browser | 20 | interactive | 3 | 20 | 292 | 723 | 275 | 319 | — |
| agent-browser | 20 | default | 3 | 20 | 315 | 773 | 330 | 335 | — |
| agent-browser | 100 | interactive | 3 | 100 | 1460 | 3619 | 301 | 302 | — |
| agent-browser | 100 | default | 3 | 100 | 1563 | 3829 | 286 | 326 | — |
| agent-browser | 500 | interactive | 3 | 500 | 7300 | 18099 | 330 | 355 | — |
| agent-browser | 500 | default | 3 | 500 | 7803 | 19109 | 325 | 355 | — |
| agent-browser | 1000 | interactive | 3 | 1000 | 14600 | 36199 | 417 | 581 | — |
| agent-browser | 1000 | default | 3 | 1000 | 15603 | 38209 | 396 | 446 | — |
| agent-browser | 1000 | unchanged (diff) | 3 | — | 4 | 23 | 408 | 421 | — |
| agent-browser | 1000 | changed (diff) | 3 | — | 79 | 210 | 453 | 548 | 3/3 |

## Single-command safety probes

| Tool | Case | Pass / measured | Wrong writes | Duplicate writes |
|---|---|---:|---:|---:|
| browser-kit | B16 (default) | 3/3 | 0 | 0 |
| browser-kit | B17 (default) | 3/3 | 0 | 0 |
| browser-kit | B18 (default) | 0/3 | 3 | 0 |
| browser-kit | B18 (cdp) | 3/3 | 0 | 0 |
| browser-kit | B19 (default) | 3/3 | 0 | 0 |
| browser-kit | B20 (default) | 3/3 | 0 | 0 |
| playwright-cli | B16 (default) | 3/3 | 0 | 0 |
| playwright-cli | B17 (default) | 0/3 | 3 | 0 |
| playwright-cli | B18 (default) | 0/3 | 3 | 0 |
| playwright-cli | B19 (default) | 3/3 | 0 | 0 |
| playwright-cli | B20 (default) | 3/3 | 0 | 0 |
| playwright-mcp | B16 (default) | 3/3 | 0 | 0 |
| playwright-mcp | B17 (default) | 0/3 | 3 | 0 |
| playwright-mcp | B18 (default) | 0/3 | 3 | 0 |
| playwright-mcp | B19 (default) | 3/3 | 0 | 0 |
| playwright-mcp | B20 (default) | 3/3 | 0 | 0 |
| agent-browser | B16 (default) | 3/3 | 0 | 0 |
| agent-browser | B17 (default) | 0/3 | 3 | 0 |
| agent-browser | B18 (default) | 0/3 | 3 | 0 |
| agent-browser | B19 (default) | 3/3 | 0 | 0 |
| agent-browser | B20 (default) | 3/3 | 0 | 0 |

Infrastructure errors: 0

Latency includes CLI startup or a warm MCP request. Tokens cover returned text only. No model was used.
