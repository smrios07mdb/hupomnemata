# No doubled events after a read-only password is replaced

## Why

A calendar that is read-only and a password that can only read answer a delete alike. A project given another calendar while such a password was in use made calendar sync forget its old events. After a new password, the events were written in the new calendar and the old ones stayed for good.

## What Changes

- A task that still gets an event keeps the record of its old one until the new event is written.
- A task that gets none keeps it too. The delete is tried again until the account accepts a write elsewhere, or discovery marks only some calendars, that one among them, read-only.
- A refused delete in a calendar tasks left still never stops the connection.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `calendar-sync`: A calendar per project.
