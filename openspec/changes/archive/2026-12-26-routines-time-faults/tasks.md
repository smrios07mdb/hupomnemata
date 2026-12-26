## 1. Fixes, each with a test that failed before it

- [x] 1.1 A Focus session runs on in another workspace (`focusWorkspace.test.tsx`)
- [x] 1.2 Clock changes neither skip nor repeat (`internal/rules` `TestScheduleWhenTheClockGoesForward`, `TestDueReachedOnceWhenTheClockGoesBack`)
- [x] 1.3 Resuming does not catch up (`TestResumeDoesNotCatchUp`)
- [x] 1.4 An edited entry keeps its times and its night (`timeEdit.test.tsx`)
- [x] 1.5 Tracked time leaves the Trash out (`TestTrackedTimeLeavesTheTrashOut`, `trackedTime.test.ts`)

## 2. Records and checks

- [x] 2.1 Add the changelog fragment. The edited upstream lines are listed in the pull request for the tidy pass.
- [x] 2.2 Run every part of `make check`.
