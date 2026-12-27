# Keeping task dates when a calendar changes or answers in part

## Why

Calendar sync took every event it did not see for one the person deleted, and removed the task's date. Two ordinary cases led there:

- A project given another calendar: the old events were looked for in the new calendar and not found.
- A calendar server that cuts a long answer short: the events it left out were not found either.

## What Changes

- Only the events in the calendar being read are compared with its answer. Events in another calendar move to the one their task now goes to.
- The cycle of the connection's own calendar also clears the events left in a calendar no project uses any more.
- An answer with a `507` is continued from its sync token. Without one, the events OpenTodo wrote are read back by address. The appointments shown in Day and Week are read in smaller pieces, never stored in part.
- An old calendar that can no longer be written keeps its events, and the connection goes on syncing.

Out of scope: choosing another calendar for the whole connection, which still leaves the events already written where they are. No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `calendar-sync`: Calendar changes come back to the task; A calendar per project.
