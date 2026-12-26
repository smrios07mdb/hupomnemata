## 1. Fixes, each with a test that failed before it

- [x] 1.1 A restored note gets back the files removed with it (`noteAttachments.test.ts` "restoring a note from the Trash")
- [x] 1.2 A copy keeps a document longer than its description (`noteAttachments.test.ts` "a note whose document is longer")
- [x] 1.3 A new note's title focus stays with that note (`noteTitle.test.tsx` "takes the focus a new note asked for")

## 2. Records and checks

- [x] 2.1 List the upstream lines in `HUPOMNEMATA.md` and add the changelog fragment. Verify: `make repo-check`.
- [x] 2.2 `npm test` and `npm run build` in `web/`.
