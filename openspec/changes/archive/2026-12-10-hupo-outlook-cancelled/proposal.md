# Proposal

## Why

Outlook's published calendars keep a cancelled meeting in the feed with `STATUS:CONFIRMED`, renamed `Canceled: …` and marked free (`TRANSP:TRANSPARENT`). Calendar feeds already hide `STATUS:CANCELLED` events, but not these, so cancelled meetings still show in Day and Week. On 2026-12-10 the subscribed Outlook calendar had 17 such events (12 of them overrides of a recurring series), every one free.

## What Changes

- Before expansion, a calendar-feed event that is free and whose summary, trimmed, starts with `Canceled:` or `Cancelled:` (any case) is treated as cancelled. A busy event with that title stays.
- A cancelled override (`RECURRENCE-ID`) removes its instance, as `STATUS:CANCELLED` does; the series' original time does not come back.

Out of scope: CalDAV calendar sync, the Graph path, the web app and the menu bar. Cancelled events are hidden, not shown greyed out.

ROADMAP.md: none. This is a Hupomnemata-only change. No new environment variable, no op schema change.

## Capabilities

### New Capabilities
- `hupo-calendar-feeds`: Hupomnemata's additions to calendar feeds.

### Modified Capabilities

None.
