## 1. Server, each with a test that fails without it

- [x] 1.1 Project appends: rules, roles, compaction, encryption, REST, export and import (`internal/sync/hupo_project_appends_test.go`, `internal/httpapi/hupo_note_version_test.go`, `internal/importer/notes_test.go`)
- [x] 1.2 `append_description` keeps typing, in both orders and with one side offline (`TestProjectAppendKeepsTyping`)
- [x] 1.3 Rewrites with an old, a current and a missing version, for a task and a project (`TestRewriteChecksTheVersionRead`, `TestRewriteOfSeveralTasks`, `TestAgentRestRewriteNeedsVersion`)
- [x] 1.4 `ot mcp --decrypt` seals the append (`internal/cli/encryption_test.go`)
- [x] 1.5 A rewrite replaces the waiting lines it read (`internal/sync/hupo_covered_appends_test.go`, `TestRewriteReplacesTheLinesRead`)

## 2. Web

- [x] 2.1 Devices merge project appends, in both orders and offline (`web/src/lib/hupo/projectAppends.test.ts`)
- [x] 2.2 An updated app merges what the old one stored (same file, "an older app")
- [x] 2.3 The on-device assistant checks the version (`web/src/lib/hupo/noteVersion.test.ts`)
- [x] 2.4 Routines on the device append (`web/src/lib/rules/run/usecases.test.ts`)

## 3. Records and checks

- [x] 3.1 `docs/mcp.md`, `docs/api.md`, `docs/sync.md`, `docs/e2ee.md`, the assistant skill, `HUPOMNEMATA.md` and the changelog. Verify: `make docs-check repo-check`.
- [x] 3.2 `go test ./...`, the full web suite (`npm test`) and the type check on this Mac, and again in the pull request's checks.
