## 1. Fix, with tests that failed before it

- [x] 1.1 A sent entry claims its stored file; a wrong size, a wrong digest, another account and a missing file do not (`hupo_reclaim_test.go`)
- [x] 1.2 The upload route compares size and digest (`hupo_reclaim_test.go`)
- [x] 1.3 An item whose file is gone says so (`missingFiles.test.tsx`)

## 2. Records and checks

- [x] 2.1 Add the changelog fragment and list the edited upstream lines.
- [x] 2.2 Run one full restore locally with made-up data, then the checks of `make check` that this change touches.
