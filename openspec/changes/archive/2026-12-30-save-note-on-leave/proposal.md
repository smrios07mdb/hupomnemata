# Note text typed just before the app closes is kept

## Why

The save a note starts as the page hides or closes is a chain of database reads and one write. A page that is going away does not finish it, so the last words typed in a task, project or note text could be lost on a reload, a closed tab or a closed phone app.

## What Changes

- A note's document is also kept in the browser's storage, in the same turn as the save starts, and removed once the save is done.
- The next start merges what is left into the stored note. The merge is the one two devices' edits already get, so an edit made elsewhere in the meantime stays.
- The late write carries the time the words were typed, as an offline edit does, so a plain-text rewrite made later on another device still wins.
- Text typed in the Markdown source is applied as the page closes.
- Signing out removes the kept text, and a signed-out page keeps none.

No server or database change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `web-app`: A typed note is saved when the page closes (new).
