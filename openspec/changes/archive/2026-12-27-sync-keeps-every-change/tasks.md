## 1. Kinds new in an update

- [x] 1.1 The server serves the past operations of named kinds (`internal/sync/hupo_past_kinds_test.go`, `internal/httpapi/hupo_past_kinds_test.go`)
- [x] 1.2 The app asks once, resumes after a stop, and syncs with an older server (`web/src/lib/hupo/syncKeepsEveryChange.test.ts`)

## 2. Comments over the limit

- [x] 2.1 They wait and go in order, none dropped or doubled, with their edits, files and deletions (same web test)
- [x] 2.2 The server keeps a request's comments in order (`TestCommentLimitKeepsTheBatchInOrder`)

## 3. Records and checks

- [x] 3.1 `docs/sync.md`, `docs/api.md`, the API description and surface, `HUPOMNEMATA.md` and the changelog
- [x] 3.2 The full Go and web suites and the type check
