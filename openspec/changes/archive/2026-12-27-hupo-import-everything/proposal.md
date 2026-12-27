## Why

Importing your own export into an empty account lost goals and their values, calendar frames and slots, half-done habit amounts, request forms, Resurface dates and comments on notes, and nothing said so. The data was in the file; the importer reads a fixed list of kinds that was not extended. A ZIP export also left out the file of a note moved to a differently shared project.

## What Changes

- The import restores every kind the export writes, with the same ids, so links between them hold.
- Comments written by the account that made the export come back as the importing account's, on tasks and on notes (the owner's choice, 2026-12-27).
- The ZIP export holds the file of a moved note; the import stores it as the copy's own file.
- The encrypted-account import and the readable copy carry the same kinds.
- `docs/import.md` names what an import leaves out, and one test fails when the export gains a kind that is neither restored nor named.

## Capabilities

### Modified Capabilities

- `data-import`: own exports restore every kind; comments of the exporting account come back.

## Impact

`internal/importer`, the ZIP export in `internal/httpapi`, `web/src/lib`. No new route, op field or dependency. Older exports import as before.
