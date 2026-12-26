# Moving the end of an entry past midnight

## Why

In a finished entry across midnight, a changed end alone was the one nearest to the old end. In an entry from 22:00 to 00:30, an end of 14:00 landed on the afternoon before the start, so the edit was refused.

## What Changes

- In a finished entry across midnight, a changed end alone is the first such time from the start on, as it already is when both times change.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `time-tracking`: Editing an entry's times.
