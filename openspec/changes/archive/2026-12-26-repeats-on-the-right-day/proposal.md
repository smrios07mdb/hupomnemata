# Repeats on the right day

## Why

Five faults put a repeating task or a habit on the wrong day, or with the wrong person:

- A repeating task completed through the server (`PATCH`, the occurrence routes, `complete_tasks`, CalDAV, public links and task pages) counted from the server's date. For someone in New York on the evening of the 13th the server already says the 14th, so a daily task last due on the 12th jumped to the 15th and the 13th and 14th were lost. The API guide described this as a limit; the app, the rules and the habit tools already use the person's own day.
- `log_habit`, its route, the routine step and reaching a habit's daily amount recorded today's check-in of an overdue habit on the day it was first due, and said they had logged today. The app's own check-in was fixed in #2798.
- That check-in left a habit exactly one day late due today, on the day just kept, so its reminder could still fire.
- Completing the current occurrence through its own route neither reopened a recurring checklist nor passed a rotating chore on, as every other completion does.
- A UTC `UNTIL` from a calendar app on a task fixed to a time zone was read as its UTC date, a day late west of Greenwich and a day early east of it.

## What Changes

- Server completions use the person's logical today (reported zone and day start); a zone named in the call still decides.
- Logging today on an overdue habit scheduled today records today and moves the habit past today, on every path.
- `POST …/occurrences/{date}/complete` on the current occurrence reopens the checklist and passes the turn.
- A UTC `UNTIL` is read in the due's zone.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fixes).

## Capabilities

### Modified Capabilities

- `recurring-tasks`: the day a server completion counts from; completing an occurrence through the API.
- `habits`: Checking in an overdue habit.
- `caldav-sync`: repeat end dates from clients.
