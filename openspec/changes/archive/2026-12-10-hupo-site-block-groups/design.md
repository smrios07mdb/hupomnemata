# Design

## D1. Entity

`block_group`, personal scope like `frame`, written only through ops. Ids come from `ids.New()` (or the `Idempotency-Key` derivation) and are per account, so `internal/sync/idhome.go` is not changed.

| Field | Kind | Default on create | Rule |
| --- | --- | --- | --- |
| `name` | string | required | 1–80 characters after trimming |
| `domains` | string list | `[]` | each lowercased and trimmed, valid by the menu bar shell's `valid_domain` (a leading `www.` is kept as typed), duplicates dropped, 0–200 |
| `enabled` | bool | `true` | |
| `block_in_focus`, `block_on_schedule`, `daily_limit_on` | bool | `false` | |
| `schedule_days` | weekdays | `"1,2,3,4,5"` | ISO 1–7, sorted, distinct |
| `schedule_from`, `schedule_to` | clock | `"09:00"`, `"17:00"` | `HH:MM`; equal is refused; `from` after `to` is an overnight window, as the old dashboard allowed (`SiteBlockingSection.tsx`, `pastMidnight = scheduleTo <= scheduleFrom`) |
| `daily_limit_minutes` | positive int | `30` | 1–1440 |
| `position` | number | max live + 1 | |
| `created_at`, `updated_at` | number | now | `updated_at` is set on every write |
| `deleted_at` | nullable number | `null` | |

No field is a content field. The menu bar cannot encrypt, so an encrypted account stores its groups in plain text, as upstream does for themes (`docs/site-blocking.md` says so).

The entry is declared in a fork-only file, `internal/sync/hupo_blockgroup.go`, whose `init` adds it to `sync.Schema` and to `sync.Plural` as `block-groups`. `ops.go` is at `internal/codesize`'s 1,100-line limit and `streamExport` at its 150-line limit, and both allow-lists are empty, so neither can take a line. The generated op schema reads `ops.go` only, so the web does not know the entity and skips its ops (`web/src/lib/ops.ts`); `schema_fixture_test.go` leaves it out of the shared fixture (one added line), and `hupo_blockgroup_test.go` pins the entry field by field instead, and proves no package variable or other `init` reads `Schema` or `Plural` before it runs.

## D2. Routes

`internal/httpapi/blockgroups.go`, modelled on `frames.go`: `signedIn` policy, so read tokens may read and every write by a `read` or `agent` token is refused 403 `insufficient_scope`. JSON is camelCase (`blockInFocus`, `scheduleDays` as a number list, `dailyLimitMinutes`, `createdAt`, …). Invalid values answer 400 `invalid_input` with `error.field` naming the camelCase field; the 51st live group answers 422 `limit_reached` (the code and status frames use). A PATCH is validated against the merged group. DELETE writes `deleted_at` and answers 204; a deleted or unknown id, or another account's, answers 404. A keyed create whose derived id exists replays it with 200 and `Idempotent-Replayed: true`, like time entries.

`sync.Plural` also feeds the generic `/api/v1/{collection}` routes. The dedicated routes are more specific patterns, so every method on `/api/v1/block-groups` and `/api/v1/block-groups/{id}` reaches them; `TestBlockGroupsGenericRoutesShadowed` proves no request takes the generic, unvalidated path. A DELETE answers 204 with no body, like the generic delete and frames, so the OpenAPI ratchet of operations without a response example moves from 94 to 95.

## D3. Export and import

Export: the `Plural` key `block-groups`, every group with deleted ones as tombstones, like frames. Import: a new importer kind `block_group`, restored with its id like a theme or an objective (a tombstone restored deleted), undone like them. There is no MCP tool yet: `TestToolSurfaceIsClosed` and `mcp_test.go` pin the tool list in hand-written upstream lines, so `list_block_groups` comes with the Krisp plan after P10.

## D4. Blocked page

`web/public/hupo/blocked.html` and `hupomnemata-mark.svg`, copied from the old dashboard. Static files under `web/public` are served by the embedded web app without a session. The page has inline style only (CSP `default-src 'self'`), no script, no outside URL; the reason line is picked by CSS `:target` on `#focus`, `#schedule` or `#limit`.

## Data model impact

One new entity, additive. No field of an existing entity changes. No dependency; no effect on image size or memory.
