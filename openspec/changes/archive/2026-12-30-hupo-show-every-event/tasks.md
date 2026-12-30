## 1. Fixes, each with a test that failed before it (`web/src/lib/hupo/calendarShows.test.tsx`)

- [x] 1.1 A range asked for while another loads is loaded too ("two ranges asked at once")
- [x] 1.2 A failed delete shows the event again; Retry and Discard work ("a delete the calendar refuses")
- [x] 1.3 Every view marks a failed change ("the refused delete on screen")
- [x] 1.4 An offline delete stays hidden ("an offline delete")
- [x] 1.5 A failed request does not drop the range asked for meanwhile ("a range asked while a request fails")
- [x] 1.6 The phones' own Today and Upcoming say a change was not saved (`web/src/app/hupo/nativeNotSaved.test.tsx`)

## 2. Records and checks

- [x] 2.1 List the upstream lines in `HUPOMNEMATA.md` and add the changelog fragment. Verify: `make repo-check`.
- [x] 2.2 `npm test` and `npm run typecheck` in `web/`.
