# A rewrite takes the place of the lines still waiting

## Why

A line an assistant adds to a note waits until a device merges it. A rewrite of the whole note replaced only the stored text, so the next device added the waiting lines after it. A line the rewrite had kept showed twice, and a line it had removed came back. `get_task` also returned a version that covered those lines without showing them.

## What Changes

- A replacement that names the version it read and passes the check clears the waiting lines in the same transaction: `update_tasks`, `update_project`, `update_note`, `PATCH` with `If-Match` and `ot`.
- While lines wait, `body_version` also names them, so a line that arrives with an earlier clock still refuses the rewrite and is never cleared unread.
- `get_task` shows the waiting lines under `untrusted_text.appended`, on the server and on the device.

No op field, no route, no environment variable, no change to the look. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `mcp-server`: A rewrite names the version it read.
- `rich-text-editing`: Plain-text replacement checks the version.
