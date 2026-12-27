## 1. Fix, each with a test that fails without it

- [x] 1.1 The note as shown after an append and a rewrite, for a task, a project and a standalone note (`TestRewriteReplacesWaitingLines`)
- [x] 1.2 A line with an earlier clock refuses the rewrite, before the plan and between plan and write (`TestRewriteKeepsALineItDidNotRead`)
- [x] 1.3 `get_task` shows the waiting lines (`TestGetTaskShowsWaitingLines`, `web/src/lib/hupo/noteVersion.test.ts`)
- [x] 1.4 A named replacement clears the lines in the sync transaction, an unnamed one leaves them (`TestRewriteCoversTheLinesOfItsVersion`); devices converge on the rewrite (`web/src/lib/hupo/projectAppends.test.ts`)
- [x] 1.5 `ot mcp --decrypt` opens them in `get_task`, and a rewrite clears them on an encrypted account (`internal/cli/encryption_test.go`)

## 2. Records and checks

- [x] 2.1 `docs/mcp.md`, `docs/api.md`, `docs/sync.md`, the assistant skill, the tool descriptions, `HUPOMNEMATA.md` and the changelog
- [x] 2.2 The full Go and web suites and the type check
