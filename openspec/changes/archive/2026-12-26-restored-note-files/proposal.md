# Files of restored and copied notes

## Why

Two faults remained after copies of notes began to take their files along:

- A note restored from the Trash came back without the files that had moved to its copy, with broken pictures. The Trash does not list files.
- A copy of a note whose document holds more than its description (two devices' edits merged over the 64 KB value cap) lost the later text once the note had a file.

## What Changes

- Restoring a note from the Trash also restores the files removed with it.
- A copy keeps the note's document, its pictures renamed, also when the document is over the value cap.
- The scenario for a deleted project promises the Trash, not an Undo that does not exist.

Also fixed, with no requirement change: the focus a new note asks for on its title no longer carries to the next note opened.

No data change, no new op field, no route, no environment variable. Out of scope: an Undo for deleting a shared project. ROADMAP.md: none (bug fixes).

## Capabilities

### Modified Capabilities

- `attachments`: Attachments move with their note.
