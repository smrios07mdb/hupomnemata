# Tasks

## 1. Entity

- [x] 1.1 `block_group` in `sync.Schema` and `sync.Plural` from `internal/sync/hupo_blockgroup.go`; the fixture test leaves it out. Verify: `go test ./internal/sync -run 'TestHupoBlockGroup|TestSchemaMatchesSharedFixture|TestGeneratedOpSchema'`.

## 2. Routes

- [x] 2.1 `internal/httpapi/blockgroups.go`: list, create (with `Idempotency-Key`), get, patch, delete, with validation and the 50-group limit. Verify: `go test ./internal/httpapi -run TestBlockGroups -count=1`.

## 3. Export and import

- [x] 3.1 Export key `block-groups` with tombstones; importer kind `block_group`; generic routes shadowed. Verify: `TestBlockGroupsExportImport`, `TestBlockGroupsGenericRoutesShadowed`.
- [x] 3.2 No MCP tool (deferred to the Krisp plan after P10). Verify: `go test ./internal/agenttools ./internal/mcp` unchanged.

## 4. Blocked page and docs

- [x] 4.1 `web/public/hupo/blocked.html` and its mark. Verify: `npm run build` in web/ puts both under `dist/hupo/`; `TestBlockGroupsBlockedPage`.
- [x] 4.2 `docs/site-blocking.md`, the routes in `docs/api.md`, the regenerated OpenAPI and v1 surface, changelog fragment. Verify: `make docs-check`.

## 5. Gates

- [x] 5.1 `go test ./...`, web tests in three zones, `make docs-check repo-check openspec-validate deploy-check`.
