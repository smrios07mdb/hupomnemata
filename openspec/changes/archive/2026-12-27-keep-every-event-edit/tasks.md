## 1. Fixes, tested against a made-up calendar server

- [x] 1.1 A second edit applies to the event as it is now (`web/src/lib/hupo/eventEdits.test.ts`)
- [x] 1.2 An unanswered request is checked before anything is reported (same file)
- [x] 1.3 Undo of a delete brings the event back, or says it cannot (same file)

## 2. Records and checks

- [x] 2.1 The new message in every catalog. Verify: `make i18n-check`.
- [x] 2.2 List the upstream lines in `HUPOMNEMATA.md` and add the changelog fragment. Verify: `make repo-check`.
