# Show every calendar event, and say when a delete failed

## Why

Two faults hid events that are in the calendar:

- Moving quickly to a far week or month could leave it empty. A second date range was dropped while another loaded.
- An event whose delete failed stayed hidden, so Retry and Discard, which are in its popover, could not be reached.

## What Changes

- A range asked for while another loads is loaded after it, and both are kept.
- A failed delete shows its event again. Every view marks an event with a failed change as not saved.
- An offline delete still stays hidden while it waits.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `calendar-event-edits`: Edits are queued offline and converge on the calendar.
- `calendar-feeds`: the device cache.
