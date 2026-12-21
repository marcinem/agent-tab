# Agent tab

Your T3 Code sessions on every new tab: what needs you, what's running, what just finished, and every thread T3 still has open.

Chrome starts a small local script (a native messaging host) that reads T3 Code's local database, read-only, and pushes changes to the extension within a second. No server, no open port, no account.

## Setup (macOS, Node 24.2+)

1. `npm run install-host`
2. Open `chrome://extensions`, turn on developer mode, click "Load unpacked" and pick the `extension` folder.
3. Open a new tab.

After pulling or editing, click reload on Agent tab in `chrome://extensions` so the background worker and the host restart. A new tab alone only reloads the page.

The icon shows how many threads need you. Click a note to open that thread in T3 Code. If you use Codex, its plan limits show on the paper strip.

## Limits

- Reads T3's internal tables, not a public API. A T3 update can break it.
- Codex limits come from Codex's own session logs in `~/.codex/sessions`, read-only. They're as fresh as your last Codex session.
- macOS only for now.
- If you move this folder or change Node versions, run `npm run install-host` again.
