# The automatic archive never hides an open task

## Why

The daily pass could hide open tasks in two ways:

- A project whose own tasks were long finished was archived together with a sub-project that still had a task due. Undo brought back only the parent.
- A device that slept or was offline archived a project before it had received a task added elsewhere, and the archive then hid it on every device.

## What Changes

- Open tasks and recent completions in sub-projects, at any depth, count for the project above them, in the daily pass and in the offer.
- The daily pass runs only right after a sync that gets through. Offline it does nothing.
- Undo brings back every project the pass archived, and none that was archived before.

No data change, no new op field, no route, no environment variable, no change to the look. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `trash-and-history`: Automatic archive of completed projects.
