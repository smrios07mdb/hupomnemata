# Proposal

## Why

OpenTodo 1.25 gives a start date an optional time: on its start day the task stays out of Today until then. The menu bar ports the Today rule, so without this it lists such a task hours before the web app does.

## What Changes

- The menu bar's Today holds back a task that starts today at a later time, unless it is due or its deadline has passed.
- Four cases in the shared Today vector cover the rule for the web functions and the port.

ROADMAP.md: none. This is a Hupomnemata-only change and advances no upstream roadmap item. No new environment variable, no op log change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-menubar`: the Today rule reads `start_time`.

## Impact

- Changed: `menubar/src/ot/today.ts`, `loadToday.ts`, `ot/prefs.ts`, the shared vector and its two tests.
- A task whose time comes while the popover is open appears at the next refresh, within 5 minutes.
- No server, API, sync or data model impact.
