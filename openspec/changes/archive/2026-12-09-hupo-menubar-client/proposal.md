# Proposal

## Why

Hupomnemata's macOS menu bar app still lives in the old repository and reads the old Supabase backend. The server now runs OpenTodo (P5), so the menu bar moves into the fork and talks to OpenTodo's REST API instead. The API facts it builds on are in `menubar/OPENTODO-CONTRACT.md` (items 1–3 and 5).

## What Changes

- The menu bar moves into the fork as a self-contained `menubar/` package (its own `package.json`, lock file, Vite, TypeScript and Tailwind config). No root `package.json`, no change to upstream build files or the `Makefile`.
- Sign-in becomes a server URL plus a pasted full API token, kept in the macOS Keychain (service `net.mdblabs.hupomnemata.menubar`, account `api-token`). A read token is refused at sign-in; a 401 at any time returns to sign-in with "Token no longer valid".
- Today is read with `GET /api/v1/tasks` and filtered on the Mac with a port of the web app's Today rule (`inToday`, `overdueInToday`, the archived and assignee exclusions, the logical day with `user_prefs.day_start`, the web app's order). One shared test vector runs against both the port and the web functions. Habits are left out of the rows and the tray count.
- Check-off writes `completed_at` with a 5 s Undo. Open subtasks complete with the parent (unless the account keeps them open) and reopen with Undo. Recurring tasks get no Undo.
- The scratchpad sends each line through `POST /api/v1/quick-add/parse`, then `POST /api/v1/tasks` with a per-line `Idempotency-Key` saved with the draft, so a retry never doubles a task. No project means the Inbox.
- The last good task list is cached and shown with an "Offline" line when the server cannot be reached.
- Row labels show the project name, or Inbox. The footer's Open Hupomnemata opens the signed-in server.
- Until P7/P8: the session ledger is not drained and no ledger row is deleted; site blocking gets an empty, read-only backend.
- Pomodoro, Spotify, meditation, hotkeys and the Rust shell move unchanged, apart from Keychain commands, the dashboard URL argument, the CSP and the HTTP plugin the API calls go through.

Out of scope: focus and breathing sessions on the server (P7), block groups (P8), migration (P9), the OpenTodo app sign-in flow, MCP, any change to the Go server or the web app's behavior.

ROADMAP.md: none. This is a Hupomnemata-only change and advances no upstream roadmap item. No new environment variable, no op log change.

## Capabilities

### New Capabilities
- `hupo-menubar`: the Hupomnemata macOS menu bar app as an OpenTodo REST client.

### Modified Capabilities

None. The web app gains one fork-only test file (`web/src/lib/hupo/`) and no behavior.

## Impact

- New: `menubar/` (web view, Tauri shell, tests, README), `web/src/lib/hupo/today.vectors.json` and its test.
- No server, API, sync or data model change. The web app's bundle is unchanged (the vector test is test-only).
- `hupo-image.yml` ignores `menubar/**`; the vector test under `web/` runs there.
