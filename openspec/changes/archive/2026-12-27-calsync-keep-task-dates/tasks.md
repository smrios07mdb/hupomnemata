## 1. Fix, with tests that failed before it

- [x] 1.1 A project given another calendar keeps its dates and moves its events, in both orders of the addresses (`TestProjectGivenAnotherCalendar`, `TestGraphProjectGivenAnotherCalendar`)
- [x] 1.2 Going back to one calendar does the same (`TestBackToOneCalendar`)
- [x] 1.3 An answer cut short, with or without pages, loses no date and hides no change (`TestAnswerCutShort`)
- [x] 1.4 An old calendar turned read-only does not stop the connection (`TestOldCalendarTurnedReadOnly`, `TestGraphOldCalendarTurnedReadOnly`)
- [x] 1.5 Appointments are never stored from a cut list (`TestShownCalendarCutShort`)

## 2. Records and checks

- [x] 2.1 Update `docs/calendar-sync.md` and add the changelog fragment.
- [x] 2.2 Run the checks of `make check` that this change touches.
