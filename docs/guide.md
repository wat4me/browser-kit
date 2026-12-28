# Browser Kit user guide

[Product overview](../README.md) · **English** · [简体中文](guide.zh-CN.md)

[Development and acceptance criteria (Chinese)](../DEVELOPMENT.md) · [Security and privacy](../SECURITY.md)

[Quick start](#quick-start) · [For agents](#for-agents) · [Sessions and Studio](#persistent-sessions-and-studio) · [Execution Center](#execution-center-evidence-and-offline-replay) · [Command reference](#command-reference) · [JavaScript](#javascript)

## Quick start

Install Node.js 22 or later and Google Chrome. Browser Kit runs without a model API key. Install from source and run `npm link` once to put `browser-kit` on your PATH.

```sh
git clone https://github.com/wat4me/browser-kit.git browser-kit
cd browser-kit
npm ci
npm link
browser-kit --version
```

Open a local page with one button, inspect its control reference, and get a live Studio link.

```sh
browser-kit -s=demo open "data:text/html,<button>Hello</button>"
browser-kit -s=demo snap --compact
browser-kit -s=demo show
```

Open the link returned by `show`. Studio, the Execution Center, and offline reports support English and Chinese. They follow your browser language by default and include a language switch. When you finish, run `browser-kit -s=demo close`. Run `npm test` at the repository root to test against local Chrome fixtures.

**Privacy** — Use trusted pages, plugins, and synthetic data. Keep access links private. Review screenshots, traces, and reports for page data before sharing. See [Security and privacy](../SECURITY.md).

Session names belong to the directory where you start them. Two projects can each have a `demo` session. Running `open` again in the same directory navigates the existing browser. Use `browser-kit -s=demo show` for that project's session.

Run `browser-kit show` or `browser-kit sessions` anywhere to see all projects for the same user and `BROWSER_KIT_HOME`. When names repeat, check the project path before taking control.

The global command links to your checkout. New processes pick up source changes. Run `npm link` again if you move the repository, or `npm unlink -g browser-kit-local` to remove the link. You can also substitute `node cli.js` for `browser-kit` at the repository root.

## MCP Server

Configure your MCP client to launch `browser-kit mcp` over stdio. No Rust build, model key or port configuration is required. For clients that use `mcpServers`, merge this entry into the configuration.

```json
{
  "mcpServers": {
    "browser-kit": {
      "command": "browser-kit",
      "args": ["mcp"]
    }
  }
}
```

If the global command is unavailable, run Node with an absolute path to `cli.js`. Adjust the paths in this TOML example for your installation and working directory.

```toml
[mcp_servers.browser-kit]
command = "node"
args = ["D:/project/browser-kit/cli.js", "mcp"]
cwd = "D:/project/browser-kit"
```

Try asking your agent to open https://example.com, read the heading and return a screenshot. The server offers 21 tools. Start with `browser_open`, then call `browser_snapshot` for current control references. Snapshots are compact by default. Pass `{"diff":true}` for changes. Use `browser_fill` and `browser_click` to interact. `browser_screenshot` returns a masked JPEG and archives it.

- **Private session**. The first `browser_open` creates a session. A normal disconnect closes it. Optional startup flags include `--headed`, `--no-auto-shot` and `--no-learning`. An interactive launch waits for MCP messages.
- **Existing session**. Run `browser-kit -s=demo open about:blank` in the same working directory, then set the arguments to `["mcp","-s=demo"]`. The server binds to that instance and leaves it open after disconnect. Restart older daemons with the current code first. Check handoff state with `browser_status` and open Studio with `browser-kit show`.
- **Scope**. Only connect trusted clients. The tools can navigate and submit forms. Navigation accepts HTTP, HTTPS and `about:blank`. The server exposes no arbitrary scripts, uploads, local paths or raw command runner. Page content may reach the client's model. On `PAUSED`, wait for human handback and refresh the snapshot. Cancellation skips queued calls. An in-flight action can still complete. Check the page before repeating a submission after disconnection.

## For agents

The [browser-kit skill](../.agents/skills/browser-kit/SKILL.md) covers session selection, locating controls, verifying results, human handoffs, and mining control samples. Open a new Codex conversation in this repository to use it. For another project, copy the entire `.agents/skills/browser-kit/` directory into its skills directory and make sure `browser-kit` is on PATH.

> Use $browser-kit to list my local sessions. Resume demo and check whether the order list has loaded. Only inspect the page. Do not submit anything or close the browser.

## Help and output formats

Help works without Chrome or a running session. Use `browser-kit help --full` for session commands and offline tools. Use `help --json` for a versioned catalog suitable for agents and shell completions.

```powershell
browser-kit help snap
browser-kit fill --help
$catalog = browser-kit help --json | ConvertFrom-Json
$catalog.commands | Select-Object name, syntax, scope
browser-kit help screenshot --json
```

`min` and `max` count positional arguments. A null `max` allows a variable number. `options` describes command flags and `sessionOptions` describes shared session flags. `action` marks ordinary control input. Other commands such as `eval` can also change the page. `other` covers the Execution Center, history, and mining.

| In an existing session | Command |
|---|---|
| Read titles, table summaries, dialogs, messages, and loading signals | `browser-kit -s=demo snap --brief` |
| Get short labels and references for the highest-ranked controls | `browser-kit -s=demo snap --compact --limit=20` |
| Compare the same scope and limit | `browser-kit -s=demo snap --compact --limit=20 --diff` |
| Show only exceptional results and handoffs in batch jobs | `browser-kit -s=demo wait-loading 5000 --quiet` |

- `--brief` accepts `--frame` and excludes `--compact`, `--limit`, and `--diff`. The SDK equivalent is `{cmd:'snap',brief:true}`. A summary leaves references and the diff baseline untouched. Run a regular `snap` before writing after a handoff.
- `--quiet` suppresses ordinary success output for named sessions. Errors, warnings, refresh requests, retained browsers, and handoffs still produce JSON. Actions, snapshots, and recording continue. Check the exit code. The JSON lines protocol always returns a response.
- The CLI validates arguments before connecting. Quote multiword targets. To fill a literal value starting with two dashes, use `browser-kit -s=demo fill e2 -- --quiet`. Set startup flags such as `--plugin` and `--run` on the initial `open`.

## Persistent sessions and Studio

Run the following PowerShell commands from the repository root after installation. Keep the same working directory throughout. The [orders demo](../examples/orders.html) uses Chinese button labels.

```powershell
$url = ([uri](Resolve-Path ./examples/orders.html).Path).AbsoluteUri
browser-kit -s=demo open $url --plugin=./examples/orders.plugin.mjs --run=orders --shots
browser-kit -s=demo snap
$studio = (browser-kit -s=demo show | ConvertFrom-Json).studio
Start-Process $studio
```

In Studio, click **Take over**, then **通过** (Approve) in the preview. Enter a handoff note and click **Hand back**. Select a timeline step to review its screenshots, then click **Back to live**. Continue in PowerShell.

```powershell
browser-kit -s=demo snap
browser-kit -s=demo status
browser-kit -s=demo capture
browser-kit -s=demo close
browser-kit --run=orders --report
```

### Human handoff

- `open` starts a local daemon. Chrome runs headless by default. Add `--headed` on startup to see the browser. For an existing session, supply only the URL. Confirm the operator has finished before closing.
- `show` returns a loopback link that grants viewing and control. Keep it and `~/.browser-kit/.sessions` private. Only one window can control a session at a time. Other windows remain read-only.
- During takeover, ordinary named CLI commands wait and print `PAUSED_BY_HUMAN` to stderr once. Add `--no-wait` to get `PAUSED` immediately. SDK calls and sessions paused from the CLI return immediately. You can still use `status`, `trace`, `resume`, and `close`.
- Use the preview for clicks, right-clicks, typing, and tab switching. The owner renews its lease every 15 seconds. Refreshing or closing the window attempts to release it. After 75 seconds without renewal, the lease expires and automation stays paused. Choose **Resume takeover** or run `browser-kit -s=demo resume`.
- After handoff, run `snap` to get fresh references and `previousHandoff`. If an action returns `HANDOFF_REQUIRES_SNAP`, inspect the new snapshot before deciding whether to proceed.

### Monitoring and recovery

`browser-kit sessions` returns summaries with `projectDir` and instance IDs. It omits tokens, Studio links, and step contents. Listing sessions leaves records and ownership intact.

| State | Meaning |
|---|---|
| `running` | Ready for automation |
| `paused` | Paused or under manual control |
| `legacy` | An older daemon lacks identity metadata |
| `unavailable` | A connection or identity check could not confirm the session |
| `stale` | The daemon exited or its PID was reused |

The CLI checks the daemon identity before sending credentials. `SESSION_IDENTITY_MISMATCH` stops the request and preserves the state file. This detects port reuse. Local access controls still matter. Legacy sessions support commands by name but lack this check.

After a failed connection, Browser Kit can confirm PID reuse if the operating system reports that the process started more than one second after the state file's modification time. Cleanup rechecks identity and preserves uncertain records.

`codeChanged: true` or `DAEMON_CODE_CHANGED` indicates that the running daemon differs from your checkout. `DAEMON_VERSION_UNKNOWN` indicates missing version information. The comparison covers package metadata, entry points, `lib`, and `studio`. It excludes local plugins, tests, and runtime data. Finish the work and hand back control, then `close` and `open` to upgrade. Sessions never restart automatically.

### Recording and replay

- Chrome sends JPEG frames over CDP. An authenticated HTTP stream shares a single capture connection across viewers. Slow clients skip frames. Static pages receive occasional refreshes. Private fields trigger masked screenshots. Background viewers and replay pause the stream.
- `status` returns the latest 150 entries by default. Studio can fetch older entries and searches the loaded range. Only the controlling window may delete successful steps. Deletion updates the timeline, archive, evidence, configured trace file, and future exports. Remaining sequence numbers stay intact. Browser Kit attempts rollback on failure.
- Deleting a step leaves the actual page action, handoff summary, raw JSONL, screenshots, and existing exports intact. You can review archives after closing a session.
- Named sessions capture JPEGs on open and around selected actions by default. `--shots` and `--auto-shot` enable capture. `--no-auto-shot` disables it. Manual `screenshot` output still goes into the archive. Look in `.browser-kit/RUN_ID/` or `.browser-kit/_local/` without `--run`. After closing, use `--report` and the `before` and `after` filenames to review the timeline.
- Screenshot masking covers password fields, one-time codes, and plugin `privateSelectors`. Ordinary text and business data may remain visible.

## Detecting new tabs

After a click, double-click, or key press, check `newTabs`. If a results page might open later, run `browser-kit -s=demo tab-list --timeout=4000`. The command returns immediately if a new page already exists. Omit the timeout to list tabs immediately. The maximum wait is 30,000 ms.

`active` identifies the current automation tab. `added` compares page objects against those present before the last click, double-click, or key press. `tab-select`, `open`, and `tab-new` reset the comparison. Immediate popups can become active automatically. Use `snap` or `tab-list` to discover late pages without changing focus.

Check titles and addresses before using `tab-select INDEX`, `wait-for TARGET`, or `text`. Background tabs can be unrelated. `timedOut: true` means no new tab appeared in time. A same-tab navigation can produce this result too. Verify the outcome before submitting again.

## Closing and cleaning up sessions across projects

Run `browser-kit sessions` anywhere. Match `projectDir` and `name`, then copy the full `instance` ID. Restarting creates a new ID. An old ID cannot close its replacement.

```bash
browser-kit kill --stale --dry-run   # Preview confirmed stale records
browser-kit kill --stale             # Remove only confirmed stale records
browser-kit kill INSTANCE            # Replace INSTANCE with the full ID
browser-kit kill INSTANCE --force    # Override keep-open for one instance
browser-kit kill --all --dry-run     # Preview all affected projects
browser-kit kill --all --force       # Force-close all sessions and clean stale records
```

**Global force-close interrupts operators and running commands.** Unsaved page changes and the last trace may be lost. Scope is limited to the current user's `BROWSER_KIT_HOME`. Use `browser-kit close-all` for the current project only. Cleaning stale records preserves history and screenshots.

A timeout alone never triggers cleanup. Force-close contacts a verified daemon. Newer daemons can bypass a blocked command queue. An unresponsive daemon or identity mismatch produces an error without killing a PID directly. Batch commands return individual results and exit with code 1 if any item fails.

## Execution Center, evidence, and offline replay

Run `browser-kit show` anywhere and open the local link. It grants access to live sessions and editable history. Keep it private.

The first invocation returns `reused: false` and stays in the foreground. Subsequent calls return `reused: true` and the existing address, then exit. The port remains fixed until you press Ctrl+C in the original terminal. Use `--port=0` for automatic selection and `--run=orders` to open a run from the current directory.

Browser Kit stores the center state, session records, and project index under `~/.browser-kit`. Override this path with `BROWSER_KIT_HOME`. Traces, screenshots, history, and learning samples stay in the originating project. `run`, `mine`, `close-all`, and post-close `trace` use the current directory. To register a project with older records, run `browser-kit show` there once.

### Live Sessions

The Execution Center and Live Sessions aggregate registered projects. Filter by directory at the top. Identically named runs in different projects stay separate. Select a project before bulk management.

Filter sessions by name, title, domain, or state. Select a row for a preview and details, then double-click it to enter Studio. On narrow screens a single tap opens an online session. The list refreshes about every three seconds while visible. Only the selected preview loads. Preview requests leave the timeline and screenshot directory unchanged. Older daemons may need a restart to support previews.

Closing a session closes all its tabs. A retained browser requires force-close confirmation. Cleanup is available only for confirmed stale records.

### Runs and evidence

Named sessions create archives automatically. Give several roles the same `--run` ID to group them. Use `--task` for a display name. The center supports search, filters, favorites, cover images, merging, storage cleanup previews, and deletion of eligible runs.

Replay displays recorded screenshots without executing actions. Adjust the interval, filter by session or error, zoom, and annotate evidence with a verdict. Steps with both images support synchronized comparison in Studio, the center, and offline reports. Scroll either side or drag the zoom slider. Narrow windows stack the images. Press Esc to close.

Close all sessions in a run before finishing it. Finished runs cannot accept additional sessions. If you plan to import evidence, collect the image IDs first.

```powershell
browser-kit run list
browser-kit run detail orders
browser-kit run shots orders
browser-kit run finish orders --result=unknown --summary="Captured, pending review"
browser-kit run export orders orders.html
browser-kit run storage
```

Use `browser-kit run evidence orders evidence.json` to replace the evidence set. Get `sid`, `seq`, and `side` from `run shots`. Multiple sessions require `sid`. Choose `pass`, `fail`, or `unknown`. A screenshot may appear only once. Invalid input leaves the previous set intact.

```json
[{"sid":"S-0123456789ab","seq":2,"side":"after","title":"Order submitted","result":"unknown"}]
```

`run favorite orders on` protects the run. Use `off` to remove protection or `run merge ID1 ID2` to create an independent merged run. Deleting an archive leaves separate JSONL files, screenshots, and exports in place. Offline HTML includes the player and images. Review screenshots, locators, names, notes, and evidence before sharing.

## Traces and workflow mining

`browser-kit -s=demo inspect e1` shows how Browser Kit located a node. `target.locator` is the preferred CSS selector. `target.candidates` lists verified alternatives in priority order with source, `matchCount`, `visibleCount`, and `positional`. Each candidate must match the node in its document or shadow root. Plugin selectors must match uniquely. Prefer unique selectors based on test attributes or IDs. Scope repeated attributes to an ancestor. Recheck after reloads and row changes.

`browser-kit -s=demo trace --md review.md` exports steps, window changes, locators, frame paths, diagnostics, and screenshot filenames. Drags retain `target` and `to`. Replay shows both and mining distinguishes destinations. Scroll results include `scroll.moved`. Trace parameters record the actual frame, container type, axis, and positions. At a boundary, scrolling can succeed with `moved: false`. Older traces keep their original level of detail.

Each archived session under `.browser-kit/.history` has `session.trace.json`, `session.json`, and `images`. Steps include window, targeting method, candidates, uniqueness, frame path, error category, and screenshot references. Handoff records action types and click coordinates without raw typed text. Attributes and frame names may contain identifiers. Mark private controls with `privateSelectors`.

- `--shot-dir=DIR` saves images separately. When coordinates are available, automatic before images highlight the target or action point. Check `warning` if capture fails.
- `--keep-open` protects against ordinary close requests. If your host terminates subprocesses on exit, start the session from a persistent terminal first. Connect from the same project, compare the original instance ID in `sessions`, then check the page with `snap`. If you get `SESSION_STALE`, verify earlier actions. The old browser cannot be recovered. `open` will not silently replace it. Clear the record with `browser-kit -s=demo close` before starting again.
- `close --force` closes a retained session. `close --finish` also attempts to finish the run. Specify `--trace-file=NEW_FILE` at startup for an additional JSON trace. Existing files are protected.
- `browser-kit mine` analyzes local runs. Use `browser-kit mine --dir=DIR --min-sessions=2 --since=14d --mark --md --out=mine.md` for an external directory of `*.trace.json` files, searched up to two levels deep. `--since` accepts durations such as `14d`, `24h`, or `30m`, an ISO timestamp, or `last`. It checks modification times and timestamps. `--mark` records the extraction time in `.browser-kit/.mine-state.json` for the next `--since=last`.
- After filtering observation steps, the transition rate from A to B is the number of sessions with adjacent A → B divided by the number containing A. Candidates require the minimum session count and a rate of at least 65%. Merged runs count each session ID once. Review errors, CSS fallbacks, explicit waits, and unstable locators. Frequency alone cannot establish business success.

## Control coverage and missed controls

`browser-kit mine --controls` analyzes **targets that users or agents actually interacted with**. It reads control samples separately from workflow traces. Older traces lack pre-action recognition evidence, so CSS usage alone cannot establish a miss. Coverage describes the observed interactions only.

```powershell
browser-kit mine --controls
browser-kit mine --controls --min-sessions=3 --md --out=controls.md
browser-kit mine --controls --since=last --unresolved --mark
browser-kit mine --controls --prune=30d
browser-kit mine --controls --dir=./saved-samples --min-sessions=1
```

Each sample records a `ruleStamp` for the active scan rules. Candidates recognized in later samples have `resolvedLater: true`. Use `--unresolved` to focus on outstanding misses. `--since` filters older samples and `--mark` updates the mining timestamp. **`--prune=30d` deletes expired JSONL sample files.**

The CLI collects samples by default. Disable collection at startup with `browser-kit -s=demo open about:blank --no-learning` or `browser-kit --no-learning` for piped input. SDK collection is opt-in with `launch({learning:true})` or `createSession(page,{learning:{dir:'./saved-samples'}})`.

Before an action, Browser Kit checks whether the target or its owning control appeared in the most recent scan of that frame.

| Reason | Observation | Accounting |
|---|---|---|
| `recognized` | Found and displayed | Recognized |
| `omitted` | Found but outside the output limit | Recognized |
| `unlabeled` | Displayed without a name | Recognized |
| `not-discovered` | Neither target nor ancestors matched the rules | Successful actions can become candidates |
| `not-observed` | Matches rules but lacks a snapshot of this node, as with a newly inserted button | Separate |
| `hidden`, `disabled`, `offscreen`, `obscured` | Target was unavailable or obstructed | Separate |

`overview.coverage` divides recognized targets by recognized plus missed targets among classifiable successful samples. An empty denominator returns `null`. Failures are separate. Unresolved nodes yield no sample. Drags record both ends. Studio clicks use the hit coordinates. Grouped typing observes the first insertion only.

The structural fingerprint includes the target, two child levels, and normalized classes. It ignores IDs, text, and input values, and normalizes numbers, UUIDs, and common state classes. The semantic fingerprint covers role, type, cursor, focus, and the presence of selected ARIA attributes. Samples with both fingerprints in common are grouped by action and source.

By default, misses in at least two distinct sessions qualify for `candidates`. Repeated clicks increase the event count only. Use the session, sequence number, and endpoint in `examples` to investigate. Review candidates manually. Mining never modifies plugins or enables rules automatically.

Samples append to `.browser-kit/.learning/samples/<sessionId>.jsonl`. Deleting steps or runs leaves these files intact. Close the session before deleting its sample file. Even normalized classes can reveal business information. Collection failures do not interrupt actions. Write failures mark the step with `LEARNING_WRITE_FAILED`.

## Studio inspection and snapshots

Open **More** above the preview to toggle automatic screenshots or keep-open, copy the current trace JSON, or reconnect the stream without changing ownership. The session sidebar asks for confirmation before closing a session or cleaning a stale record.

Quick commands include `snap --compact`, `inspect`, `text`, `tab-list`, and waits. Take over to click, fill, drag, type, scroll, manage tabs, reload, or navigate to HTTP(S) pages. Run `snap` in the command bar for its own references. Refresh them after taking or returning control. Try `fill "label:Full name" "Ada Lovelace"`. Up and Down recall the last 50 commands in this window. Esc collapses the bar. It excludes shell commands, `eval`, uploads, and local file access.

The timeline follows new entries until you scroll away. Return to the latest step to resume following. Filters count execution errors, warnings, and save failures separately. A visible step with a save failure may be missing from disk.

- `wait-for e1 --state=hidden` can track a rebuilt node using stable attributes verified as unique during scanning. Without a suitable locator, an expired reference fails. Clicks and fills recheck the original node and record. A missing frame can appear while waiting. Observe again after `FRAME_DETACHED` or `FRAME_NAVIGATED`.
- `snap --frame=outer` includes visible nested frames. Frame-scoped actions target only the specified frame.
- `snap --diff` compares up to 32,000 visible text characters per frame. `textChanges` returns at most 12 additions and 12 removals, each up to 160 characters. Ordinary input changes set `valueChanged` without returning values. A full list replaces the delta when more than 60 controls change, or when more than 15 change and exceed 60% of the displayed count. Output limits still apply.
- For truncated, compact, or incremental named snapshots, `snapshotFile` points to `.browser-kit/.snapshots/NAME.json`. It contains untrimmed controls and the page summary for that scope. The next write replaces it. Keep this file private.

### Performance benchmarks

For multi-step agents, the optional [Rust client](../native/README.md) supports `browser-kit -s=NAME pipe`. Keep the process open and send one JSON argument array per line, such as `["snap","--compact"]`. Run `npm run native:ipc` to compare fresh HTTP and IPC calls with a persistent connection.

See the [cross-tool benchmark](../benchmark/README.md) for snapshot size, latency, order safety and Agent tasks.

`npm run benchmark` measures snapshots, diffs, clicks, and JPEG capture on synthetic pages in local Chrome. It compares initial and empty incremental payloads for a 10,000-entry timeline. Each measurement uses a warm-up and ten samples. Local load affects timings.

Studio loads 150 recent entries and then uses a cursor. Step deletion or grouping refreshes the loaded range. Automatic capture can reuse a masked before image from the same page for up to 450 ms. A refresh or document change invalidates it. Browser Kit takes a fresh after image and can save it while annotating the before image. The trace references only images successfully written and archived.

### Try the purchasing demo

The [purchasing workspace](../examples/workspace.html) simulates approvals in memory. Reload to reset it.

```powershell
$url = ([uri](Resolve-Path ./examples/workspace.html).Path).AbsoluteUri
browser-kit -s=desk open $url --run=desk --shots
Start-Process (browser-kit -s=desk show | ConvertFrom-Json).studio
browser-kit -s=desk snap --compact
```

In Studio's controls panel, search for `PO-1042` and select **查看详情** (View details). The blue outline marks the control without clicking. Filter by reference, role, name, first table column, or state. The timeline can filter by human or CLI actions, failures, and screenshot availability. Run `snap` after handoff and `browser-kit -s=desk close` when finished.

### Live view and input

**Switching sessions.** Open the link from `browser-kit -s=demo show` or enter from the Execution Center. The session name selects the initial page. Anyone with the link can view and take control of all sessions under this Browser Kit home. Switching releases this window's lease and leaves the original session paused. The legacy `--workspace` flag still works.

**Acting on controls.** After taking over, search for and select a control. Explicitly choose click, double-click, right-click, hover, or fill. An empty fill clears the field. Each action rechecks the node and record. Reselect expired targets. Manual actions respect screenshot settings. Adjacent insertions merge into one timeline entry with a count when they come from the same viewer and focused node, at most five seconds apart. A focus change, another action, or a different viewer breaks the group. Raw JSONL and handoff records keep the individual actions.

**Display.** Switch themes in the header and resize the sidebar near the bottom right. A local preference cookie shares theme, layout, outlines, and zoom across ports on the same host. With cookies disabled, settings last for the current page only. The cookie excludes tokens, session names, and entered text.

- Show all visible outlines or only the smallest control under the pointer. Green `eN` labels are CLI references. Orange `vN` labels are temporary preview IDs and cannot target CLI actions. Taking control invalidates old `eN` references. Overlays stay out of the target page, screenshots, and replay. Refreshing the preview preserves the CLI diff baseline.
- Use the zoom buttons or click the percentage to fit. While viewing, F toggles fullscreen, H toggles hover outlines, 0 fits, 1 restores actual size, and + or − zooms between 25% and 400%. Shortcuts pause during takeover or text entry.
- During takeover, the wheel scrolls the target. Alt + wheel pans the preview vertically, Alt + Shift + wheel horizontally. Click a field to use an input method editor, or send text from the input bar. The candidate window follows caret updates after clicks, keys, scrolling, and input. Custom-drawn controls may be less precise.
- Password, one-time-code, and private fields use the control origin. Trace key parameters exclude typed values. Ordinary text can still appear in screenshots, labels, and summaries.

### Reading a snapshot

- JSON `context` groups headings, table headers and rendered row counts, dialogs, and messages by frame. `signals` may include `modal`, `mask`, and `alert`. Tables count visible DOM rows only.
- Dialog controls rank higher. Offscreen controls and those blocked at the center rank lower. The default limit is 85 controls, or 200 for a single frame. Use `snap --limit=30` to adjust it or `--limit=0` for all. `omitted` reports the remainder. Scans and reference assignment still cover the full set.
- `--diff` compares displayed lists. Ranking changes can move a live node out of the list, so `removed` does not prove deletion. Changing the page, URL, document, frame scope, or limit starts with a full result. The SDK accepts `{cmd:'snap',limit:30,diff:true}`.
- `snap --compact` returns short `lines`. With `--diff`, the prefixes `+`, `~`, and `-` mark additions, changes, and removals. The summary reflects current state. The SDK accepts `{cmd:'snap',compact:true,diff:true}`. Address anonymous frames with aliases such as `--frame=@frame-1`.
- Recognition covers native controls, ARIA roles, and selected Ant Design and Element Plus classes. Explicit roles take precedence. States include selected, expanded, read-only, required, invalid, disabled, and obscured. `obscured` estimates whether the center is covered. Refresh after layout changes.
- Labels and summaries omit text inside `data-private` and plugin `privateSelectors` regions. Other visible data can appear in row labels, summaries, screenshots, and output.

## Common actions

### Input strategies and diagnostics

Playwright is the default. On Chromium you can select `--input=cdp` for an individual `click`, `dblclick`, `rightclick`, `hover`, `drag`, `fill`, `type`, or `press`. The SDK accepts `input:'cdp'`. Both strategies validate targets. A failure never triggers an automatic retry using the other strategy.

```powershell
browser-kit -s=demo click e1 --input=cdp
browser-kit -s=demo fill e2 "Sample text" --input=cdp
browser-kit -s=demo press Enter --input=cdp
```

Both default Playwright and CDP double-clicks recheck the node, record binding, and position before each press. If dispatch has started and a later check or input fails, the result includes `DOUBLE_CLICK_UNCERTAIN` and `executed: null`. The first click may have taken effect. Check the record before proceeding and never automatically repeat the action.

CDP sends mouse events, inserted text, and keys through the browser protocol. Drag endpoints must share a viewport. Supported keys include letters, digits, arrows, editing keys, and Control, Shift, Alt, and Meta combinations. Prefer Playwright for complex shortcuts. Uploads and scrolling use dedicated implementations.

Check `error`, `category`, and `hint` or call `diagnose(error)` in the SDK. `READ_ONLY` and `NOT_EDITABLE` describe field restrictions. `OCCLUDED` indicates an obstruction, `OFFSCREEN` a target outside the viewport, and `FOCUS_LOST` a focus change while filling.

### Command reference

Prefix each command with `browser-kit -s=demo`. Get references from the latest snapshot. Targets can be references, text, `label:NAME`, or `css:SELECTOR`. Ambiguous writes fail. Use `--frame=MAIN` for the main page or match a frame name or URL fragment. Snapshot references check the original record binding. Text and CSS resolve against the current page.

| Task | Examples |
|---|---|
| Page | `open URL`, `reload`, `snap --diff --frame=child` |
| Mouse | `click e1`, `dblclick e1`, `rightclick e1`, `hover e1`, `drag e1 e2 22` |
| Forms | `fill "label:Name" "Ada"`, `type "more text"`, `press Control+A`, `fill e3 -- --literal` |
| Upload | `upload "css:input[type=file]" a.txt b.txt` or `upload "Choose file" a.txt` |
| Scroll | `scroll down`, `scroll -300 --frame=child`, also up, left, right, top, bottom |
| Wait | `wait 250`, `wait-loading 5000`, `wait-for "Done" --exact --state=visible --timeout=3000`, `wait-for css:.loading --state=hidden` |
| Inspect | `text --frame=child`, `text --sel=css:main --html`, `inspect e1`, `eval "document.title"` |
| Tabs | `tab-list [--timeout=MS]`, `tab-new URL`, `tab-select 0`, `tab-close 1`. Indices start at zero. Use `close` for the last tab. |
| Screenshots | `screenshot page.png --full-page`, `screenshot item.png --sel=e2 --padding=8`, `screenshot crop.jpg --clip=0,0,640,360` |
| Trace | `trace`, `trace --md steps.md`. The latest trace remains available after a normal close. |
| Cleanup | `close` ends the current session. Run `browser-kit close-all` separately to close all named sessions in this project. |

Waits use milliseconds and accept up to 30,000. Navigation, reloads, uploads, clicks, double-clicks, and key presses check visible frames for `aria-busy`, indeterminate progress bars, and plugin `maskSelectors`. Clicks, double-clicks, and key presses watch the source for popups for about 450 ms. Other probes normally take about 300 ms. Navigation and reload can finish earlier on a fully loaded single-frame page with no plugins, no observed data requests or loading masks, and 120 ms of DOM inactivity. Persistent masks can extend the wait to about ten seconds and produce warnings. Timers may still start work after a quiet interval. Use `wait-for` or `wait-loading` to confirm a specific outcome.

After a page crash, the next command attempts to create a blank tab and invalidates old references. On `PAGE_CRASHED` or `PAGE_REPLACED`, reopen the target and verify the outcome. Browser Kit never replays the action automatically.

Scrolling prefers visible child frames and nested scroll containers before the document. Limit it with `--frame`. Drags interpolate between visible endpoints. `inspect` omits field values. Use only trusted expressions or functions with `eval`. Uploads send local files to the page. Screenshot paths overwrite existing files.

JSON input and the SDK use the same `cmd` names. Trace records action metadata and optional image filenames, omitting scripts, input values, and file contents. Normal closure writes to `.browser-kit/.traces/` and replaces the previous trace with the same name. Use `--run` to keep separate session logs.

```jsonl
{"cmd":"wait-for","ref":"css:#ready","state":"visible","timeout":3000}
{"cmd":"fill","ref":"label:Name","value":"Ada","frame":"child"}
{"cmd":"drag","ref":"e1","to":"e2","steps":15}
{"cmd":"upload","ref":"css:input[type=file]","files":["a.txt"]}
{"cmd":"tab-select","index":0}
{"cmd":"screenshot","path":"page.png","fullPage":true}
```

## Plugins

Load trusted local modules explicitly. Plugins run with your Node.js privileges. Repeat `--plugin=PATH` for multiple modules. ESM default exports and CommonJS `module.exports` are supported. The SDK accepts `launch({plugins:[plugin]})` or `createSession(page,{plugins:[plugin]})`.

```js
import { definePlugin } from './index.js'
const plugin = definePlugin({
  name: 'orders',
  selectors: ['.order-action'],
  recordKeys: ['data-order-id'],
  modalSelectors: ['.order-confirm'],
  maskSelectors: ['.order-loading'],
  privateSelectors: ['[data-private]']
})
```

`selectors` adds control patterns and `recordKeys` names record attributes. Visible dialogs and loading masks produce `modal` and `mask` signals. Each plugin needs a unique name.

Async `detect`, `beforeAction`, `afterAction`, `onError`, and `summarize` hooks receive `{page,cmd}`. Returning false from `detect` skips hooks for the action while declarative selectors remain active. Throwing from `beforeAction` cancels the operation. Post-action failures produce warnings to avoid accidental replays. Summaries appear under `plugins` in snapshots.

### Custom perception and execution

All hooks below support async functions. Initialization runs independently of `detect`. Other hooks run in plugin order. Detection runs again after navigation and popup switches. Keep private data out of summaries, descriptions, and locators.

| Hook | Inputs and results |
|---|---|
| `setupContext`, `setupPage` | Receive `{context}` and `{page,context}` respectively. Initialize the context once per session and each activated page once. Attached pages initialize on first use. |
| `describeControl`, `resolveLabel`, `resolveRole` | Receive `{page,frame,node,control}` with an ElementHandle. Return an object with `label`, `role`, and `description`, or a label or role string as appropriate. Private controls skip these hooks. |
| `rankControl` | Same inputs. Return a numeric adjustment. Dialogs add 100 points, offscreen controls lose 10, and blocked centers lose 5. |
| `summarizeFrame` | Receives `{page,frame}`. Serializable results appear under `plugins` in the matching context entry. |
| `resolveTarget` | Receives `{page,frames,target,cmd}`. The first nonempty result becomes a CSS selector. `eN` references always use the built-in binding check. |
| `buildLocator` | Receives `{node,frame}`. Return native CSS. Trace accepts it only if it uniquely identifies the nonprivate target. |
| `waitForReady` | Receives `{page,cmd}` after a write or navigation and before scanning. Set your own timeout. Failure produces `PLUGIN_READY_FAILED`. |

With the [orders plugin](../examples/orders.plugin.mjs), `click "@approve"` locates the approval button. Use a snapshot reference to check whether the order has changed since the scan.

To keep application-specific plugins with your application, create a custom CLI entry point.

```js
import { createCLI } from './index.js'
import { fileURLToPath } from 'node:url'
const pluginPaths = [fileURLToPath(new URL('./examples/orders.plugin.mjs', import.meta.url))]
await createCLI({ pluginPaths }).run()
```

## Try the order binding check

Run this example in PowerShell at the repository root. The demo deliberately reuses a button for a different order.

```powershell
npm ci
npm test
$url = ([uri](Resolve-Path ./examples/orders.html).Path).AbsoluteUri
browser-kit --headed --run=orders --key=data-order-id $url
```

1. Find **通过** (Approve) in the first snapshot. It starts as `e1`. Click **切换订单** (Switch order) directly in Chrome. The button node stays in place.
2. Enter `click e1` in the tool terminal. Expect `STALE_REF` and an empty approval log.
3. Run `snap --diff` to see the new reference, then `pause`. Click **通过** in Chrome.
4. Enter `resume Approved` for handoff counts and a fresh snapshot. Earlier references expire. Keep secrets out of notes.
5. Enter `close`. Reuse the same run ID in the same directory to group sessions. Review the merged timeline offline with `browser-kit --run=orders --report`.

## Command protocol

In an interactive terminal, use `open URL`, `snap`, `snap --diff`, `click e1`, `fill e2 text`, `pause`, `resume NOTE`, and `close`. In a pipeline, send one JSON command per line on stdin. Each produces one response line on stdout. EOF or `close` ends the session. This PowerShell example uses a local page.

```powershell
@'
{"cmd":"open","url":"data:text/html,<button>Hello</button>"}
{"cmd":"click","ref":"e1"}
{"cmd":"snap","diff":true}
{"cmd":"close"}
'@ | browser-kit
```

Successful writes return `executed: true`. A stale reference or paused operation returns `false`. If execution is uncertain, `executed` is `null`. Check the page before attempting another submission. `refreshRequired` means the action was sent but the snapshot failed. Any command error makes the pipeline exit with a nonzero code.

## JavaScript

```js
import { launch } from './index.js'

const session = await launch({ recordKeys: ['data-order-id'] })
try {
  const view = await session.send({ cmd: 'open', url: 'data:text/html,<button>Hello</button>' })
  console.log(await session.send({ cmd: 'click', ref: view.controls[0].ref }))
} finally {
  await session.close()
}
```

Attach to an existing Playwright page with `createSession(page,{headed:true})`. Call `dispose()` to release control handles. The caller owns the page lifecycle. Attaching does not install manual event counters. SDK failures throw exceptions.

## Behavior and limits

- Browser Kit checks common row keys, record IDs, and indices by default. Repeat `--key` to supply additional attributes. Rescan when a control or binding changes. Detection can miss changes without a reliable identifier, a record that switches away and back, or a change between validation and input. References belong to one session.
- Snapshots cover common controls on the main page and visible frames. Diffs compare visible text and ordinary input changes. Values are compared in the page and only change flags are reported. Text echoed elsewhere can appear in diffs. Clicks use a Playwright trial and a binding recheck. Verify business outcomes separately. Browser Kit cannot undo actions.
- In `--headed` mode, `pause` blocks automated writes. `resume` assigns new references. Handoff counts cover observed click, change, and submit events. Pages can influence these counts, so they are unsuitable for an audit trail.
- Optional `--run` logging writes per-session `.browser-kit/RUN_ID/*.jsonl` files in the project. They include times, sequence numbers, commands, outcomes, handoff counts, and optional screenshot filenames. Terminal output may include page labels and notes. Avoid real credentials.
- The npm package is private and unpublished. Review redistribution rights for the source and dependencies before publishing.
