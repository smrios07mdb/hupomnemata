# Proposal

## Why

An assistant connected over MCP can plan the day but cannot see or change the settings that shape it, such as how many tasks Today holds or when a day begins.

## What Changes

- A read tool, `get_settings`: the synced preferences a person can change in the app.
- A write tool, `update_settings`, for a short list: the Today limit, day start, week start and time format. Any other name is refused by name.

Out of scope: every other setting's write, the in-app assistant (its disclosure does not name settings), REST and the CLI.

ROADMAP.md: none. This is a Hupomnemata-only change. No new environment variable, no op log change.

## Capabilities

### New Capabilities
- `hupo-assistant-settings`: which settings an assistant can read and change.

### Modified Capabilities

None edited, so upstream's spec files don't conflict on a merge.

## Impact

- New: `internal/agenttools/read_hupo_settings.go`, `internal/agenttools/write_hupo_settings.go`.
- Upstream lines edited: listed in `HUPOMNEMATA.md`, "Merging upstream".
