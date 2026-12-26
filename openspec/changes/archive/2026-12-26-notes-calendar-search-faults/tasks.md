## 1. Fixes, each with a test that failed before it

- [x] 1.1 Copied notes keep their files (`noteAttachments.test.ts` "several notes moved to a shared project", "deleting a shared project")
- [x] 1.2 A title is saved to its own note (`noteTitle.test.tsx`)
- [x] 1.3 The popover keeps an event's days (`eventEdits.test.ts`)
- [x] 1.4 Exceptions written in another form (`internal/calfeed` `TestCancelledAndMovedInAnotherForm`)
- [x] 1.5 Search finds a word far down a task's note (`palette.test.tsx`)

## 2. Records and checks

- [x] 2.1 List the upstream lines in `HUPOMNEMATA.md` and add the changelog fragment. Verify: `make repo-check`.
- [x] 2.2 Run every part of `make check`.
