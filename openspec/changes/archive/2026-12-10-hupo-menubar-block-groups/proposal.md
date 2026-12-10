# Proposal

## Why

Since P6 the menu bar's blocker has had no source of block groups: it gets an empty list, and Settings › Blocking says groups move to the server in P8. Change `hupo-site-block-groups` put them on the server. This change makes the menu bar read, cache, edit and enforce them, and sends a blocked tab to the server's blocked page.

## What Changes

- `menubar/src/ot/blockGroups.ts`: list, create (with an `Idempotency-Key` kept for the form's life), patch and delete over REST. ISO weekdays map to the menu bar's JS days here only; `sortOrder` is the server's `position`.
- The groups are read after sign-in, at launch, when the popover is shown, every 5 minutes and after each write, one read at a time. Each successful read is cached in `hup:mb:block-groups` with its owner; a failed read keeps the blocker on the cached list; a 401 signs out. Sign-out and an account change clear the cache.
- Settings › Blocking edits groups inline: Add group and Edit open one form (name, sites one per line, focus, schedule with days and hours, daily allowance); Delete group asks inline. The server's message for a refused field shows by that field.
- The shell's exempt origin and blocked page move to `https://hupomnemata.fly.dev/` and `/hupo/blocked.html`; the old dashboard is no longer exempt.

Out of scope: reordering groups, a web app editor (D7), usage counts on the server.

ROADMAP.md: none. This is a Hupomnemata-only change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-menubar`: block groups come from the server, cached, and are edited in Settings › Blocking.
