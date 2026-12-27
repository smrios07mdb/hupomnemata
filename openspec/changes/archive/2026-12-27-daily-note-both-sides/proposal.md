# Both sides of a daily note

## Why

Today's note begun on two devices before they sync showed only one side's writing, with no message. The first letters typed were part of the note's creation text, so each device built its own body and one body showed. The spec promises both lines.

Two smaller faults sit on the same path:

- Letters typed fast while the day changed on screen landed in the day before.
- Opening a day whose note was in the Trash left the files removed with it behind.

## What Changes

- A daily note is created from the template alone. What was typed into the draft is then written as an edit of the document, on a line of its own.
- Each day on screen keeps its own draft, typed keys and editor.
- Opening a trashed day restores the files removed with the note, as restoring from the Trash does.

No data change, no new op field, no route, no environment variable. A note that already has two bodies is left as it is. ROADMAP.md: none (bug fixes).

Out of scope: two devices whose templates fill differently (`{{time}}`, another app language) still build two bodies. `PUT /api/v1/daily-notes/{day}` and the routine step restore a trashed day without its files, as before.

## Capabilities

### Modified Capabilities

- `daily-notes`: One note per day.
