# Editing an entry past midnight or still running

## Why

Two cases of editing a time entry's clock times picked the wrong day:

- In an entry across midnight, a start moved back by more than 12 hours landed on the next day, after the end. The edit was refused, or with a new end saved on the following day.
- A timer still running past midnight placed every typed time on the day it started.

## What Changes

- In an entry across midnight, a changed start is the latest such time not after the end. With both times changed, they are on the day the entry began unless both are after midnight.
- A running entry counts as ending now: a typed start is the latest such time not in the future, and a typed end follows the start.
- A timer left on for a day or more keeps its start on the day it began.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `time-tracking`: Editing an entry's times.
