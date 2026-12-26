# Four faults in site groups, import and the menu bar's settings

## Why

- The Mac's blocker refused what the server accepts: over 20 groups, over 50 sites in a group, or a name over 40 characters. It refuses the whole set, so one such group kept every later change from the Mac, with no message.
- An encrypted account that imported its own export lost its site groups. The device leaves out every collection it does not know.
- The menu bar read "keep open subtasks" once, at launch. After a change in the web app, a check-off still completed the subtasks.
- Save on an unchanged group sent an empty change, which the server refuses. The form said the server could not be reached.

## What Changes

- The blocker's limits are the server's: 50 groups, 200 sites, 80 characters.
- The device uploads site groups with the structure of an own export.
- An import holds site groups to the same limits as the routes: a group outside them is an error row, one past the 50th is skipped.
- The menu bar reads the setting with each list.
- Save with nothing changed closes the form.

No data change, no new op field, route, setting or package. ROADMAP.md: none (bug fixes).

## Capabilities

### Modified Capabilities

- `hupo-menubar`: Check-off with undo; Block groups from the server; Block groups edited in Settings.
- `hupo-site-block-groups`: Block groups in the export and the import.
