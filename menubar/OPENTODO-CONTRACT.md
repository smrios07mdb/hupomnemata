# OpenTodo API contract for the menu bar

What OpenTodo's REST API does for each call the Hupomnemata menu bar will make (port chunk P4). P6–P8 build the menu bar's data layer on this.

- Server: `hupo` at `f2dda94f9` (OpenTodo v1.17.2 + P1, P2), built with `make build`.
- Date: 2026-12-09, run at about 15:20–15:30 America/New_York.
- Driver: `curl -sS -D -` against `scripts/preview.mjs` (`PREVIEW_PORT=8090`, seeded throwaway data directory, deleted afterwards) on Sergio's Mac, Node 24.24.0, signed in as the seeded owner `ada@example.com`. The web app's Today list was read with Playwright.
- Tokens and passwords redacted. `Bearer <full>`, `Bearer <read>` and `Bearer <revoked>` stand for three tokens created with `POST /api/v1/tokens` from Ada's session.
- Responses are trimmed to the fields that matter. Times are Unix milliseconds. Every JSON request also sends `Content-Type: application/json`.

## Summary

| # | Item | Verdict | What the menu bar will call |
| --- | --- | --- | --- |
| 1 | Token auth | Works as the plan assumes | `Authorization: Bearer <full>`; `GET /api/v1/me` to check the token; 401 `unauthorized` means pasting a new token |
| 2 | Today read path | Works differently: MCP `today_summary` leaves out tasks that are in Today only by deadline or start date | `GET /api/v1/tasks`, filtered on the device with the app's Today rule |
| 3 | Quick-add parse | Works as the plan assumes | `POST /api/v1/quick-add/parse` with `today` and `now`, then `POST /api/v1/tasks` with `{title, ...fields}` and an `Idempotency-Key` |
| 4 | Time entries | Works differently: `Idempotency-Key` is honoured on time entries too (not documented), and a reused key with another body replays instead of 409 | `POST /api/v1/time-entries` with `{taskId, startedAt, endedAt}` and `Idempotency-Key` set to the ledger row id |
| 5 | `user_prefs` read | Works differently: only the export (and a sync pull) returns `user_prefs`; `/me` does not | `GET /api/v1/export`, reading `user_prefs[0]` |
| 6 | Unknown entity in a sync pull | Works as the plan assumes | Nothing: the menu bar does not use `/api/v1/sync` |
| 7 | Habit log | Works as the plan assumes | `POST /api/v1/habits/{id}/log {"state":"done"}`; the same-day repeat is a no-op |
| 8 | Client-supplied id | Not possible: `id` in the body is ignored | `Idempotency-Key`; the id comes back in the 201 |

## 1. Token auth

| Request | Status | Body |
| --- | --- | --- |
| `GET /api/v1/me` (no `Authorization`) | 401 | `{"error":{"code":"unauthorized","message":"authentication required"}}` |
| `GET /api/v1/me`, `Bearer <read>` | 200 | `{"auth":{"method":"token","scope":"read","token_id":"d0dd54db-…","token_name":"p4-read"},…}` |
| `GET /api/v1/me`, `Bearer <full>` | 200 | `{"user":{"id":"ee69d67b-e728-4193-a68c-90c18e039171","email":"ada@example.com","name":"Ada Lovelace","role":"owner"},"auth":{"method":"token","scope":"full","token_id":"6ef1ecba-…","token_name":"p4-full"},"encryption":{"enabled":false,"keyVersion":0},"day_parts":false,"closed_list":{"limit":0,…}}` |
| `POST /api/v1/tasks {"title":"p4 read write"}`, `Bearer <read>` | 403 | `{"error":{"code":"insufficient_scope","message":"this API token is read-only"}}` |
| `GET /api/v1/me`, `Bearer <revoked>` before revoking | 200 | |
| `DELETE /api/v1/tokens/d2843b9e-…`, `Bearer <full>` | 204 | (empty) |
| `GET /api/v1/me`, `Bearer <revoked>` after revoking | 401 | `{"error":{"code":"unauthorized","message":"authentication required"}}` |

Every error has the shape `{"error":{"code","message"}}`. A revoked token gets the same 401 as no token, so the menu bar cannot tell them apart and does not need to: either way it asks for a new token. The keys of `/me` are `agent_excluded_projects, attachments, auth, automations, closed_list, day_parts, encryption, energy_levels, keep_open_subtasks, maps, mfa, minClientVersion, speech, time_sectors, user`. It has no time zone and no `user_prefs` (see item 5).

A `full` token cannot create tokens (`POST /api/v1/tokens` is *credential, fresh*, `docs/api.md:173`), so the token is created in Settings → Integrations → API tokens and pasted (D6).

**Verdict: works as the plan assumes.**

## 2. Today read path

### (a) MCP

MCP is off by default: `/mcp` answers 404 until the owner turns it on (`docs/mcp.md:14`, `internal/mcp/settings.go:14`). The preview seed turns it on (`scripts/ux-audit/seed.mjs:137`): `GET /api/v1/settings/mcp` → `{"enabled":true,"endpoint":"http://127.0.0.1:8090/mcp","writes_enabled":true}`. Turning it on is `PUT /api/v1/settings/mcp {"enabled":true}` (owner, credential, `docs/api.md:365`), so a `full` token cannot do it.

With MCP on, a `full` API token reaches the read tools:

```
POST /mcp
Authorization: Bearer <full>
Accept: application/json, text/event-stream
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"p4","version":"0"}}}
→ 200 {"result":{"capabilities":{"tools":{…},…},"instructions":"Read-only access to this user's OpenTodo projects and tasks. … Nothing can be modified through this server. …"}}

{"jsonrpc":"2.0","id":2,"method":"tools/list"}
→ 200 list_projects, list_tasks, get_task, search_tasks, today_summary, list_calendar_events, list_frames, find_free_time,
      list_habits, get_habit, list_icons, list_notes, search_notes, get_note, list_objectives, list_routines, get_routine,
      list_routine_runs, get_routine_run, list_slots, list_time_entries, list_workspaces

{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"today_summary","arguments":{"timezone":"America/New_York"}}}
→ 200 structuredContent: {"today":"2026-12-09","timezone":"America/New_York","counts":{"overdue":1,"due_today":10,"inbox":5,…},
      "overdue":[{"id":"9a017bbe-…","due":{"date":"2026-12-07"}}], "due_today":[10 tasks], "focus":[], "today_limit":null, …}
```

### (b) REST

`GET /api/v1/tasks` has no Today filter. It takes only `include_deleted` and `completed_after`/`completed_before` (`docs/api.md:209`), so the menu bar reads every task (`{tasks:[…]}`, 8.6 KB for the seed's 25 tasks) and applies the app's rule.

The app's rule is `inToday` (`web/src/lib/views.ts:59`): open, and either `due.date <= today` or `deadline <= today` (`hardDate`, `views.ts:50`), or `start` set, not `"someday"`, and `<= today` (`isStarted`, `views.ts:45`). On top of that, `todayList` (`web/src/lib/dayLists.ts:33`) leaves out tasks assigned to someone else, and `withoutArchived` (`dayLists.ts:16`) leaves out tasks of archived projects and graduated habits. The Earlier group is `overdueInToday` (`views.ts:78`): due before today, or deadline passed and not due today. `today` is the device's local date shifted by `user_prefs.day_start` (`logicalDay`, `web/src/lib/dates.ts:39`; schema `internal/sync/ops.go:697`, `""` read as `00:00`). The account has no server-side time zone: the app uses the device's.

The rule as run (jq over `GET /api/v1/tasks` and `GET /api/v1/projects`, `today = 2026-12-09`, `day_start` unset):

```
completed_at == null and deleted_at == null and habit_graduated_at == null
and (project_id == null or project not archived)
and (assignee_id == null or assignee_id == me)
and (due.date <= today or deadline <= today or (start != null and start != "someday" and start <= today))
```

### (c) Comparison

The seed has no task that is in Today only by deadline or start date, so two were added first: `P4 deadline only` (`{"deadline":"2026-12-09"}`, id `bf99a7d2-…`) and `P4 started` (`{"start":"2026-12-08"}`, id `370726c3-…`).

| Source | Count | Difference |
| --- | --- | --- |
| MCP `today_summary` (`due_today` + `overdue`) | 11 | Leaves out `P4 deadline only` and `P4 started` |
| MCP `list_tasks {"view":"today"}` | 11 | Same 11: due date only (`internal/agenttools/read.go:455`) |
| REST `GET /api/v1/tasks` + app rule | 13 | — |
| Web app Today (Playwright, `[data-task-id]` rows, Blocked group open) | 12 rows + 1 habit card = 13 | The habit `Read ten pages of a book every evening` (`b06f475e-…`, due today) appears as a card in the Habits strip, not as a row. The sidebar badge says 13 |

REST plus the app rule gives the same 13 tasks as the app. MCP misses the tasks that are in Today only by deadline or start date.

**Verdict: works differently.** MCP reaches the read tools with a `full` token, but only while the owner has MCP on, and its Today is due-date-only. **Recommendation:** `GET /api/v1/tasks` plus a port of `inToday`, `overdueInToday` and the two exclusions, with `today` from the Mac's clock and `user_prefs.day_start`. It needs no MCP switch, and its result matches the app.

## 3. Quick-add parse

Each request: `POST /api/v1/quick-add/parse`, `Bearer <full>`, body `{"line": …, "today":"2026-12-09", "now":"15:30"}`. All answered 200.

| # | Line | `title` | `fields` | Chips |
| --- | --- | --- | --- | --- |
| 1 | `Call dentist tomorrow 3pm p1 +30m` | `Call dentist` | `{"due":{"date":"2026-12-10","time":"15:00"},"estimate_minutes":30,"priority":1}` | due, priority, estimate |
| 2 | `Buy milk` | `Buy milk` | `{}` | — |
| 3 | `Review deck friday #Work` | `Review deck` | `{"due":{"date":"2026-12-11"},"project_id":"57cdbf21-f09c-438c-95f8-7b853000e3cd"}` | due, project |
| 4 | `Stretch every weekday` | `Stretch` | `{"due":{"date":"2026-12-09"},"recurrence":"every weekday"}` | recurrence |
| 5 | `Позвонить маме` | `Позвонить маме` | `{}` | — |

Then `POST /api/v1/tasks` with `Idempotency-Key: p4-<n>` and body `{title} + fields`:

| # | Status | Stored |
| --- | --- | --- |
| 1 | 201 | `{"id":"f7bba187-3a04-8053-a809-c2d92c402b77","project_id":null,"due":{"date":"2026-12-10","time":"15:00"},"priority":1,"estimate_minutes":30}` |
| 2 | 201 | `{"id":"ffd33965-146f-8803-9e72-848408c47784","project_id":null,"due":null,"priority":4}` |
| 3 | 201 | `{"id":"5207be78-dac4-831d-b6c9-ebdeafe96b43","project_id":"57cdbf21-…","due":{"date":"2026-12-11"}}` |
| 4 | 201 | `{"id":"00b8354b-323b-8a34-b427-bc705d2680b2","project_id":null,"due":{"date":"2026-12-09"},"recurrence":"every weekday"}` |
| 5 | 201 | `{"id":"16bf5873-5a71-8b95-a194-4b4952d81e5c","title":"Позвонить маме","project_id":null}` |

Repeating create 2 (same key, same body) → **200**, `Idempotent-Replayed: true`, the same id `ffd33965-…`. Only one `Buy milk` exists afterwards. The same key with `{"title":"Buy oat milk"}` → **409** `{"error":{"code":"idempotency_conflict","message":"this Idempotency-Key was already used for a create with different content; nothing was changed (use a new key)"}}`.

Mapping: `fields` is in `POST /api/v1/tasks` form (`docs/api.md:844`), so `{title, ...fields}` posts as-is for `due`, `deadline`, `start`, `evening`, `day_part`, `energy`, `project_id`, `priority`, `estimate_minutes` and `recurrence`. Four keys need their own calls, and none of the five lines produced them:

- `labels`: `[{id?, name}]`. Send `labels` with the ids, after `POST /api/v1/labels` for any label without an `id` (P6 found `label_ids` is not a task field and pinned `labels`).
- `reminders`: `POST /api/v1/reminders` after the task exists.
- `links`: `POST /api/v1/tasks/{id}/attachments {url}` after the task exists.
- `spent_minutes`: one closed time entry ending now.

A task with no project is stored with `project_id: null`, which is the Inbox (`docs/api.md:702`). The parse lands `Review deck` in Work by name, and `#Name` tokens that match no project come back in `unmatched` and stay in the title.

**Verdict: works as the plan assumes.**

## 4. Time entries

### (a) Start, running, stop, list

```
POST /api/v1/time-entries {"taskId":"ffd33965-…"}                      (Bearer <full>)
→ 201 {"id":"0eb59fd4-f48c-40c0-88a1-c5dd8d4d73c0","taskId":"ffd33965-…","startedAt":1796847781508,"endedAt":null,"minutes":0,"note":"","deviceId":"server:f22c3881","focus":null}
GET /api/v1/time-entries/running
→ 200 {"entry":{"id":"0eb59fd4-…","endedAt":null,…},"serverTime":1796847781524}
POST /api/v1/time-entries/stop
→ 200 {"id":"0eb59fd4-…","startedAt":1796847781508,"endedAt":1796847783560,"minutes":0}
GET /api/v1/tasks/ffd33965-…/time-entries
→ 200 [{"id":"0eb59fd4-…","startedAt":1796847781508,"endedAt":1796847783560,…}]
```

`focus` is `null` for REST entries (D15: no `focus_run`). With nothing running, `/running` answers 200 `{"entry":null}` and `/stop` answers 404 `not_found` (`docs/api.md:1886`).

### (b) Start while another runs

Starting on task B (`f7bba187-…`) while A's entry `1536eb36-…` ran → **201**. A's entry was closed at B's start: `{"id":"1536eb36-…","startedAt":1796847790452,"endedAt":1796847790471}`, B's `a8c2498f-…` is the running one. With a `full` token the first entry is stopped, not refused (`internal/httpapi/timeentries.go:418`, `runningOps`). Only `agent` tokens get 409 `timer_running` (`docs/api.md:655`).

### (c) A closed entry in one call

```
POST /api/v1/time-entries {"taskId":"f7bba187-…","startedAt":1796844190000,"endedAt":1796845990000,"note":"ledger"}
→ 201 {"id":"93fdd15e-d26b-4286-bcae-3c08c932b16c","startedAt":1796844190000,"endedAt":1796845990000,"minutes":30,"note":"ledger"}
```

A closed entry does not touch the running one: only the start form calls `runningOps` (`timeentries.go:414-418`). A `full` token's closed entry is not checked against the 24-hour and not-in-the-future limits, which apply only to `agent` tokens (`docs/api.md:655`). `endedAt` before `startedAt` is 400 (`timeentries.go:378`).

### (d) Without `taskId`

`POST /api/v1/time-entries {}` and `{"startedAt":…,"endedAt":…}` → **400** `{"error":{"code":"invalid_input","message":"taskId: is required"}}` (`timeentries.go:372`). Bare focus therefore needs the standing task "Focus (no task)" (D10).

### (e) Duplicates on retry

`docs/api.md:584` lists only tasks, projects, labels, sections, views and reminders, but the time-entry handler honours the key too: the entry id derives from it (`internal/httpapi/timeentries.go:398-411`, `idemEntityID` in `internal/httpapi/idempotency.go:76`).

| Request (`taskId` `f7bba187-…`, `startedAt` 1796836990000, `endedAt` 1796838790000, note `ledger-e`) | Status | Entry id |
| --- | --- | --- |
| `Idempotency-Key: p4-te-1` | 201 | `c0178666-2469-8c8e-bf0d-b18c9eae00a7` |
| Same key, same body | 200, `Idempotent-Replayed: true` | `c0178666-…` (same) |
| Same key, another `startedAt` and note | 200, `Idempotent-Replayed: true` | `c0178666-…` (same, unchanged; **not** 409 as for tasks) |
| No key, same body, twice | 201, 201 | `ce9d856f-…`, `428dfe0f-…` (two duplicates) |
| `Idempotency-Key: bad key!` | 400 | `Idempotency-Key: must be 1 to 128 characters of letters, digits and . _ : -` |

Stored with that `startedAt` afterwards: three entries (`c0178666`, `ce9d856f`, `428dfe0f`), one keyed and two unkeyed duplicates.

**Verdict: works differently (better than the plan assumed).** Time-entry creates are safe to retry with a key. Pinned in the fork by `internal/httpapi/hupo_timeentry_idempotency_test.go` (`TestHupoTimeEntry…`, P7): a keyed closed entry and a keyed running start replay (a running start is not closed and restarted), another body under the same key replays the first entry, a deleted entry's key replays it without `deletedAt`, two keys make two entries, and a key on tasks and on time entries names two entities. **Dedupe rule for the ledger drain:** send each ledger row with `Idempotency-Key: hupo-te-<kind>-<startedAt>` (for example `hupo-te-focus-1765375200000`). The plan said `hupo-te-<ledger row uuid>`, but ledger rows carry no uuid and `seq` restarts at 1 once the file empties; only one focus and one breathing session run at a time on a Mac, so kind plus start is unique, and the key survives a lost `localStorage` (HUPOMNEMATA.md, Decisions (P7)). Live focus segments use `hupo-tl-<focusStartedAt>-<n>`. Never reuse a key for different content, because the server replays the first entry without checking the body. Keys are scoped to the account, not the token (`docs/api.md:591`; only `agent` tokens mix the token in), so they survive a re-pasted token. No read-before-write or `note` marker is needed.

## 5. `user_prefs` read

The four fields exist in the schema with server default `0` (`internal/sync/ops.go:764-767`). The app reads `0`, missing or out-of-range values as its defaults: 25 / 5 / 15 / 4 (`FOCUS_DEFAULTS`, `web/src/lib/focus/prefs.ts:74`), within `FOCUS_BOUNDS` 1–180 minutes and 1–12 sessions (`prefs.ts:25`). The seed sets none of them. `GET /api/v1/export` returned `"user_prefs":[]` (no row), so a client must fall back to those defaults.

To check a stored value comes back, four ops were written through `POST /api/v1/sync` (`push_only`, entity `user_prefs`, id `me`): 50 / 10 / 20 / 3 → `{"applied":4,"duplicates":0,"rejected":[]}`.

| Route (`Bearer <full>`) | Returns the four fields? | Size (seed account) |
| --- | --- | --- |
| `GET /api/v1/me` | No (no `user_prefs` key) | ~1 KB |
| `GET /api/v1/export` | Yes: `"user_prefs":[{"id":"me","focus_work_minutes":50,"focus_short_break_minutes":10,"focus_long_break_minutes":20,"focus_long_break_every":3}]` | 18 KB |
| `POST /api/v1/sync {"device":"…","cursor":0,"ops":[]}` | Yes, as four `user_prefs` ops among 366 | 98 KB |
| MCP tools | No tool returns preferences | — |

No other REST route returns `user_prefs` (`docs/api.md` names it only for the export, `:300`, and for writes through `/sync`, `:1104`). A `read` token also gets the export (200).

**Verdict: works differently.** There is no `user_prefs` route. **Recommendation:** read `GET /api/v1/export` once at sign-in and then about once a day, keep the four numbers, and apply the app's defaults and bounds. The export grows with the account (it carries every task, deleted ones included), so the menu bar must not poll it. The cheapest alternative, a sync pull from the device's own cursor, is small after the first page but needs a device id and cursor kept by the menu bar.

## 6. Unknown entity in a sync pull

- Web client: `applyOps` drops an op whose entity it does not know before anything is written: `if (!ENTITIES.includes(op.entity)) continue` (`web/src/lib/ops.ts:142`). The clock-skew pass skips it the same way (`web/src/lib/clockSkew.ts:40`). Tests: `web/src/lib/ops.test.ts:145` "skips ops for entities this build does not know instead of failing the batch" and `ops.test.ts:795` "unknown entity is ignored". The cursor still advances (`docs/sync.md:183`).
- Server: a pushed op for an unknown entity fails validation, `unknown entity %q` (`internal/sync/validate.go:73`), and the batch is refused with 400 `invalid_op` with nothing applied (the whole batch is validated first, `docs/sync.md:443`).

Answers:

- An installed PWA built before P8 keeps working after the server adds `block_group`. It ignores the `block_group` ops it pulls, never pushes one, and gets them again on a resync after it updates (`docs/sync.md:317`).
- An older menu bar keeps working. It uses REST only and never pulls `/api/v1/sync`, so a new entity cannot reach it.
- The reverse case breaks. A P8 client that pushes `block_group` ops to a pre-P8 server gets its whole batch refused. The P8 server must be deployed before any client writes `block_group`.

**Verdict: works as the plan assumes.**

## 7. Habit log

A task is a habit when it has a `recurrence` and `"habit": true` (`docs/api.md:723`).

```
POST /api/v1/tasks {"title":"Breathe-p4","recurrence":"every day","due":{"date":"2026-12-09"},"habit":true}   Idempotency-Key: p4-habit
→ 201 {"id":"9c334200-418c-8965-9fc3-41270c22a7ee","habit":true,"recurrence":"every day","due":{"date":"2026-12-09"}}

POST /api/v1/habits/9c334200-…/log {"state":"done","timezone":"America/New_York"}     (twice)
→ 200 both times, identical:
  {"habit":{"id":"9c334200-…","current_date":"2026-12-10","pending":true,"kept":1,"kept_of":1,"strength":5,"streak":1,
            "best_streak":1,"at_risk":false,"back_on_track":false,"kept_days":1},
   "days":[{"date":"2026-12-09","state":"done"}],"server_time":"2026-12-09T20:23:31Z"}

GET /api/v1/habits/9c334200-…?timezone=America/New_York
→ 200 the same habit and days
GET /api/v1/tasks/9c334200-…  → {"due":{"date":"2026-12-10"},"completed_at":null,"habit":true}
```

The first log completed today's occurrence and moved the task to 2026-12-10. The second log was a no-op: still one done day, streak 1, due still 2026-12-10, not 12-11. Route: `internal/httpapi/habits.go:23`. Streak fields: `streak`, `best_streak`, `kept`/`kept_of`, `kept_days`, `strength`, `at_risk`, `back_on_track`, `current_date`, `pending`.

**Verdict: works as the plan assumes.** A Breathe session (D10) is `POST /api/v1/habits/{breathe}/log {"state":"done","timezone":…}` plus a keyed closed time entry on the same task. Retrying the log is safe on the same day.

## 8. Client-supplied id on create

```
POST /api/v1/tasks {"id":"7f0c1d2e-3b4a-4c5d-8e6f-0a1b2c3d4e5f","title":"P4 client id"}            → 201 id e11bcd6f-9bba-4eaa-96b8-ef61848de051
the same request again                                                                             → 201 id f5439065-2520-4e0b-9fc9-497c37b457ae
POST /api/v1/tasks {"id":"8a1b2c3d-0000-4000-8000-000000000001","title":"P4 id+key"}  Idempotency-Key: p4-8 → 201 id 820ae7f4-bdc3-8604-b357-9e1ec3b58ff7
```

The body's `id` is dropped without an error (`delete(body, "id")`, `internal/httpapi/collections.go:146`). The id is `ids.New()`, or with a key `idemEntityID(user, collection, key)` (`collections.go:129-131`). Two creates with the same `id` made two tasks.

**Verdict: not possible.** A client cannot choose the id. For P9 (migration), use a stable `Idempotency-Key` per source row (for example `hupo-mig-<supabase id>`) and record the returned id. A re-run then returns the same entities, and the old-to-new id map can be rebuilt by replaying the same keys.

## Open for P6–P8

1. **MCP stays unused.** Today, prefs and writes all work over REST with a `full` token, so the menu bar does not depend on the owner's MCP switch. Decide in P6 whether the deployed server keeps MCP off.
2. **Today port.** P6 ports `inToday`, `overdueInToday`, `assignedToSomeoneElse` and `withoutArchived`, including the logical day. That means `due` values with a time zone (`localDueOf`, `docs/sync.md:185`), `day_start`, and how habits show (the app shows them as cards, not rows). Keep one shared test vector between the web rule and the Swift port so they cannot drift.
3. **`user_prefs` refresh.** The export grows with the account. Measure it on the real account after P10. If it is too large to read daily, choose between a sync pull with a stored cursor and asking upstream for a small prefs route (a change to Go code, not P4).
4. **Undocumented time-entry key.** ~~`Idempotency-Key` on `POST /api/v1/time-entries` works but is missing from `docs/api.md:584`, and it replays a different body instead of answering 409. The ledger drain relies on it. Pin it with a fork-side check, or document it upstream, before P7 ships.~~ Resolved by P7: pinned by `internal/httpapi/hupo_timeentry_idempotency_test.go`; keys derived from the row (`hupo-te-<kind>-<startedAt>`). See HUPOMNEMATA.md, Decisions (P7).
5. **Running timer across devices.** ~~A REST start closes whatever entry the user has running, including one started in the web app or by a Focus session on another device. P7 decides whether the menu bar reads `GET /api/v1/time-entries/running` first and how it shows a timer someone else started.~~ Resolved by P7: the menu bar reads `/running` before each start and close; a start goes ahead and a toast names the stopped timer; it closes only its own segment and never calls `/stop`; it does not show timers it did not start. See HUPOMNEMATA.md, Decisions (P7).
6. **Deploy order for `block_group`.** ~~The P8 server goes out before any client writes `block_group`, because an older server refuses the whole sync batch.~~ Resolved by P8: server deployed at `80b9b55` before the menu bar wrote a group. See HUPOMNEMATA.md, Decisions (P8).
