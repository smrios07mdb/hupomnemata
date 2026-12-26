# Faults in notes, calendar and search

## Why

Five faults lost something a person wrote, showed an event on the wrong day or hid a match:

- Moving several selected notes across sharing scopes, and deleting a shared project, copied the notes without their files. The files went to the Trash with the originals and pictures in the text broke.
- A title typed just before another note opened was saved onto that other note, over its title.
- The event popover ended an event over several days on its first day, and could not move an event that crosses midnight.
- A cancelled or moved day of a repeating calendar event stayed at its old place when the calendar named that day in another form than the event's start.
- Ctrl+K missed a task whose match was past the first 2,000 characters of its note.

## What Changes

- One helper plans a note's copy with its files; the note menu, the bulk move and the project deletion use it.
- The title field belongs to one note and saves to it.
- The popover keeps the days an event spans.
- Exceptions of a repeating event are matched in the form of its start.
- Search lists the tasks the Notes index finds, once each.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fixes).

## Capabilities

### Modified Capabilities

- `attachments`: Attachments move with their note.
- `standalone-notes`: Writing a standalone note.
- `calendar-event-edits`: Events are edited in Day and Week.
- `calendar-feeds`: Occurrence window and expansion.
- `command-palette`: Notes in search.
