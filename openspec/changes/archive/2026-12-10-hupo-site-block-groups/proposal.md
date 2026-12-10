# Proposal

## Why

The Hupomnemata menu bar blocks sites on the Mac by groups of domains, but since the move to OpenTodo (P6) it has no source of groups: the blocker gets an empty list. The old dashboard kept groups in its own database. P8 keeps them on the Hupomnemata server as an ordinary OpenTodo entity, so they are synced, backed up and exported like everything else, and moves the page a blocked tab is sent to onto the same server.

## What Changes

- A new personal entity `block_group` in the op schema: name, domains, enabled, three triggers (during focus, on a schedule, a daily allowance), the schedule's days and hours, the allowance's minutes, position. Fields converge by last-writer-wins like every field.
- Dedicated REST routes `GET/POST /api/v1/block-groups` and `GET/PATCH/DELETE /api/v1/block-groups/{id}`, writing through `ApplyStrict`. Create honours `Idempotency-Key`. At most 50 live groups and 200 domains per group.
- `GET /api/v1/export` carries the groups as `block-groups`, deleted ones as tombstones; the own-export importer restores them.
- A static page `/hupo/blocked.html` (and its mark) that loads signed out, with no script and no outside request.
- `docs/site-blocking.md`.

Out of scope: an MCP tool (none yet; `list_block_groups` comes with the Krisp plan after P10, because upstream tests pin the tool list), enforcement (the Mac's menu bar shell does it, from the last list it read), usage counts (they stay on the Mac), a web screen for groups, `/api/v1/sync` support in the menu bar, any change to OpenTodo's web app.

ROADMAP.md: none. This is a Hupomnemata-only change. No new environment variable. The op log gains one entity, additively; no field of an existing entity changes.

## Capabilities

### New Capabilities
- `hupo-site-block-groups`: block groups on the server, their REST routes, export and import, and the blocked page.

### Modified Capabilities

None.
