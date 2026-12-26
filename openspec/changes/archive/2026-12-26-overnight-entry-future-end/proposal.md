# Keeping an overnight entry's end out of the future

## Why

In a finished entry across midnight, a changed end alone goes to the first such time after the start, with no look at the current time. An entry from 22:00 to 00:30, edited at 10:00 the next morning to end at 21:50, was saved as ending that evening, almost 12 hours ahead, and counted 23 h 50 m.

## What Changes

- An end that has passed no longer moves alone to a time more than five minutes after now. It is refused as before the start.

An entry logged ahead, whose end is still to come, can move its end as before. No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `time-tracking`: Editing an entry's times.
