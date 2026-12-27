## 1. Server

- [x] 1.1 Failing tests for both cases, late sync and shared projects (`go test ./internal/sync -run 'TestPurgeKeeps|TestLateSync'`)
- [x] 1.2 `internal/sync/hupo_trash_keep.go`, called from the purge and apply paths (`go test ./internal/sync`)
- [x] 1.3 Deleting device behind, move to a shared project, late task after a shared purge (`go test ./internal/sync ./internal/httpapi -run 'TestPurge|TestLateSync|TestSyncKeeps'`)

## 2. Web

- [x] 2.1 Failing test, then keep a purged project's live tasks until the next pull (`npm test -- hupo/trashKeep trash` in web/)

## 3. Docs

- [x] 3.1 Sync and API reference, fork page and changelog entry (`make docs docs-check`)
