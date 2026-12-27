## 1. Fixes, each with a test that failed before it

- [x] 1.1 The creation holds the template alone; typed text is an edit after it (`dailyNotes.test.ts` "the first letters typed on each both show", "keys typed while the note is written")
- [x] 1.2 A day keeps its own draft and typed keys (`dailyNote.test.tsx` "no letter typed there goes to the day before")
- [x] 1.3 A trashed day comes back with its files (`dailyNotes.test.ts` "the files removed with the note come back")
- [x] 1.4 A note with two bodies keeps both (`dailyNotes.test.ts` "already has two bodies")
- [x] 1.5 With no template, an empty creation of the day clears nothing (`dailyNotes.test.ts` "a later empty creation of the day")

## 2. Records and checks

- [x] 2.1 List the upstream lines in `HUPOMNEMATA.md` and add the changelog fragment. Verify: `make repo-check`.
- [x] 2.2 The web tests of the notes and the type check.
