# Proposal

## Why

The menu bar miscounts breathing sessions in two cases. A pause with no end date hides "Breathe" the way graduating does, so the next session made a second "Breathe" habit. And the habit was logged for the calendar date, so a session after midnight was refused as a future day when the account's day starts later.

## What Changes

- A "Breathe" paused with no end date is still the habit sessions go to. The pause goes on.
- A session is logged for the logical day it started in, by `day_start`, and a new "Breathe" is due from the logical today.

Out of scope: a second "Breathe" habit already made is left as it is.

ROADMAP.md: none. This is a Hupomnemata-only change and advances no upstream roadmap item. No new environment variable, no op log change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-menubar`: which habit breathing sessions go to, and which day they count for.

## Impact

- Changed: `menubar/src/ot/hosts.ts`, `ot/drain.ts`, `sessionSync.ts`.
- A changed `day_start` reaches the menu bar within a day, as for Today.
- Needs a new menu bar build. No server, API, sync or data model impact.
