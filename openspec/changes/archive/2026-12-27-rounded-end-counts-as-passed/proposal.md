# Counting a rounded-up end as passed

## Why

An end up to five minutes ahead is saved as now, rounded up. Until that time came, the check that keeps an overnight entry's end out of the future was skipped. At 00:40 an entry from 22:00 given an end of 00:45, then changed at 00:41 to end at 21:50, was saved as ending the coming evening and counted 23 h 50 m.

## What Changes

- The old end gets the same five minutes as the new one: up to that far ahead it counts as passed.

An entry logged further ahead can move its end as before. No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `time-tracking`: Editing an entry's times.
