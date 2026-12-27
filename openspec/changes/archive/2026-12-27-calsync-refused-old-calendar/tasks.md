## 1. Fix, with tests that failed before it

- [x] 1.1 A project given another calendar while all writes are refused doubles no event (`TestAccountRefusesWritesWhileCalendarChanges`, `TestGraphAccountRefusesWritesWhileCalendarChanges`)
- [x] 1.2 Refused deletes with nothing to write are tried again (`TestAccountRefusesWritesWithNothingToWrite`)
- [x] 1.3 They are forgotten on proof the refusal is one calendar's (`TestReadOnlyOldCalendarForgottenAfterAWriteElsewhere`, `TestEveryCalendarMarkedReadOnlyKeepsOldLinks`)
- [x] 1.4 They neither starve other deletes nor hurry the next check (`TestManyRefusedDeletes`)

## 2. Records and checks

- [x] 2.1 Update `docs/calendar-sync.md` and add the changelog fragment.
- [x] 2.2 Run the checks of `make check` that this change touches.
