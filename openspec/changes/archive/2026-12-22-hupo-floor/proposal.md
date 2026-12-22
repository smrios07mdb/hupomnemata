# Proposal

## Why

The five screens used most (Today, Inbox, Upcoming, a project and the task page) were measured against a minimum for reading on a phone. Text was 11.5 to 15 px, the phone task page had no level-one heading, a reminder's Dismiss competed with the screen's one filled button, and three errors did not say what to do next.

## What Changes

- On a phone, running text and fields are 16 px, second lines and table cells 14 px, labels and captions 13 px. Only the type tokens change, in `web/src/brand/floor.css`; desktop sizes stay.
- The phone task page has one level-one heading with the task's title, for screen readers.
- A reminder toast's Dismiss is a plain button.
- The empty task title's placeholder uses the faint tone.
- "History could not be loaded.", "Older activity could not be loaded." and "This file could not be opened." also say how to retry.

Out of scope: desktop type sizes, the attachment removal confirmation, a filled button on the phone task page and on desktop Today and Upcoming.

ROADMAP.md: none. This is a Hupomnemata-only change and advances no upstream roadmap item. No new environment variable, no op log change.

## Capabilities

### New Capabilities
- `hupo-floor`: the minimum reading sizes and structure Hupomnemata holds its most used screens to.

### Modified Capabilities

None edited, so upstream's spec files don't conflict on a merge. On a phone, `hupo-floor` overrides the sizes `design-system` gives the list, secondary and prose steps.

## Impact

- New: `web/src/brand/floor.css`, imported by `web/src/brand/fonts.css`.
- Changed: `ReminderToasts.tsx`, `PhoneTaskView.tsx`, `PhoneTaskPage.tsx`, the three strings and their catalogs.
- A theme's list size (`type.list`, at most 15 px) no longer changes text on a phone.
- No server, API, sync or data model impact.
