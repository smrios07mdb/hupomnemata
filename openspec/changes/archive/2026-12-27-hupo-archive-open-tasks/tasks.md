## 1. Fixes, each with a test that failed before it

- [x] 1.1 Sub-projects count, at any depth (`web/src/lib/hupo/autoArchive.test.tsx` "open tasks in sub-projects")
- [x] 1.2 The pass waits for a good sync (same file, "the daily pass waits for a good sync")
- [x] 1.3 Undo restores what the pass archived (same file, "Undo")

## 2. Records and checks

- [x] 2.1 List the upstream lines in `HUPOMNEMATA.md` and add the changelog fragment. Verify: `make repo-check`.
- [x] 2.2 `npm test` and `npm run typecheck` in `web/`.
