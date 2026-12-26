## 1. Fixes, each with a test that failed before it

- [x] 1.1 Server completions on the user's day (`internal/httpapi` `TestCompletionsUseTheUsersDay`, `TestPublicLinkCompletesOnTheOwnersDay`)
- [x] 1.2 Logging today on an overdue habit (`internal/agenttools` `TestLogTodayOnAnOverdueHabit`, `habitActions.test.ts` "an amount reached today", "a routine logging today")
- [x] 1.3 A habit one day late moves past today (`habitActions.test.ts` "one day late")
- [x] 1.4 The occurrence route reopens the checklist and passes the turn (`internal/httpapi` `TestCompletingAnOccurrence…`)
- [x] 1.5 A UTC `UNTIL` in the due's zone (`internal/caldav` `TestUntilIsReadInTheTasksZone`)

## 2. Check

- [x] 2.1 Docs, changelog fragments, `make docs`, `make check`
