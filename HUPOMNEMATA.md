# Hupomnemata

Hupomnemata is a modified version of [OpenTodo](https://github.com/OpenTodoApp/OpenTodo),
a free, open-source to-do app licensed under the AGPL-3.0. OpenTodo's licence and
copyright notices are kept unchanged (`LICENSE`). This fork is also AGPL-3.0-only.

- Upstream: https://github.com/OpenTodoApp/OpenTodo
- This fork: https://github.com/smrios07mdb/hupomnemata
- Based on: OpenTodo v1.17.2 (`3e627c7`)

## Branches

- `main`: an unmodified mirror of upstream `main`.
- `hupo`: the deployed branch. Upstream release tags are merged into it.

## Changes from upstream

| Date | Change | Where |
| --- | --- | --- |
| 2026-12-09 | Fork notice; the app's Source code link points to this fork | `HUPOMNEMATA.md`, `web/src/app/SettingsView.tsx` |
| 2026-12-09 | Brand fonts: Newsreader for the `text-display`, `text-h1` and `text-h2` steps, IBM Plex Mono for mono, body stays Inter (`hupo-brand-fonts`). If upstream renames those classes, headings fall back to Inter silently | `web/src/brand/`, one import line in `web/src/main.tsx`, `openspec/specs/hupo-brand/`, `changelog.d/Changed/hupo-brand-fonts.md` |
| 2026-12-09 | Menu bar app moved into the fork on OpenTodo's REST API (`hupo-menubar-client`): token sign-in (Keychain), Today, check-off with Undo, scratchpad. Self-contained package, nothing upstream edited; the Today rule is a port pinned by a vector shared with `web/src/lib/dayLists.ts` | `menubar/`, `web/src/lib/hupo/`, `openspec/specs/hupo-menubar/`, `docs/contributing/hupomnemata-menubar.md`, `changelog.d/Added/hupo-menubar-client.md` |
| 2026-12-10 | Menu bar focus and breathing sessions written to the server as plain time entries (`hupo-menubar-sessions`): live focus segments, ledger drain with derived keys, host tasks "Focus (no task)" and "Breathe", pomodoro lengths from `user_prefs`. One fork-only Go test pins the time-entry `Idempotency-Key`; no server code changed | `menubar/`, `internal/httpapi/hupo_timeentry_idempotency_test.go`, `openspec/specs/hupo-menubar/`, `changelog.d/Added/hupo-menubar-sessions.md` |
| 2026-12-10 | Server site block groups (`hupo-site-block-groups`): `block_group` entity declared in a fork file outside `ops.go`, REST routes `/api/v1/block-groups`, export key `block-groups` with tombstones, own-export import. Not content (plain text on encrypted accounts) | `internal/sync/hupo_blockgroup.go`, `internal/httpapi/blockgroups.go`, upstream lines listed in Decisions (P8), `docs/site-blocking.md`, `openspec/specs/hupo-site-block-groups/`, `changelog.d/Added/hupo-site-block-groups.md` |
| 2026-12-10 | Menu bar block groups (`hupo-menubar-block-groups`): read from the server with a cache, edited in Settings › Blocking, enforced by the blocker; the blocker exempts `https://hupomnemata.fly.dev/` | `menubar/`, `openspec/specs/hupo-menubar/`, `changelog.d/Added/hupo-menubar-block-groups.md` |
| 2026-12-10 | Blocked page served by the server at `/hupo/blocked.html` (no script, same-origin mark) | `web/public/hupo/` |

## Deploy

- Config: `hupo/fly.toml` (app `hupomnemata`, region `iad`, https://hupomnemata.fly.dev). One machine, 256 MB shared-cpu-1x, one 1 GB volume, no dedicated IPv4.
- Image: `.github/workflows/hupo-image.yml` tests every push to `hupo` and pushes `registry.fly.io/hupomnemata:<full sha>` (and `:hupo`). It never deploys.
- Deploy from the Mac, once `hupo-image.yml` is green for that SHA: `fly deploy -c hupo/fly.toml --image registry.fly.io/hupomnemata:<full sha> --ha=false`.
- Keychain items (account `hupomnemata`): `hupo-owner-password`, `hupo-backup-passphrase`, `hupo-b2-bucket`, `hupo-b2-endpoint`, `hupo-b2-key-id`, `hupo-b2-app-key`. Check each has a value (an item can exist and be empty), printing lengths only:

  ```sh
  for s in hupo-owner-password hupo-backup-passphrase hupo-b2-bucket hupo-b2-endpoint hupo-b2-key-id hupo-b2-app-key; do
    n=$(security find-generic-password -a hupomnemata -s "$s" -w 2>/dev/null | tr -d '\n' | wc -c | tr -d ' ')
    echo "$s $n"   # 0 means missing or empty
  done
  ```
- Actions secret `FLY_API_TOKEN`: Fly deploy token `hupo-image`, expires 2027-12-09.
- Backups: Backblaze B2 bucket `hupomnemata-backups-ovcitl`, prefix `hupomnemata`, daily 08:00 UTC, keep 7, encrypted.
- Settings → About reads **Self-built**: the image has no web signing key, so updates are not signature-checked.
- Every upstream workflow is disabled in the fork (`disabled_manually`); only `hupo-image.yml` runs.

### Decisions (P5)

- Registry: Fly's (`registry.fly.io/hupomnemata`) with a Fly deploy token, not GHCR (a first GHCR push is private and only the GitHub UI can make it public).
- Config in `hupo/fly.toml`, not `deploy/hupomnemata/`: `scripts/deploy-check.mjs` fails on any `deploy/<folder>` without an upstream checker.
- The workflow builds and pushes only; deploys run from the Mac with an explicit SHA, so a push never changes the live server.
- Unsigned web app (Self-built), accepted.
- Restore drill on the Mac with `bin/opentodo restore` at the deployed commit into a throwaway data dir, not a scratch Fly volume.
- Backup time 08:00 UTC (about 03:00 in New York).
- Region `iad`: `mia` is not offered by `fly platform regions`.
- The `check` job builds the web app (`scripts/ci-web-build.sh`) before `go test ./...`: `internal/web` embeds `dist`.
- `superfly/flyctl-actions` is pinned to tag `1.6` (`ed8efb3`, same commit as `v1`) with the comment `# v1.6.0`: the repo check wants vX.Y.Z and the tag has no patch number.
- API writes with the session cookie send `Origin: https://hupomnemata.fly.dev`: a cookie write without a JSON body (logo upload, `backups/test`, `backups/run`) is refused with `bad_origin` otherwise.

### Decisions (P6)

- Sign-in is a server URL and a pasted full API token (token `hupo-menubar`, Keychain item `hupo-menubar-token`). The app keeps it in the Keychain, service `net.mdblabs.hupomnemata.menubar`, account `api-token`, through Rust commands (`security-framework`) that answer the popover window only. A read token is refused; any 401 returns to sign-in with "Token no longer valid".
- `menubar/` is a self-contained package (own `package.json`, lockfile, Vite, Tailwind, TS config). There are no `@/` imports, nothing is imported from `web/src` at runtime, and no upstream build file or the Makefile is edited.
- The Today rule is ported to `menubar/src/ot/today.ts`. `web/src/lib/hupo/today.cases.json` (27 Today cases, 7 day-start cases) runs against both the port and the web functions.
- Habits (`habit: true`) are left out of the rows and the tray count. The web Today badge counts them.
- Check-off is `PATCH completed_at`, with a 5 s Undo. When `keep_open_subtasks` is false, open subtasks complete with the parent and reopen on Undo. Recurring tasks get no Undo.
- Scratchpad: parse, then create, keyed `hupo-sp-<uuid>`. Keys are saved with the draft, and a line leaves the draft only after its 201/200. Labels go as ids in `labels` (`docs/api.md:706`), not `label_ids` (the MCP shape). No project means Inbox.
- Preferences (`day_start`, focus fields) come from `GET /api/v1/export` at sign-in and at most once a day. Pomodoro still uses its local preferences.
- Offline, the last good list is cached and shown with an "Offline" line. There is no write queue beyond the scratchpad draft.
- Block groups get an empty, read-only backend ("Block groups move to the server in P8"; done in P8, see Decisions (P8)). The sessions ledger is not drained, and no code path deletes a row.
- The footer button "Open Hupomnemata" opens the signed-in server. MCP on the server stays off.
- **API calls go through Rust (fourth Rust edit).** The server's CORS parser (`ParseOrigin`, `internal/config/cors.go`) accepts only http and https origins. The popover's origin is `tauri://localhost`, so it cannot be allowed without changing upstream Go, and the web view's own fetch failed the preflight (405).
  - The client uses `tauri-plugin-http` 2.9.0, crate and `@tauri-apps/plugin-http` both. 2.10 needs Tauri 2.13, and Tauri stays at 2.12.5. The crate is built without default features, so it has no cookie jar.
  - `http:default` is granted in the popover's capability only, with the allowlist `https://hupomnemata.fly.dev/*`, `http://127.0.0.1:*/*`, `http://localhost:*/*`. The client refuses any other server before a request.
  - The plugin adds `Origin: tauri://localhost` itself. The server answers bearer requests with it normally; no `bad_origin` was seen.
- CSP `connect-src` is `ipc: http://ipc.localhost https://hupomnemata.fly.dev http://127.0.0.1:* http://localhost:*`; devCsp adds port 1421. No Supabase or Vercel origin is left.
- `docs/contributing/hupomnemata-menubar.md` is added: docs-check wants every spec listed by a page under `docs/`. It is the one `docs/` file P6 touches, which widens the P6 acceptance list by that path.
- System Events names the process `hupomnemata-menubar`, not `Hupomnemata` (see `menubar/README.md`).

### Decisions (P7)

- **Live focus.** Start and each resume: `POST /api/v1/time-entries {taskId}`, `Idempotency-Key: hupo-tl-<focusStartedAt>-<n>`. Pause and end close the segment with `PATCH {endedAt}`. The menu bar never calls `/time-entries/stop`.
- **Timer started elsewhere.** `GET /running` before a start; another running entry is closed by the start and a toast reads "Stopped the timer on <taskTitle>". Before a close, `PATCH` only while our segment is the running one; one started elsewhere during the focus is left running.
- **Live state.** `hup:mb:live` = `{focusStartedAt, plannedEndAt, taskId, segments:[{n,key,id|null,closeAt|null,closed}]}`, written before each request. A failed close is retried (with its original `closeAt`) before any later call; a failed start leaves `id` null and is not retried. Breathing has no live entry.
- **Drain.** Triggers: launch after sign-in, the `sessions` event, popover shown, every 5 min; one drain at a time, oldest row first. A focus row whose focus has segments with an id (in `hup:mb:live` or `hup:mb:live-done`, last 50) writes no entry and closes running segments at `row.endedAt`. Any other focus row is one closed entry, `endedAt = startedAt + activeMs`, note `pomodoro · <outcome>`; bare rows go to the focus host; a 404 moves the entry to the host with `· was: <title>`. A meditation row is an entry on Breathe (`breathe · <outcome>`) and `POST /api/v1/habits/<id>/log {state:done, date:<local start date>, timezone}`; a 400 `invalid_input` about the date is logged and the row still acked. Ack only after every write for the row answered 2xx; a 401 stops the drain (sign-in screen); any other failure stops it and keeps the row.
- **Ledger key `hupo-te-<kind>-<startedAt>` (deviates from the contract's `hupo-te-<ledger row uuid>`).** Rows have no uuid and `seq` restarts at 1 once the file empties; one focus and one breathing session run at a time, so kind plus start is unique, and the key survives a lost `localStorage`.
- **Pinned server behaviour** (`internal/httpapi/hupo_timeentry_idempotency_test.go`): a keyed closed entry and a keyed running start replay (200, same id, no ops); a different body under the key replays the first; two keys make two entries; a key shared with a task names two entities. A deleted time entry's key replays the entry **without `deletedAt`** in its JSON, so a replay cannot tell it was deleted (the drain does not need to). A deleted task's key replays the task **with `deleted_at` set** (`TestHupoTaskKeyedTombstoneReplay`), so host discovery can trust a replay: `fits()` refuses it and creates again.
- **Hosts.** Ids in `hup:mb:hosts`, checked on use. "Focus (no task)": exact title, else created `{"title":"Focus (no task)","start":"someday"}` key `hupo-host-focus`. "Breathe": an open, non-deleted, non-graduated habit, else created `{title, recurrence:"every day", due:{date:today}, habit:true}` key `hupo-host-breathe`. A tombstone replay creates again with `<key>-<Date.now()>`.
- **Pomodoro lengths** come from `user_prefs`, clamped (focus 1–180, short 1–60, long 1–90, every 1–12), and are sent with `pomodoro_configure` when they change. `compact` stays in `hup:mb:pomodoro`. Settings › Focus is read-only with "Set in Hupomnemata › Settings › Focus" and an Open button to the server's Settings.
- **Crash recovery.** At launch a live focus that is not the shell's current one closes at `min(now, plannedEndAt)` (with the `/running` check) and moves to `hup:mb:live-done`.
- **Accounts.** Sign-out: stop, one drain with a 5 s limit, then clear the token. `hup:mb:ledger-owner` holds the `/me` id; a different user triggers `sessions_clear` before the first write. Rows leave the ledger only by ack after their writes, or by clear on an account change.
- **Accepted deviations from the P7 prompt:**
  1. `pomodoro.rs` also stores a break's start (`end_phase` sets `started_at`), because the shell never kept it and `snapshot_json` could not give a break's `startedAt` otherwise. Still the one Rust file.
  2. Quit also waits up to 5 s (stop, close the segment, drain); otherwise a quit mid-focus would leave the segment running until the next launch and over-count it. Tested in `sessionSync.test.ts` ("quit mid-focus …"): one `PATCH` of our own segment, and with a server that does not answer the quit goes ahead after 5 s and the next launch closes the segment at the recorded quit time.
  3. An account change also forgets `hup:mb:live`, `hup:mb:live-done` and `hup:mb:hosts`, not just the ledger.
  4. A host create answering 409 (the key was first used with another day's body) creates again with `<key>-<ms>`, like a tombstone replay (`hosts.test.ts`: "a key whose first create differs (409) …").
- **Habit log side effect.** Logging a recurring habit done creates a completed occurrence copy of the task (`PlanHabitLog` returns a `Create`), titled like the habit with `habit` and `recurrence` null. The native run deleted the one it caused.
- **Native harness.** The Accessibility check is `tell application "System Events" to get UI elements enabled` (true): on this macOS SystemUIServer reports 0 menu bars even with access granted. The breathing overlay cannot be given key focus by automation, so Esc cannot be sent; the run let both sessions complete (3 min) instead of ending them at 65 s. The toast is not in the AX tree; it is covered by `live.test.ts`. Keystroke paste is unsafe when the popover has closed (keys go to the terminal); sign-in after the first was done by hand. Playwright is not in `web/` devDependencies; it was installed into a scratch folder.

### Decisions (P8)

- **Entity.** `block_group`, personal like `frame`: `name` (1–80 after trim), `domains` (string list, 0–200, lowercased, trimmed, duplicates dropped, a leading `www.` kept, each valid by a Go port of `blocker.rs` `valid_domain`), `enabled`, `block_in_focus`, `block_on_schedule`, `daily_limit_on`, `schedule_days` (ISO 1–7, the weekdays kind), `schedule_from`/`schedule_to` (`HH:MM`; equal refused; from after to is a window past midnight, as the old dashboard allowed: `SiteBlockingSection.tsx:241` `pastMidnight = scheduleTo <= scheduleFrom`), `daily_limit_minutes` (1–1440), `position`, `created_at`, `updated_at`, `deleted_at`. Defaults on create: enabled, no triggers, ISO 1–5, 09:00–17:00, 30 minutes, position max + 1. At most 50 live groups.
- **Not content (overrides P8 decision 1, Sergio's ruling).** `name` and `domains` are plain fields, like upstream themes: the menu bar cannot encrypt, so an encrypted account stores groups in plain text (`docs/site-blocking.md` says so).
- **Declared outside `ops.go` (Sergio's ruling).** `internal/codesize` caps `ops.go` at 1,100 lines and `streamExport` at 150, both were at the limit, and both allow-lists are empty. `internal/sync/hupo_blockgroup.go`'s `init` adds the entry to `Schema` and to `Plural` as `block-groups`. Consequences, all accepted:
  - the export key is `block-groups` and carries deleted groups as tombstones (frames precedent); the own-export import restores them deleted;
  - the generic `/api/v1/{collection}` routes match `block-groups`, and the dedicated routes shadow every one of them (`TestBlockGroupsGenericRoutesShadowed`);
  - the generated op schema reads `ops.go` only, so the web app does not know the entity and skips its ops (`web/src/lib/ops.ts:124`); no web file changed;
  - `schema_fixture_test.go` leaves `block_group` out of the shared fixture (one added line); `hupo_blockgroup_test.go` pins the entry field by field (kinds, defaults, no content fields or prefixes, the `Plural` key) and proves no package variable or other `init` in `internal/sync` reads `Schema` or `Plural` before it runs.
- **Routes.** `internal/httpapi/blockgroups.go`, modelled on `frames.go`, writes through `ApplyStrict`. camelCase JSON; `400 invalid_input` with `error.field`; the 51st live group `422 limit_reached` (the frames code and status, not 409); `404 not_found` for an unknown, deleted or other account's id; read and agent tokens may read, writes `403 insufficient_scope`. A keyed create replays with 200 and `Idempotent-Replayed: true` (time-entries precedent). DELETE answers 204: upstream's generic delete writes `http.StatusNoContent` (`collections.go:592`) and frames and slots document 204; the OpenAPI "200" on 58 deletes is the static analysis label. So `openAPIExamplelessMax` moves 94 → 95 (a body-less 204 cannot have an example; Sergio's ruling).
- **Import keeps ids** (like themes and objectives), not new ids.
- **No MCP tool (Sergio's ruling).** `TestToolSurfaceIsClosed` and `mcp_test.go` pin the tool list in hand-written upstream lines, so `list_block_groups` comes with the Krisp plan after P10.
- **Blocked page.** `web/public/hupo/blocked.html` and `hupomnemata-mark.svg`, copied from the old repo with only `href="./"` → `href="/"`; already script-free. Its test serves `web.Handler()`, so it needs a web build first.
- **Menu bar.** REST only through `tauri-plugin-http`, same allowlist, no CORS change. `src/ot/blockGroups.ts` maps ISO 1–7 ↔ JS 0–6 (7 ↔ 0) and `position` → `sortOrder`; `userId` from `/me`. Create keys `hupo-bg-<uuid>`, made when the form opens. The blocker's `listGroups` is the store's `read`, so every sync point reads; plus a 5-minute interval and a sync after each write. Cache `hup:mb:block-groups` = `{readAt, owner, groups}` (owner added so an account change is caught before the first read); a failed read and offline at launch answer the cache; a 401 signs out; sign-out clears it (`clearAccountData`). Edits patch only the changed fields. `ApiError` gains `field`.
- **Editor.** Settings › Blocking: group rows (switch, summary, usage, Edit), Add group, one inline form, inline delete question. No reordering.
- **Rust.** `blocker.rs` only: `EXEMPT_PREFIX = "https://hupomnemata.fly.dev/"`, `BLOCKED_PAGE = …/hupo/blocked.html`; the two exempt tests moved to the new origin, one case proves the old dashboard is no longer exempt.
- **OpenSpec.** Server change `hupo-site-block-groups` archived in Commit A (docs-check wants every `specs:` name of a docs page in `openspec/specs/`). Menu bar change `hupo-menubar-block-groups` ADDS its requirements: the main `hupo-menubar` spec never had a "block groups get an empty, read-only backend" requirement to modify (that line lived only in this file's P6 notes).
- **P7 R4 habit log 400:** the designed case (a breathing row dated before Breathe existed). Closed, nothing to change.
- **Upstream files touched** (added/changed lines): `internal/httpapi/router.go` +1; `internal/importer/importer.go` +3, `plan.go` +6, `profile_opentodo.go` +3, `service.go` +4; `internal/sync/schema_fixture_test.go` +1; `internal/httpapi/audit_routes_test.go` +2; `internal/httpapi/openapi_examples_test.go` 1 changed (94 → 95); `docs/api.md` +12; generated: `docs/openapi.json` +696, `internal/httpapi/openapi.json.gz` (binary), `internal/httpapi/testdata/v1_surface.json` +158. `ops.go`, `export.go`, the web app and the agenttools list are unchanged.

- **Deployed.** Commit A `80b9b55` (image run `48588460980`: check 12m49s, image 2m22s). Pre-deploy backup `opentodo-20261210-160656-85182aa2.tar.gz.enc`, 102,166 B; downloaded, decrypted (2 entries: `manifest.json`, `opentodo.db`) and restored with `opentodo restore` into a throwaway data dir (integrity ok), then deleted. Health `dev+80b9b55` within a minute, one machine. Live: `GET /block-groups` 200 `[]`; `/hupo/blocked.html` signed out 200 `text/html`, no script, no outside URL; `/tasks` 200; no `bad_origin`. `deploy-check` at the base `e6f0b58` and at P8: 237 pass, 1 fail, the same theme-kit assertion.
- **Native run `p812101124`** (new build by path, old app parked and restored; localStorage dump identical, sha `d0ef7092…`; ledger and usage absent before and after; "Block sites on this Mac" on before and after; old app Today 0/3 after):
  1. Created through Settings › Blocking: F (example.com, focus), S (example.org, schedule, Thursday only → `scheduleDays [4]`), L (example.net, 2 min a day); server matched each.
  2. Invalid site on F: the server's message showed under Sites; F unchanged (`updatedAt` same).
  3. S switch off → `PATCH enabled:false`. Bare focus: example.com → `blocked#focus` in 3 s. Focus entry and the run's "Focus (no task)" deleted by id.
  4. S on, no focus: example.org → `blocked#schedule` in 2 s.
  5. Allowance: example.net held in front (Chrome frontmost on all 23 probes) → `blocked#limit` at 123 s; `usage.tsv` one row, L's id only.
  6. Server `PATCH S enabled:false`, ⌥H twice: example.org stayed `org` for 15 s; Settings showed S off.
  7. Cache after quit: `hup:mb:block-groups` held F, S, L with the owner.
  8. Delete L in the UI (inline Delete/Keep): `GET` 404, list F, S. F and S deleted by id at the end; list `[]`, nothing running.
  9. Blocked page signed out (headless Chromium, fresh context): 200, heading "This site is blocked right now", 2 requests both same-origin, no console error.
- **Run deviations.** (1) The time inputs ignore AX value and increment actions, and the popover cannot take keystrokes, so S's From/To were set by bearer `PATCH` (11:35–11:47, then again 11:51–12:03 when the first window had passed). (2) The first weekday presses hit the meditation section's same-named buttons; reverted at once, and the localStorage restore covers them. (3) Three headless chrome-devtools MCP Chromes shared Chrome's bundle id and caught `tell application "Google Chrome"`, so the first focus probe saw no block; with Sergio's approval the three `npm exec` / `chrome-devtools-mcp` / Chrome trees were ended with SIGTERM and the focus step was rerun.
- **Follow-ups (not P8 fixes).** (1) High: the blocker targets Chrome by bundle id, so any second Chrome instance (for example an open session with the chrome-devtools MCP) silently breaks blocking, in the installed app too. (2) The meditation and blocking weekday buttons share accessible names. (3) The group summary reads "1 sites".

### Decisions (P9)

The migration script lives in the old repo, `scripts/hupo-migrate/` (`caa7702`); this fork only records it. Rehearsal run `p912101220` against `bin/opentodo` at `22b6237` on `127.0.0.1:8091` with a throwaway data folder; nothing was written to Supabase or to hupomnemata.fly.dev.

1. **Keys.** Every create sends `Idempotency-Key: hupo-mig-<kind>-<old id>`, kind one of `sub`, `task`, `rem`, `note`, `ri`, `ts`, `bg`. Workspaces have no key support: the script finds a non-default workspace named exactly `Work` that the account owns, else creates it, and reports which. Host tasks use the menu bar's own keys and bodies (`hosts.ts`), found first by its `fits` rule.
2. **Workspaces.** Personal → the default workspace; Work → the Work workspace from 1. Any other category name stops the run.
3. **Projects.** Each non-General subcategory → `POST /api/v1/projects {name, position: sort_order, archived, workspace_id}`. General (`isGeneralName`, copied into `map.ts` and pinned by a test) → no project; its tasks and list notes go to that workspace's Inbox (`project_id: null`, `workspace_id`).
4. **Tasks.** `title`; priority 1/2/3 kept, null → 4; `estimate_minutes` 0 → null, above 10080 → 10080 (counted); `created_at`, `completed_at` as unix ms. In `settings.timezone`: no block and `due_at` → `{date}` at local 00:00, else `{date, time}` floating; a block → `due {date, time, tz}` from `start_at`, `estimate_minutes` = block length in whole minutes, `deadline` = local date of `due_at` (D9). The block's `calendar_uid` and done are not written (P11).
5. **Today pins.** A `pin` on an open task with no `due_at` and no block → `due {date: <run date>}`. `remove` rows and pins on dated or completed tasks are dropped and counted.
6. **Reminders.** An open task with `remind_at` after `--now` and `notified = false` → `POST /api/v1/reminders {task_id, kind: "absolute", fire_at}`; others skipped by reason.
7. **Notes.** Task notes are appended to the task's description before it is created (`## <title>` or `## Note`, oldest first, blank line between); `pinned` dropped. List notes → the project, or for General the workspace's Inbox. Freeform → a personal note in the default workspace. Detached → personal, starting `_Was attached to: <label>_`. Over 64 KB of description or 20,000 characters of note body stops the run. Notes also carry their old `created_at`.
8. **Routines.** Each live `routine_items` row → a habit task `{title, recurrence: "every day", due: {date: <run date>}, habit: true}` plus `day_part: "morning", evening: false` (morning) or `evening: true` (night). Archived items skipped; logs dropped.
9. **Time entries.** Each `tracked_sessions` row → `POST /api/v1/time-entries {taskId, startedAt, endedAt: startedAt + active_seconds·1000, note}`, note `pomodoro · <outcome>` or `breathe · <outcome>`: focus on a migrated task → that task; on a task not in the map → "Focus (no task)" with ` · was: <task_title or task_id>`; bare focus → "Focus (no task)"; meditation → "Breathe". No habit logs.
10. **Block groups.** `POST /api/v1/block-groups` with every field; `scheduleDays` 0 → 7, sorted, unique; times `HH:MM`; `position: sort_order`. An old from = to (24 hours) gets `scheduleTo` = from − 1 minute, wrapping at midnight (counted).
11. **Account time zone.** The server has no account zone field; nothing is written. `settings.timezone` is used only for the date rules above.
12. **Not migrated, counted.** `routine_logs`, `push_subscriptions`, `routing_proposals`, the settings secrets. `settings` is read as `user_id, timezone, planner_writeout, caldav_read_calendars` only.
13. **Targets.** The writer accepts only `http://127.0.0.1:<port>` or `http://localhost:<port>`, unless `HUPO_MIGRATE_TARGET=production` and the base is exactly `https://hupomnemata.fly.dev` (P10; then nothing else). The Supabase reader is GET/HEAD only and the only code that talks to `*.supabase.co`.
14. **Files.** Snapshot, `migration-map.json`, the export and the full reports live in `~/Documents/Hupomnemata-migration/<runId>/` (700/600). The committed `report.json` holds counts, timings, SHAs and check results only.
15. **Run clock.** `--run-date` and `--now` are the only clock; run 2 reuses run 1's values.
16. **Errors.** 429 waits for `Retry-After` (2 s default), 5 retries; a network error retries the same key, 3 retries; any 5xx, other 4xx or 409 `idempotency_conflict` stops with kind, old id and status.

- **Snapshot** (`2026-12-10T17:21Z`, one user id; snapshot rows = PostgREST `count=exact`): categories 2, subcategories 137 (4 General, 113 archived), tasks 205 (86 open, 119 completed; no `due_at`, `remind_at` or priority set), scheduled_blocks 0, notes 0, today_marks 11 (7 pins, 4 removes), tracked_sessions 1 (meditation), routine_items 132 (9 live), block_groups 2 (0 with from = to), settings 1 (`America/New_York`). Counted only: routine_logs 177, push_subscriptions 0, routing_proposals 82. The Supabase MCP answered "no permission" to `list_tables`, so `count=exact` was the second source.
- **Runs.** Run 1: 384 ms, 355 requests all to `127.0.0.1:8091`, no retries; 201s: workspace 1 (Work created), projects 133, tasks 205, routine habits 9, host 1 ("Breathe"), time entries 1, block groups 2; skipped: General 4, archived routines 123, pins on completed tasks 4, removes 4; pins to the run date 3. Run 2: 162 ms, zero 201, every create a 200 replay, Work and "Breathe" found; `migration-map.json` identical (`cmp`). Reader: 13 GET + 13 HEAD to `dctfspcbkqvvyptddtif.supabase.co`, nothing else.
- **Checks 5/5.** Counts all equal (projects 22 live + 111 archived, tasks 86 open + 119 completed, habits 9, hosts 1, meditation entries 1, block groups 2 in the export and the API); open tasks per list 135 lists, 0 mismatched; tracked minutes 3 = 3; 20 sampled tasks (seed 1627597098), 0 differences on 8 fields; export 115,707 B, sha256 `50c09bee…`.
- **Deviations.** (1) Tests run in the old repo's root jsdom environment: `// @vitest-environment node` cannot load `src/setupTests.ts` (needs `window`), and changing it would leave `scripts/hupo-migrate/`. (2) The committed `report.json` is composed from run 1, run 2, the checks and the snapshot counts, not a plain copy of run 1's; a check's label key is `check` and the sampled field `titleText` so the privacy grep stays 0; the export path is left out. (3) `migration-map.json` holds ids only; whether Work was found or created is in the report, so the two runs' maps compare identical. (4) Before the rehearsal, a smoke run with invented fixture rows (notes of every kind, a block, a reminder, from = to groups, every focus case) went against a second throwaway server on port 8092 in the session scratchpad, twice, with all five checks green; then deleted. (5) The Supabase CLI left `supabase/.temp/` in the fork's working tree; deleted before the build. (6) A parse slip in the setup echoed the throwaway local token into the session transcript; it only worked on the deleted `127.0.0.1:8091` server. (7) The real data has no due dates, blocks, notes or reminders: those rules are proven by the unit tests (each shown red first) and the fixture smoke only.

## Port progress

| Chunk | Scope | Status | Commit | Notes |
| --- | --- | --- | --- | --- |
| P1 | Fork, `hupo` branch, fork notice, source link | ☑ | `fa7b6b9` | Mac baseline needs a case-sensitive volume and Node 24 (see P2). Known Mac baseline failures: `TestTaskPageLiveRead` (flaky, same-millisecond comment/publish); `link.test.ts` "writes one dark theme / a light and dark pair / every key as the vector" and `deploy-check` "theme-kit/: one module that reads, links and colours themes as the app does" (arm64 zlib deflate bytes differ from the x86 vectors; both decode to the same themes) |
| P2 | Brand fonts | ☑ | `d8ac3b6` | Shots: Settings → Integrations → AI assistants (MCP) |
| P3 | Fly.io account | ☑ | | Fly account (Free plan, card), flyctl 0.5.29; spend alert set by Sergio, not verified by Claude |
| P4 | Menu bar contract check | ☑ | `d3f6649` | `menubar/OPENTODO-CONTRACT.md`. Ran on node@24 via PATH (Homebrew's default `node` is 26.15.0) |
| P5 | Deploy | ☑ | `8820c9f` | Fly app `hupomnemata` (`iad`; `mia` is not offered), image from `hupo-image.yml` to registry.fly.io; B2 backups; restore drill on the Mac. First image run: check 14m13s (web `link.test.ts` passes on x86 Linux), image 2m01s. First backup 37,675 bytes in 426 ms (`opentodo-20261209-215444-85182aa2.tar.gz.enc`); drill restored 3 tasks, server had 3 |
| P6 | Menu bar: client, sign-in, Today, scratchpad | ☑ | `b6be939` | Native run `p612091847`, new build launched by path, old app parked and restored byte-for-byte, ledger absent before and after. Sign-in by AX and paste stored the Keychain item. Tray `7`; rows Earlier E, then B, A, G, I, C, D (F, H, I1 absent). A: tick completed, Undo reopened. G: no Undo, due moved to the next day, plus one completed occurrence record. I: I1 completed with it, Undo reopened both. Scratchpad: 3 Inbox tasks, S1 due tomorrow 15:00, p1, 30 min, draft empty. Sign-out removed the Keychain item; signed in again. 14 P6 tasks deleted, 0 left. Image run `48450880792`: check 14m25s, image 1m59s. Not deployed. Review note: `make repo-check` failed after P6 (`today.vectors.json` unlisted in `docs/contracts.md`); fixed by rename to `today.cases.json` in `2fd135d` |
| P7 | Menu bar: focus and breathing sessions | ☑ | `d6f4b36` (rename `2fd135d`) | Native run `p712100857`, new build by path, old app parked and restored (localStorage dump identical, sha `4134c9aa…`), ledger absent before and after. Prefs: no `focus_*` before, `focus_work_minutes` 1 for the run, written back as 0. 1-min focus: running during it (web indicator "Tracking 0m · P7-…-T"), one entry 59.7 s. Pause/resume: 20.1 s + 39.2 s, gap 24.0 s. Elsewhere: U1 closed at focus start, U2 closed T's segment and stayed running. Bare: "Focus (no task)" Someday, one 59.4 s entry, not in Inbox or Today. Breathing ×2: "Breathe" daily habit, two 180 s entries, one done day. Kill -9: segment closed at relaunch (23.8 s). Mid-drain kill after R1+R2 acked, R3+R4 left; relaunch wrote each once, R4's day log 400 and acked; another relaunch added nothing. Sign-out: 45.4 s entry closed before the token went. 15 entries, 5 tasks (T, U, both hosts, one habit occurrence copy) deleted. R2: 2 archives, newest `opentodo-20261210-080000-85182aa2` scheduled, 74,417 B. Image run `48570828861`: check 15m22s, image 1m50s. Not deployed |
| P8 | Site block groups | ☑ | `80b9b55` (server), `ceb9797` (menu bar) | Server deployed at `80b9b55` before the menu bar wrote a group; backup `opentodo-20261210-160656-85182aa2`. Native run `p812101124`: focus, schedule and allowance (123 s) blocks, server edit reaches the Mac, cache, UI delete; blocked page signed out 200 with no outside request. See Decisions (P8) |
| P9 | Migration script and rehearsal | ☑ | `caa7702` (old repo) | Run `p912101220` on localhost: 205 tasks, 133 projects, 9 habits, 1 entry, 2 block groups; run 2 zero 201, maps identical; checks 5/5. See Decisions (P9) |
| P10 | Production migration | ☐ | | |
| P11 | Calendar cut-over | ☐ | | |
| P12 | Configuration | ☐ | | |
| P13 | Retire the old stack | ☐ | | |
