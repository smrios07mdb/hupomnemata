# Faults in routines, Focus and time entries

## Why

Five faults lost tracked time, ran a routine at the wrong moment or gave a wrong total:

- Switching workspace ended the running Focus session and stopped its time entry.
- After a clock change a scheduled routine was skipped in spring, and a routine for a due task ran twice in autumn.
- Resuming after "Pause all rules" ran what came due during the pause.
- Editing a time entry's note dropped the seconds of its times, and an entry past midnight could turn into one of more than a day.
- The routine step "Tracked time" counted time on tasks in the Trash, which Statistics leaves out.

## What Changes

- The Focus session looks for its task in every workspace.
- The scheduler counts the times a clock change jumps over, and names a due by its own date and time.
- Resuming moves the time triggers to now.
- The entry form writes only the times that were changed, on the night the entry belongs to.
- "Tracked time" leaves out the Trash, on the server and on the device.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fixes).

## Capabilities

### Modified Capabilities

- `focus-mode`: Focus screen.
- `automation-rules`: Time triggers; Idempotent runs; Limits and pauses.
- `time-tracking`: Editing an entry's times (new).
- `routines`: Step catalogue.
