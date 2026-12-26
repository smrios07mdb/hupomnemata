# Moving the end of an entry past midnight

## Why

In a finished entry across midnight, a changed end alone was the one nearest to the old end. In an entry from 22:00 to 00:30, an end of 14:00 landed on the afternoon before the start, so the edit was refused.

A timer started at 05:30 and still running at 00:40, corrected to 04:30 to 05:15, landed about four hours in the future, because two times before 06:00 always went on the new day.

## What Changes

- In a finished entry across midnight, a changed end alone is the first such time from the start on, as it already is when both times change.
- Two times typed on a running timer go on the new day only when that start is not after now.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `time-tracking`: Editing an entry's times.
