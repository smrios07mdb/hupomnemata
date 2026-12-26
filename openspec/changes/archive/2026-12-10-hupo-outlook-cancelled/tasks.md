# Tasks

## 1. Rule

- [x] 1.1 `hupoMarkOutlookCancelled` in `internal/calfeed/hupo_cancelled.go`, called once from `Fetch` before `ExpandContext`. Verify: `go test ./internal/calfeed -run TestHupo -count=1`.

## 2. Tests

- [x] 2.1 `internal/calfeed/hupo_cancelled_test.go` drives `Fetch` against a test server: free `Canceled:`, `Cancelled:` and lower case hidden; busy `Canceled:` and a normal free event kept; a free `Canceled:` override removes its instance. Verify: `go test ./internal/calfeed ./internal/httpapi -count=1`.
