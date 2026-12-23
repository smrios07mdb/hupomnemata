# Tasks

## 1. Server

- [x] 1.1 Plan pausing and resuming in `internal/habits`. Verify: `go test ./internal/habits` runs `habitPause.vectors.json`.
- [x] 1.2 Drop reminders of a paused habit. Verify: `go test ./internal/push -run Paused`.
- [x] 1.3 Add `pause_habit` and `resume_habit`, and `paused` and `paused_until` in reads. Verify: `go test ./internal/agenttools -run 'Pause|Older'`.

## 2. App

- [x] 2.1 Resume a paused habit with Undo. Verify: `npx vitest run src/lib/hupo`.
- [x] 2.2 Show the paused line on the habit's page and task page. Verify: `npx vitest run src/app/hupo`, and the page at 1280 and 390 px in light and dark.

## 3. Records and checks

- [x] 3.1 Document the tools in `docs/mcp.md` and `docs/contributing/hupomnemata-assistant.md`. Verify: `make docs-check`.
- [x] 3.2 List the upstream lines in `HUPOMNEMATA.md` and add the changelog fragment. Verify: `make repo-check`.
