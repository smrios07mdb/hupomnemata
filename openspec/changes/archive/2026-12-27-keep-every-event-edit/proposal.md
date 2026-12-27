# Keep every calendar event edit

## Why

Two faults lost what a person did to a connected calendar's event:

- A second edit made soon after the first could be refused and dropped, and the event drawn twice. A move gives an event a new id, and the second edit still named the old one. An answer that never came back was later taken for a change made by someone else.
- Undo of a deleted event did nothing when the delete was being sent, when an earlier edit had just been answered, or when it had already arrived. It also dropped a move made just before the delete.

## What Changes

- An edit made on an older copy of an event applies to the event as it is now.
- A request without an answer is remembered. The device asks the server what became of it before it says anything was refused.
- Undo of a delete brings the event back, with what was changed just before. When the delete may have arrived, the device writes the event again, which succeeds only while the event still exists.
- When the calendar already holds the delete, Undo says it cannot bring the event back. OpenTodo cannot create events yet (`calendar-event-create`).

No server change, no route, no data change, no op field, no new dependency. One new message. ROADMAP.md: none (bug fixes).

## Capabilities

### Modified Capabilities

- `calendar-event-edits`: Edits are queued offline and converge on the calendar.
