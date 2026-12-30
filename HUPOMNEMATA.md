# Hupomnemata

Hupomnemata is a modified version of [OpenTodo](https://github.com/OpenTodoApp/OpenTodo),
a free, open-source to-do app licensed under the AGPL-3.0. OpenTodo's licence and
copyright notices are kept unchanged (`LICENSE`). This fork is also AGPL-3.0-only.

- Upstream: https://github.com/OpenTodoApp/OpenTodo
- This fork: https://github.com/smrios07mdb/hupomnemata
- Based on: OpenTodo v1.34.0 (`bdb3190`)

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
| 2026-12-10 | Menu bar blocker reads and writes every process of a browser by pid (`hupo-blocker-multi-instance`): Apple Events from Rust addressed by process id, so a second Chrome no longer stops blocking; unique accessible names in Settings (Block on <day>, Block from, Block until); "1 site" | `menubar/`, `openspec/specs/hupo-menubar/`, `changelog.d/Fixed/hupo-blocker-multi-instance.md` |
| 2026-12-10 | Blocked page shown in a browser that has the web app installed (`hupo-blocked-page-sw`): the service worker leaves `/hupo/` navigations to the server. Second upstream web edit (3 added lines in `web/src/sw.ts`) | `web/src/lib/hupo/swPaths.ts`, `web/src/sw.ts` (+3), `openspec/specs/hupo-site-block-groups/`, `changelog.d/Fixed/hupo-blocked-page-sw.md` |
| 2026-12-10 | Cancelled Outlook meetings hidden in calendar feeds (`hupo-outlook-cancelled`): a free event titled `Canceled:`/`Cancelled:` is marked cancelled before expansion. Upstream edit: 1 added line in `Fetch` | `internal/calfeed/hupo_cancelled.go`, `internal/calfeed/fetch.go` (+1), `openspec/specs/hupo-calendar-feeds/`, `docs/contributing/hupomnemata-calendar-feeds.md`, `changelog.d/Fixed/hupo-outlook-cancelled.md` |
| 2026-12-16 | Breathing length set from the menu bar popover (`hupo-menubar-breathe-length`): one stepper, 1–60 minutes, in the reminder panel, a new `Breathe` row with Start, and Settings › Meditation | `menubar/`, `openspec/specs/hupo-menubar/`, `docs/contributing/hupomnemata-menubar.md`, `changelog.d/Added/hupo-menubar-breathe-length.md` |
| 2026-12-16 | Breathing overlay drawn as a bloom (`hupo-menubar-breathe-bloom`): two layers of eight translucent petals, a core and a glow, in markup and CSS only; new `--calm-rose` and `--bo-*` tokens in light and dark | `menubar/`, `openspec/specs/hupo-menubar/`, `docs/contributing/hupomnemata-menubar.md`, `changelog.d/Changed/hupo-menubar-breathe-bloom.md` |
| 2026-12-16 | Breathing overlay's time left stays legible over bright screens (`hupo-menubar-time-left-legibility`): a brighter ink in dark and a text halo, from two tokens; contrast over a white page 3.54 → 7.52 (dark) and 3.93 → 5.07 (light) | `menubar/src/menubar.css`, `menubar/src/dark.css`, `openspec/specs/hupo-menubar/`, `changelog.d/Fixed/hupo-menubar-time-left-legibility.md` |
| 2026-12-22 | Running the fork: deploy guide and script, recovery guide, daily server and backup watch, weekly upstream check and menu bar audit, menu bar Rust tests in CI, rules for Claude sessions, what runs where | `hupo/`, `scripts/hupo-*`, `.github/workflows/hupo-*.yml`, `.claude/rules/hupo.md` |
| 2026-12-23 | Assistant tools to read and change settings and to pause a habit (`hupo-assistant-settings`, `hupo-habit-pause`); the app shows a pause and resumes it. Upstream lines: "Merging upstream" | `internal/agenttools/`, `internal/habits/hupo_pause.go`, `web/src/lib/hupo/`, `web/src/app/hupo/`, `openspec/specs/hupo-assistant-settings/`, `openspec/specs/hupo-habit-pause/`, `docs/contributing/hupomnemata-assistant.md`, `changelog.d/Added/hupo-assistant-settings.md`, `changelog.d/Added/hupo-habit-pause.md` |

## Deploy

- Step by step, with checks and the way back: [`hupo/DEPLOY.md`](hupo/DEPLOY.md).
- If the machine, the volume or the app is lost: [`hupo/RECOVER.md`](hupo/RECOVER.md).
- Config: `hupo/fly.toml` (app `hupomnemata`, region `iad`, https://hupomnemata.fly.dev). One machine, 256 MB shared-cpu-1x, one 1 GB volume, no dedicated IPv4.
- Image: `.github/workflows/hupo-image.yml` tests a push to `hupo` and pushes `registry.fly.io/hupomnemata:<full sha>` (and `:hupo`). A push that changes only documents or the menu bar app builds no image. It never deploys.
- Pull requests: `.github/workflows/hupo-pr.yml` tests every pull request into `hupo`, and the menu bar app when it changed. It pushes no image and reads no secret.
- Deploy from the Mac with `scripts/hupo-deploy.sh`, in a clone on `hupo`:

  ```sh
  scripts/hupo-deploy.sh --dry-run   # every check up to the deploy; changes nothing
  scripts/hupo-deploy.sh             # backs up, then deploys after you type DEPLOY
  scripts/hupo-deploy.sh --back      # the old image again, then the restore steps
  ```

  It deploys the newest green image and pushes the `deployed-*` tag. The script has not been run against Fly or the live server. The steps by hand are in [`hupo/DEPLOY.md`](hupo/DEPLOY.md), "By hand"; they take a manual backup before the deploy.
- After a deploy, `/healthz` reports `dev+<short sha>` as `version`, but only to a request with an API token or a session; anyone else gets an empty `version`. Check it with the menu bar app's token:

  ```sh
  printf 'Authorization: Bearer %s\n' "$(security find-generic-password -s net.mdblabs.hupomnemata.menubar -a api-token -w)" \
    | curl -s -H @- https://hupomnemata.fly.dev/healthz
  ```

  macOS may ask you to let `security` read the item. An empty `version` here means the token is missing or refused, not that the deploy failed.
- Last deployed commit: `45f8e3d` (read from `/healthz` on 2026-12-22; from OpenTodo 1.25.2 on, read it with the command above).
- Keychain items (account `hupomnemata`): `hupo-owner-password`, `hupo-backup-passphrase`, `hupo-b2-bucket`, `hupo-b2-endpoint`, `hupo-b2-key-id`, `hupo-b2-app-key`. Check each has a value (an item can exist and be empty), printing lengths only:

  ```sh
  for s in hupo-owner-password hupo-backup-passphrase hupo-b2-bucket hupo-b2-endpoint hupo-b2-key-id hupo-b2-app-key; do
    n=$(security find-generic-password -a hupomnemata -s "$s" -w 2>/dev/null | tr -d '\n' | wc -c | tr -d ' ')
    echo "$s $n"   # 0 means missing or empty
  done
  ```
- Actions secret `FLY_API_TOKEN`: Fly deploy token `hupo-image`, expires 2027-12-09.
- Watch: `.github/workflows/hupo-watch.yml` checks each day that the server answers and that the newest backup arrived. Its four Actions secrets are `HUPO_WATCH_S3_ENDPOINT`, `HUPO_WATCH_S3_BUCKET`, `HUPO_WATCH_S3_KEY_ID` and `HUPO_WATCH_S3_KEY`. `hupo/make-watch-key.sh` makes them, with a Backblaze key (`hupo-watch`) that can only list file names. A backup made by hand or by a deploy counts too, so it can hide one missed daily backup.
- Backups: Backblaze B2 (the bucket is in the Keychain item `hupo-b2-bucket`), prefix `hupomnemata`, daily 08:00 UTC, keep 7, encrypted. They leave out `secrets/` and `branding/` (the uploaded logo). Upstream's `docs/self-hosting/branding.md` says the logo is in backups; it is not.
- Settings → About reads **Self-built**: the image has no web signing key, so updates are not signature-checked.
- Every upstream workflow is disabled in the fork. Five fork workflows run: `hupo-image.yml`, `hupo-menubar-cache.yml`, `hupo-pr.yml`, `hupo-upstream.yml` and `hupo-watch.yml` (the table in [`hupo/ARCHITECTURE.md`](hupo/ARCHITECTURE.md#github-workflows)). After each upstream merge, disable any new one. `scorecard.yml` (from 1.34.0) is held off by a condition on its job, so it runs no job even before it is disabled.
- Menu bar app: built and signed on the Mac (`menubar/README.md`); it needs no server deploy. Replace the installed app at the same path, so open-at-login and the macOS permission grants keep working, and keep the old bundle as the rollback copy.

### Decisions (P5): deployment

- Registry: Fly's (`registry.fly.io/hupomnemata`) with a Fly deploy token, not GHCR (a first GHCR push is private and only the GitHub UI can make it public).
- Config in `hupo/fly.toml`, not `deploy/hupomnemata/`: `scripts/deploy-check.mjs` fails on any `deploy/<folder>` without an upstream checker.
- The image workflow builds and pushes only; deploys run from the Mac with an explicit SHA, so a push never changes the live server.
- Unsigned web app (Self-built), accepted.
- Restore drills run on the Mac, with `bin/opentodo restore` at the deployed commit into a throwaway data dir. The recovery rehearsal also used a throwaway Fly app, with made-up data only: a copy of real data could message real devices.
- Region `iad`: `mia` is not offered by `fly platform regions`.
- The `check` job builds the web app (`scripts/ci-web-build.sh`) before `go test ./...`: `internal/web` embeds `dist`.
- `superfly/flyctl-actions` is pinned to tag `1.6` (`ed8efb3`, same commit as `v1`) with the comment `# v1.6.0`: the repo check wants vX.Y.Z and the tag has no patch number.
- API writes with the session cookie send `Origin: https://hupomnemata.fly.dev`: a cookie write without a JSON body (logo upload, `backups/test`, `backups/run`) is refused with `bad_origin` otherwise.

## Known test failures on a Mac (P1)

The Mac needs Node 24 (Homebrew's default `node` can be newer; put `node@24` on `PATH`). A case-insensitive disk, the macOS default, works.

- `TestTaskPageLiveRead`: flaky (a comment and a publish in the same millisecond).
- `link.test.ts`: "writes one dark theme", "a light and dark pair", "every key as the vector".
- `deploy-check`: "theme-kit/: one module that reads, links and colours themes as the app does".
- On a heavily loaded Mac, a full web run can also time out or miss a time budget, for example in the `syncLeader`, `personalStaysSealed` and `notes` tests. Run those files again alone.

The theme failures come from arm64 zlib writing different deflate bytes than the x86 test vectors; both decode to the same themes. They pass on Linux, where only `TestTaskPageLiveRead` can fail (run the job again).

## Upstream check

Every Monday `hupo-upstream.yml` runs `scripts/hupo-upstream-gap.mjs` and writes the next step, merge or deploy, in the run summary. **Live** is the newest `deployed-*` tag, which the deploy script pushes. A deploy by hand needs that tag too (`hupo/DEPLOY.md`, "By hand"), or the check reads the older one. Before the first tag, the merged release stands in for it, so the 7-day rule below cannot fire. No tag exists until the first deploy. The run is red when:

- a release with a Security section is newer than what is live;
- the newest merged release has not been deployed for more than 7 days;
- `hupo` has lacked an upstream release for more than 30 days;
- upstream cannot be read.

After going back to the old image, remove the newer tag (`scripts/hupo-deploy.sh --back` prints the command), or the check takes it as live.

A comment in `hupo-pr.yml` still calls this check monthly. Fix it in a change that runs the menu bar jobs anyway, since any edit to that file starts them.

## Merging upstream

Merge the pull request that brings in an upstream release with **Create a merge commit**, never squash or rebase. Either one drops the upstream parent, so the next merge conflicts and the upstream check reports the release as not merged.

Upstream lines the fork edits, besides new files. A merge must keep them.

- `web/src/main.tsx`: one import (brand fonts).
- `web/src/app/SettingsView.tsx`: one changed line (Source code link).
- `web/src/sw.ts`: three lines (Decisions (P8c)).
- `internal/calfeed/fetch.go`: one call (Decisions (P11b)).
- Block groups: the files listed in Decisions (P8).
- Habit pause and assistant settings (`docs/contributing/hupomnemata-assistant.md`):
  - `internal/sync/ops.go`: the `habit_paused` field after `habit_ask`. Regenerate the op schema.
  - `internal/habits/view.go`: `Paused` and `PausedUntil` in `Habit`, the `pausedView` call at the top of `View`, `!Paused(t, today)` in `List`, the `Shown` call in `DaysView`.
  - `internal/habits/targets.go`: `!skips[now]` in `AtRisk` in `targetStats`. Upstream leaves an unmet period with a skipped day out of the streak since 1.31.0, which covers a paused one.
  - `internal/push/service.go`: the `habitPaused` check in `eligible`.
  - `internal/push/apple.go`: the `zone` field in `Apple`, the `habitQuiet` check in `Due` and its comment. `internal/httpapi/server.go`: the `set.Apple.SetUserZone` block. `web/src/lib/shellPublish.ts`: an import, `logicalDay` in another, and the graduated and paused skip in `shellReminders`. `web/src/lib/geofences.ts`: two imports, the `today` parameter of `isArmed` and its graduated and paused skip.
  - `habits.Held` in the task loops of `internal/agenttools/read.go` (two), `internal/agenttools/read_freetime.go`, `internal/digest/service.go` and `internal/httpapi/davroutes/feed.go`, with its import where it was missing.
  - `internal/agenttools/apply.go`: `r.applyOps` in place of `r.sync.ApplyStrict`.
  - `internal/agenttools/read_habits.go`: one phrase of the `list_habits` description.
  - `internal/assistant/loop.go`: the four tools in `notInApp`.
  - `internal/sync/replay_paths_test.go`: `agenttools/hupo_apply.go` in `serverWriters`, in place of `apply.go`.
  - Tests that pin the tool list: `agenttools_test.go` in `internal/agenttools/`, `mcp_test.go` in `internal/mcp/`, both with golden files; `mcp_test.go`, `mcp_write_test.go` and `assistant_disclosure_test.go` in `internal/httpapi/`; `internal/rules/routine_tools_test.go`.
  - `docs/api.md`: two fields. Generated: `docs/openapi.json`, `internal/httpapi/openapi.json.gz`, `internal/httpapi/testdata/v1_surface.json`, `internal/sync/testdata/schema_fixture.json`, `web/src/generated/opSchema.ts`.
  - `web/src/lib/habits.ts`: `!skips.has(now)` in `atRisk` in `targetStats`.
  - `web/src/lib/habitActions.ts`: an import and two lines in `resume`. `web/src/lib/reminderWatcher.ts`: an import and one line in `dueReminders`.
  - `web/src/app/habits/useHabitsModel.ts`: `useShownHabits` in place of `useLiveTasks`. `HabitPage.tsx` and `HabitSection.tsx` beside it: the paused line and the conditions around it. `HabitsScreen.tsx`, `HabitBoard.tsx` and `web/src/phone/screens/PhoneHabits.tsx`: `HabitPausedRow` for a paused habit, with imports; `shared.ts`: its export.
  - `web/src/locales/`: "Paused until {date}" in each catalog. `docs/mcp.md`: four rows and two fields. `docs/contracts.md`: one row.
- Automatic archive keeps open tasks (`openspec/changes/archive/2026-12-27-hupo-archive-open-tasks/`), new code in `web/src/lib/hupo/`, with a changed requirement in `openspec/specs/trash-and-history/`:
  - `web/src/lib/archive.ts`: two imports, the sub-project check in `archiveCandidates` and `projectFinishedBy`, and the `hupo` argument of `runAutoArchive` with its two uses.
  - `web/src/app/ArchivePrompt.tsx`: a lazy `watchAutoArchive` in place of the hourly `runAutoArchive`, the state it fills and the Undo and Dismiss handlers.
- Repeats on the right day (`openspec/changes/archive/2026-12-26-repeats-on-the-right-day/`). Upstream 1.27.0 made the same change for the server's day (`seriesToday`), so the fork's own is gone. What follows is still the fork's. Offer it upstream; drop these when upstream has its own fix:
  - One rule for a late habit checked in today, `planLate`, in `internal/habits/view.go` and `web/src/lib/habitLog.ts`: today gets the record and the habit moves past today, also when it is one day late. `PlanLog` and `planLog` call it, with `recordDay` split out in Go.
  - `web/src/lib/habitActions.ts`: upstream's `planOverdueCheckIn` plans with `planLate`, and `withEndedSubtasks`, used by `checkIn`, `setTaskCompleted` (`ops.ts`) and `completeUndoable` (`undoActions.ts`).
  - One occurrence completed: the reopen and rotation in `occurrence_actions.go`, `reopen` in `writeOccurrencePlan`; `RotateOnCompletion` exported in `internal/sync/rotation.go` and `recurring.go`.
  - `localUntil` and one line of `KeepZone` in `internal/caldav/decode.go`; `LocalRRULE` in the rule keep check in `internal/httpapi/davroutes/write.go`.
  - Tests beside these, `docs/api.md`, `docs/caldav.md`, `docs/mcp.md`, `skills/opentodo-mcp/SKILL.md` with its copy in `deploy/`, and the `habits`, `recurring-tasks` and `caldav-sync` specs.
- Task dates kept by calendar sync (`openspec/changes/archive/2026-12-27-calsync-keep-task-dates/`), with a scenario added to two requirements of the `calendar-sync` spec. Offer it upstream:
  - `internal/calsync/cycle.go`: the `calendars` field, `inPlace`, `stray`, the loop of `loadLinks` one condition in `write`, and `remove` with `removeEvent`. `internal/calsync/run.go`: `calendars` in `Cycle`.
  - `internal/calsync/remote.go`: `cutShort`, `syncCollection` in pages with `syncPage`, and the `cutShort` checks in `etagListing`, `multigetBatch`, `windowRead.read` and `byETag`.
  - `internal/calsync/calsynctest/server.go`: `Limit` and `NoNextPage`, used in four places, and the read-only check of DELETE. `docs/calendar-sync.md`: two sentences.
- No doubled events after a read-only password (`openspec/changes/archive/2026-12-27-calsync-refused-old-calendar/`), new code in `internal/calsync/hupo_old_calendar.go`, with a changed requirement in the `calendar-sync` spec. Offer it upstream with the entry above:
  - `internal/calsync/cycle.go`: the `elsewhere` and `hupo` fields, `elsewhere` in `loadTasks` and `loadLinks`, the order and the `Partial` line of the delete loop in `push`, `hupoLeave` and `hupoWrote` in `write`, the cases of `remove`, and `hupoWrote` in `removeEvent`. `internal/calsync/run.go`: `writes` and `hupoSettle` in `Cycle`. `docs/calendar-sync.md`: two sentences.
- Faults in notes, calendar and search (`openspec/changes/archive/2026-12-26-notes-calendar-search-faults/`), with a scenario added to five upstream specs:
  - `internal/calfeed/vevent.go`: the `Replaces` field. `internal/calfeed/expand.go`: `alignPoint` and the override key.
  - `web/src/app/calendar/EventEditor.tsx`: the timed part of `editorPatch`.
  - `web/src/app/notes/NoteEditor.tsx`: the `key` of `TitleInput` and two dependency lists in it.
  - `web/src/lib/noteAttachments.ts`: `planNoteCopy`, used in `setNoteProject` (`noteOps.ts`), `moveNotes` (`noteBulk.ts`) and `planDeleteProjects` (`ops.ts`), all in `web/src/lib/`.
  - `web/src/app/palette/notesSection.tsx`: `tasks` in `PaletteNotes`. `CommandPalette.tsx` beside it: `noteTasks`. `web/src/ui/Combobox/useCombobox.ts`: the suffix skips listed keys.
  - Tests: `eventEdits.test.ts`, `palette.test.tsx`, `noteAttachments.test.ts`.
- Files of restored and copied notes (`openspec/changes/archive/2026-12-26-restored-note-files/`), new code in `web/src/lib/hupo/`, with a changed requirement in `openspec/specs/attachments/`:
  - `web/src/app/TrashView.tsx`: a note is restored with `restoreNote`.
  - `web/src/lib/noteAttachments.ts`: the document part of `planNoteCopy`, with two imports.
  - `web/src/lib/noteOps.ts`: one shared time in the cross-scope part of `setNoteProject`.
  - `web/src/lib/ops.ts`: the copy case in `withNotePairs` for a note over the value cap (three lines).
  - `web/src/app/notes/NoteEditor.tsx`: `titleFocus` in `NoteForm`.
  - Tests: `noteAttachments.test.ts`, `noteTitle.test.tsx`.
- An overnight entry's end out of the future (`openspec/changes/archive/2026-12-26-overnight-entry-future-end/`): one sentence and one scenario in `openspec/specs/time-tracking/spec.md`, one phrase in `docs/time-tracking.md`.
- Both sides of a daily note (`openspec/changes/archive/2026-12-27-daily-note-both-sides/`), with `web/src/lib/hupo/dailyTyping.ts` and `planNoteRestore` in `noteRestore.ts`, and the changed requirement in `openspec/specs/daily-notes/`:
  - `web/src/lib/dailyNotes.ts`: the body of `ensureDailyNote` (no `wrote` argument, typed text through `writeTyped`), the trashed case of `planDailyNote`, two imports.
  - `web/src/lib/richtext.ts`: the empty-text line in `foldDaily`.
  - `web/src/app/notes/DailyNote.tsx`: `shown` and the `ensureDailyNote` call in `DraftBody`, and the `key` of `DailyContent`.
  - Tests: `dailyNotes.test.ts`, `notes/dailyNote.test.tsx`.
- An assistant's note writes keep typing (`openspec/changes/archive/2026-12-27-hupo-note-writes/`), new code in `hupo_note_version.go` in `internal/agenttools/` and `internal/httpapi/`, and in `noteVersion.ts` and `strayAppends.ts` in `web/src/lib/hupo/`, with changed requirements in the `mcp-server` and `rich-text-editing` specs. Offer it upstream:
  - `internal/sync/`: `project` in `FieldPrefixes` and `AppendEntities` (`families.go`) and in `CompactFields` (`compaction.go`), the append case of `CanWrite` (`scope.go`), several checks in `WithBodyVersion` and `checkBodyVersion` with the fields of `BodyChangedError` (`appends.go`), its call in `apply.go`. `internal/e2ee/e2ee.go`: `project` in `ContentPrefixes`.
  - `internal/agenttools/`: `projectNote` in place of the append on the text (`write_projects_more.go`), its call and the arguments of `update_project` (`write_structure.go`), `base_version` in `write.go` and `write_tasks.go`, `rewriteChanged` in `apply.go`, `BodyVersion` in `data.go` and `taskDetail` (`read.go`), `showPendingAppends` in `read.go` and `resources.go`, one phrase in `read.go`, `read_notes.go` and `skills.go`.
  - `internal/httpapi/`: `agentBaseVersion` and two refusals in `agent_rest.go`, `base_version` there and in `agent_rest_more.go`, `appends` of projects in `notes.go` and `sharing.go`. `internal/importer/profile_opentodo.go`: `doc.Projects` in the append loop.
  - `internal/rules/routine_steps.go`: the project case of `appendNote`. `internal/assistant/manifest.go`: `base_version`. `internal/cli/mcp_decrypt.go` and `mcp_decrypt_notes.go`: `projectAppend`.
  - `web/src/lib/`: `hasAppendPatch`, `familyOf`, `foldNote` and `foldPending` in `ops.ts`; `project` in `e2eeEnvelope.ts` and `e2eeSync.ts`; `foldStrayAppends` in `sync.ts`; `appends` in `types.ts`; `updateProject`, `appendField` and `canWrite` in `rules/run/tools.ts`, `appendNote` in `rules/run/kinds.ts`; `plan.ts`, `read.ts` and `readNotes.ts` in `assistantDevice/`.
  - `web/src/lib/notePush.test.ts`: `until` comes from `web/src/test/hupoUntil.ts`, which waits by the clock while the first exchange loads `strayAppends.ts`.
  - Tests beside these; `docs/mcp.md`, `docs/api.md`, `docs/sync.md`, `docs/e2ee.md`; `skills/opentodo-mcp/SKILL.md` with its copy in `deploy/`. Generated: the op schema, OpenAPI, tool list and assistant manifest files.
- A rewrite takes the place of the lines still waiting (`openspec/changes/archive/2026-12-27-hupo-rewrite-waiting-lines/`), new code in `internal/sync/hupo_body_version.go`, `internal/sync/hupo_covered_appends.go` and `web/src/lib/hupo/waitingMark.ts`, with changed requirements in the `mcp-server` and `rich-text-editing` specs. Offer it upstream with the one above:
  - `internal/sync/`: `waitingMark` in `bodyInfos` (`appends.go`), the `hupoCoveredAppends` call in `apply.go`, which adds to a clipped copy of the ops (import `slices`).
  - `internal/agenttools/`: `Appended` in `taskText` (`data.go`) and `taskDetail` (`read.go`), one phrase in the description in `write.go`, `write_notes.go` and `read.go`, `complete_test.go`, with the golden files and `web/src/lib/assistantDevice/manifest.json`.
  - `internal/cli/`: `fixAppended` in `mcp_decrypt.go` and `mcp_decrypt_notes.go`, and `encryption_test.go`.
  - `internal/httpapi/openapi_record_test.go`: the replacement that keeps the mark in the OpenAPI examples stable. Generated: `docs/openapi.json`, `openapi.json.gz`.
  - `web/src/lib/assistantDevice/`: `getTask` in `read.ts`, `bodyVersion` and `waitingText` in `readNotes.ts`, `read.vectors.json`.
  - `docs/mcp.md`, `docs/api.md`, `docs/cli.md`, `docs/sync.md` and the two `opentodo-mcp/SKILL.md` files.
- A project clean-up keeps undeleted tasks (`openspec/changes/archive/2026-12-27-hupo-trash-keeps-tasks/`, new code in `internal/sync/hupo_trash_keep.go`):
  - `internal/sync/trash.go`: in `purgeTx`, the `hupoKeepTasks` call before `expandPurge` and the `hupoMarkMoved` call after it.
  - `internal/sync/apply.go`: the `hupoAfterOps` call in `apply`, after `checkSeriesMoves`.
  - `internal/sync/service.go`: the `hupoErasedFor` field of `ApplyResult`, and `hupoCursorFor` in `NotifyApplied`.
  - `internal/httpapi/sync_handlers.go`: the `WithHupoCursor` lines in `handleSync`, after the clock-skew option.
  - `web/src/lib/trash.ts`: `removePurged` (pulls after a project), and in `removeLocally` the `tk.deleted_at` condition and the line that keeps a project with live tasks, with their comments.
  - `openspec/specs/trash-and-history/spec.md`: one sentence of "Permanent purge". `docs/sync.md` and `docs/api.md`: one clause each.
- Files added after a restored backup (`openspec/changes/archive/2026-12-27-claim-files-after-restore/`), new code in `internal/httpapi/hupo_reclaim.go`, `internal/sync/hupo_shared_copies.go` and `web/src/lib/hupo/missingFiles.ts`, with a new and a changed requirement in `openspec/specs/attachments/`. Offer it upstream:
  - `internal/httpapi/sync_handlers.go`: the `hupoClaimFiles` call after `res.Rejected`.
  - `internal/httpapi/attachments.go`: two `hupoRefuseOtherFile` checks in `handleUploadAttachment`, and the comment beside one.
  - `web/src/app/task-detail/AttachmentsRow.tsx`: an import; in the list, `useFilesGone`, the `gone` check in `open` and in `missing`, `thumbFailure` (a failed thumbnail counts for one `uploaded_at`, which is also the image's `key`), the words for a file that never arrived, and the meta line that wraps; in `CommentAttachments`, the same check and words on the chip and in `open`.
  - `internal/sync/apply.go`: `hupoOriginalsFirst` around the ops loop. `internal/sync/attachments.go`: `hupoSharedSource` in `checkSharedFile`.
  - `web/src/lib/outboxBatches.ts`: `file_id` in `PARENTS`, and its comment.
  - `web/src/test-setup.ts`: the missing-file `HEAD` is answered before the network guard records it.
  - `web/src/locales/`: "Not on the server" and "This file is not on the server. You may need to add it again." in each catalog.
- A title being typed is saved when the app closes (`openspec/changes/archive/2026-12-27-save-title-on-leave/`). The new files are `web/src/lib/hupo/titleLeave.ts`, `titleJournal.ts` and `web/src/app/hupoNotedTitles.ts`. Offer it upstream; drop these when upstream has its own fix:
  - `web/src/app/TitleField.tsx`: three imports, `gone` on `onCommit`, the `dirty` and `vim` refs and the `dirty` marks, the `useSaveOnLeave` call, the Escape branches, `cancels` and `data-claims-escape`.
  - `web/src/app/task-detail/useTaskDetail.ts`: `gone` in `commitTitle`, so a field that went away does not open a moved copy.
  - `web/src/app/TriageView.tsx`: `key={task.id}` on `TriageTitle`.
  - `web/src/ui/overlay/index.ts`: `escapeTop` in the export from `./stack`.
  - `web/src/app/titleEdit.ts`: an import and the `whileNoted` wrapper in `commitTitleEdit`.
  - `web/src/app/signOut.ts`: one key in `ACCOUNT_KEYS`, and its line in `accountStorage.test.ts`.
  - `web/src/app/Shell.tsx`: an import and the `useNotedTitles()` call.
  - `web/bundle-budget.json`: `initialGzipKB` 619, against upstream's 616 in 1.34.0, and the sentences that say why. Keep the higher of the two at a merge.
- Note text typed as the app closes is kept (`openspec/changes/archive/2026-12-30-save-note-on-leave/`). The new files are `web/src/lib/hupo/noteJournal.ts` and `noteLeft.ts`, started from `web/src/app/hupoNotedTitles.ts`; a new requirement in `openspec/specs/web-app/`. Offer it upstream; drop these when upstream has its own fix:
  - `web/src/app/NotesEditor.tsx`: an import, `whileKept` around `saveNote` in `flush`, and `sourceRef.current.leave()` in the `onLeave` call.
  - `web/src/lib/ops.ts`: `at` in `MutateOptions`, `opts.at` in `mutateMany`, and the stored clock there, which never goes below `hlcLast()`.
  - `web/src/app/signOut.ts`: one key in `ACCOUNT_KEYS`, and its line in `accountStorage.test.ts`.
- The whole export comes back (`openspec/changes/archive/2026-12-27-hupo-import-everything/`). New code in `internal/importer/hupo_ownkinds.go`, `internal/importer/hupo_dailynotes.go`, `web/src/lib/hupo/dailyNoteImport.ts`, `internal/httpapi/hupo_export_files.go` and `web/src/lib/hupo/importKinds.ts`; a changed requirement in `openspec/specs/data-import/`. Offer it upstream:
  - `internal/importer/`: the embedded `hupoOwnDoc` and `hupoReadOwn` in `profile_opentodo.go`; `hupo` in `State`, `fileNotes`, `dailyNotes` and `dailyKept` in `planner`, and the `hupoIndex` and `hupoDailyNote` calls (`plan.go`); `hupoOwnFields` and the dropped `file_id` in `plan_own.go`; `hupoOwnAuthor`, `hupoReauthor` and `hupoNoteCommentSkip` in `plan_own_comments.go`; `hupoLoadState` and `hupoUndoKinds` in `service.go`.
  - `internal/httpapi/attachments.go`: `hupoNoFile` in the file loop of `writeExportZip`.
  - `web/src/lib/importContent.ts`: an import, `HUPO_IMPORTED`, `'form'` in `PROJECT_CHILD`, the note case in `personal`, the `moveDailyNotes` call in `deviceUpload`. `web/src/lib/readableExport.ts`: an import and `HUPO_IMPORTED`.
  - `internal/importer/released_exports_test.go` (comments of the exporting account) and the generated `testdata/readable-export/structure.json`. `docs/import.md`, `import-steps.md`, `import-export.md`, `stability.md`.
- Every calendar event edit kept (`openspec/changes/archive/2026-12-27-keep-every-event-edit/`), new code in `web/src/lib/hupo/eventEdits.ts`, with a changed requirement in `openspec/specs/calendar-event-edits/`:
  - `web/src/lib/calendarEventEdits.ts`: `editEvent`, `cancelEventDelete`, the sending of a command (`sendDue` to `restore`), `discardEventEdit`, the two refusal texts in `refusalText` and one import.
  - `web/src/lib/calendarEventEdits.test.ts`: Undo of a delete keeps the move made before it; one test's server cannot be asked.
  - `web/src/locales/`: the "already deleted from your calendar" message in each catalog.
- Every calendar event shown (`openspec/changes/archive/2026-12-30-hupo-show-every-event/`), new code in `web/src/lib/hupo/eventCache.ts`, `notSaved.ts`, `web/src/app/hupo/NotSavedMark.tsx` and `nativeWhen.ts`, with a changed requirement in the `calendar-event-edits` and `calendar-feeds` specs. Offer it upstream:
  - `web/src/lib/calendarFeeds.ts`: an import, `also` in `EventsWindow`, `covers`, `asked` and `ask`, the fetch moved from `refreshEvents` to `fetchAsked` and `load`, with the loop and its retry, the failed delete in `applyQueued`, `ensureEventsFor` answering whether the range was fetched.
  - `web/src/lib/calendarEventEdits.ts`: two imports, `unsent` in `editEvent`, the `showOnly` of a failed delete in `hold`, `db.calendarEvents` in two transactions, and `retryEventEdit`.
  - `web/src/lib/liveData.ts`: an import and `useNotSavedMarks` in `useVisibleCalendarEvents`.
  - `NotSavedMark` with its import in `web/src/app/CalendarEvents.tsx` (also `notSavedText` in the chip's label) and in `EventBlock.tsx`, `TodayAgenda.tsx`, `SidebarSchedule.tsx` and `DayColumn.tsx` of `web/src/app/calendar/`. `TodayAgenda.tsx` and `UpcomingAgenda.tsx` there: `ensureEventsFor` in the ask. `docs/calendar-sync.md`: two sentences.
  - `web/src/app/surfaces/useTodayView.ts` and `useListView.ts`: an import and `nativeWhen` around each event's `when`.
- Sync keeps every change (`openspec/changes/archive/2026-12-27-sync-keeps-every-change/`), new code in `web/src/lib/hupo/commentWait.ts`, with changed requirements in `openspec/specs/offline-first-sync/`:
  - `internal/sync/apply.go`: `over` in `allowComment`.
  - `web/src/lib/sync.ts`: `commentTimer` with `armCommentTimer`, `outboxToSend`, and in `exchange` the `holdBehindComments` and `RATE_LIMITED` lines.
  - `web/src/lib/limits.ts`: `HELD_KEY` exported, `COMMENT_WAIT_MS`, `RATE_LIMITED` and its use in `isHeldReason`, `creationsOf`, `heldCreations` and `creations` in `requeueHeld` and `fateOf`. `web/src/lib/attachments.ts`: an import and the `held` lines in `uploadPass`. 
  - `docs/sync.md`, `docs/api.md`. Generated: `docs/openapi.json`, `internal/httpapi/openapi.json.gz`, `internal/httpapi/testdata/v1_surface.json`.
  - The change's own catch-up for new record kinds (`pastKinds`) is gone: upstream 1.34.0 pulls them again itself (`rewindForNewKinds` in `sync.ts`). A device on the old app is still served: sync ignores the field it sends.
- `web/src/app/task-detail/waitingOn.test.tsx`: the personal-project test waits for the picker's field, and runs a second time with a late read (two imports). Offer it upstream.
- Note headings drawn one level down, under the page's one `h1` (`hupo-floor`, `web/src/brand/`):
  - `web/src/lib/richtextEditor.ts`: the heading node's `parseDOM` and `toDOM`.
  - `web/src/index.css`: each heading selector of the note editor names the next level. Do the same for upstream's new ones.
  - `web/src/app/notes/NoteDetails.tsx`: the outline's selector, `h2, h3, h4`.
- Edits made for the 1.34.0 merge:
  - `scripts/repo-checks.test.mjs`: the fork workflows in `workflowTrust`, and OFL-1.1 for the `@fontsource` packages.
  - `.github/workflows/scorecard.yml`: the `if:` on its job.
  - `internal/codesize/codesize_test.go`: `agenttools/data.go` in `allowFile`.
  - `internal/cli/mcp_decrypt_notes.go`: `projectAppend` seals with `d.stamp.seal`.
- A tick on a habit to avoid writes nothing, so its clean days stay: `completeUndoable` in `web/src/lib/undoActions.ts` and `setTaskCompleted` in `web/src/lib/ops.ts`, each with one import. No screen then shows it as done: `completeWithUndo` in `web/src/app/undoable.ts` (two imports), `toggleComplete` in `web/src/app/task-list/useListScreen.tsx`, `decide` and the list state's `toggleComplete` in `web/src/app/TriageView.tsx`, and `complete` in `web/src/app/focus/FocusView.tsx`, each of those three with one import.
  - `web/src/locales/`: "Slips are logged in Habits." in each catalog.

`docs-check` wants every spec listed by a page under `docs/`, so a fork-only spec gets a fork-only page in `docs/contributing/`.

## Technical decisions

### Decisions (P6): menu bar client

- Sign-in is a server URL and a pasted full API token (token `hupo-menubar`, Keychain item `hupo-menubar-token`). The app keeps it in the Keychain, service `net.mdblabs.hupomnemata.menubar`, account `api-token`, through Rust commands (`security-framework`) that answer the popover window only. A read token is refused; any 401 returns to sign-in with "Token no longer valid".
- `menubar/` is a self-contained package (own `package.json`, lockfile, Vite, Tailwind, TS config). There are no `@/` imports, nothing is imported from `web/src` at runtime, and no upstream build file or the Makefile is edited.
- The Today rule is ported to `menubar/src/ot/today.ts`. `web/src/lib/hupo/today.cases.json` runs against both the port and the web functions.
- Habits (`habit: true`) are left out of the rows and the tray count. The web Today badge counts them.
- Check-off is `PATCH completed_at`, with a 5 s Undo. When `keep_open_subtasks` is false, open subtasks complete with the parent and reopen on Undo. Recurring tasks get no Undo.
- Scratchpad: parse, then create, keyed `hupo-sp-<uuid>`. Keys are saved with the draft, and a line leaves the draft only after its 201/200. Labels go as ids in `labels` (`docs/api.md:706`), not `label_ids` (the MCP shape). No project means Inbox.
- Preferences (`day_start`, focus fields) come from `GET /api/v1/export` at sign-in and at most once a day.
- Offline, the last good list is cached and shown with an "Offline" line. There is no write queue beyond the scratchpad draft.
- The footer button "Open Hupomnemata" opens the signed-in server.
- **API calls go through Rust.** The server's CORS parser (`ParseOrigin`, `internal/config/cors.go`) accepts only http and https origins. The popover's origin is `tauri://localhost`, so it cannot be allowed without changing upstream Go, and the web view's own fetch failed the preflight (405).
  - The client uses `tauri-plugin-http` 2.9.0, crate and `@tauri-apps/plugin-http` both. 2.10 needs Tauri 2.13, and Tauri stays at 2.12.5. The crate is built without default features, so it has no cookie jar.
  - `http:default` is granted in the popover's capability only, with the allowlist `https://hupomnemata.fly.dev/*`, `http://127.0.0.1:*/*`, `http://localhost:*/*`. The client refuses any other server before a request.
  - The plugin adds `Origin: tauri://localhost` itself. The server answers bearer requests with it normally.
- CSP `connect-src` is `ipc: http://ipc.localhost https://hupomnemata.fly.dev http://127.0.0.1:* http://localhost:*`; devCsp adds port 1421.

### Decisions (P7): focus and breathing sessions

- **Live focus.** Start and each resume: `POST /api/v1/time-entries {taskId}`, `Idempotency-Key: hupo-tl-<focusStartedAt>-<n>`. Pause and end close the segment with `PATCH {endedAt}`. The menu bar never calls `/time-entries/stop`.
- **Timer started elsewhere.** `GET /running` before a start; another running entry is closed by the start and a toast reads "Stopped the timer on <taskTitle>". Before a close, `PATCH` only while our segment is the running one; one started elsewhere during the focus is left running.
- **Live state.** `hup:mb:live` = `{focusStartedAt, plannedEndAt, taskId, segments:[{n,key,id|null,closeAt|null,closed}]}`, written before each request. A failed close is retried (with its original `closeAt`) before any later call; a failed start leaves `id` null and is not retried. Breathing has no live entry.
- **Drain.** Triggers: launch after sign-in, the `sessions` event, popover shown, every 5 min; one drain at a time, oldest row first. A focus row whose focus has segments with an id (in `hup:mb:live` or `hup:mb:live-done`, last 50) writes no entry and closes running segments at `row.endedAt`. Any other focus row is one closed entry, `endedAt = startedAt + activeMs`, note `pomodoro · <outcome>`; bare rows go to the focus host; a 404 moves the entry to the host with `· was: <title>`. A meditation row is an entry on Breathe (`breathe · <outcome>`) and `POST /api/v1/habits/<id>/log {state:done, date:<local start date>, timezone}`; a 400 `invalid_input` about the date is logged and the row still acked. Ack only after every write for the row answered 2xx; a 401 stops the drain (sign-in screen); any other failure stops it and keeps the row.
- **Ledger key `hupo-te-<kind>-<startedAt>`.** Rows have no uuid and `seq` restarts at 1 once the file empties; one focus and one breathing session run at a time, so kind plus start is unique, and the key survives a lost `localStorage`.
- **Pinned server behaviour** (`internal/httpapi/hupo_timeentry_idempotency_test.go`): a keyed closed entry and a keyed running start replay (200, same id, no ops); a different body under the key replays the first; two keys make two entries; a key shared with a task names two entities. A deleted time entry's key replays the entry **without `deletedAt`** in its JSON, so a replay cannot tell it was deleted (the drain does not need to). A deleted task's key replays the task **with `deleted_at` set** (`TestHupoTaskKeyedTombstoneReplay`), so host discovery can trust a replay: `fits()` refuses it and creates again.
- **Hosts.** Ids in `hup:mb:hosts`, checked on use. "Focus (no task)": exact title, else created `{"title":"Focus (no task)","start":"someday"}` key `hupo-host-focus`. "Breathe": an open, non-deleted, non-graduated habit, else created `{title, recurrence:"every day", due:{date:today}, habit:true}` key `hupo-host-breathe`. A tombstone replay creates again with `<key>-<Date.now()>`, and so does a 409 (the key was first used with another day's body).
- **Pomodoro lengths** come from `user_prefs`, clamped (focus 1–180, short 1–60, long 1–90, every 1–12), and are sent with `pomodoro_configure` when they change. `compact` stays in `hup:mb:pomodoro`. Settings › Focus is read-only with "Set in Hupomnemata › Settings › Focus" and an Open button to the server's Settings.
- **Crash recovery.** At launch a live focus that is not the shell's current one closes at `min(now, plannedEndAt)` (with the `/running` check) and moves to `hup:mb:live-done`.
- **Quit** waits up to 5 s (stop, close the segment, drain); otherwise a quit mid-focus would leave the segment running until the next launch and over-count it. If the server does not answer, the next launch closes the segment at the recorded quit time.
- **Accounts.** Sign-out: stop, one drain with a 5 s limit, then clear the token. `hup:mb:ledger-owner` holds the `/me` id; a different user triggers `sessions_clear` before the first write and forgets `hup:mb:live`, `hup:mb:live-done` and `hup:mb:hosts`. Rows leave the ledger only by ack after their writes, or by clear on an account change.
- `pomodoro.rs` stores a break's start (`end_phase` sets `started_at`), so `snapshot_json` can give a break's `startedAt`.
- **Habit log side effect.** Logging a recurring habit done creates a completed occurrence copy of the task (`PlanHabitLog` returns a `Create`), titled like the habit with `habit` and `recurrence` null.

### Decisions: habit pause (assistant tools)

- **Stored as** skipped records plus a moved due date for a pause with a return date. A pause without an end borrows `habit_graduated_at`, and resuming writes the skipped records. `habit_paused` says which.
- **Rejected:** a date range that every reader applies. An older client would show the days as due, then missed.
- **Resuming** removes only the records the pause stamped, so a day the person skipped inside a pause stays skipped.
- Details: `docs/contributing/hupomnemata-assistant.md`.

### Decisions (P8): site block groups

- **Entity.** `block_group`, personal like `frame`: `name` (1–80 after trim), `domains` (string list, 0–200, lowercased, trimmed, duplicates dropped, a leading `www.` kept, each valid by a Go port of `blocker.rs` `valid_domain`), `enabled`, `block_in_focus`, `block_on_schedule`, `daily_limit_on`, `schedule_days` (ISO 1–7, the weekdays kind), `schedule_from`/`schedule_to` (`HH:MM`; equal refused; from after to is a window past midnight), `daily_limit_minutes` (1–1440), `position`, `created_at`, `updated_at`, `deleted_at`. Defaults on create: enabled, no triggers, ISO 1–5, 09:00–17:00, 30 minutes, position max + 1. At most 50 live groups.
- **Not content (the owner's ruling).** `name` and `domains` are plain fields, like upstream themes: the menu bar cannot encrypt, so an encrypted account stores groups in plain text (`docs/site-blocking.md` says so).
- **Declared outside `ops.go` (the owner's ruling).** `internal/codesize` caps `ops.go` at 1,100 lines and `streamExport` at 150, both were at the limit, and both allow-lists are empty. `internal/sync/hupo_blockgroup.go`'s `init` adds the entry to `Schema` and to `Plural` as `block-groups`. Consequences, all accepted:
  - the export key is `block-groups` and carries deleted groups as tombstones (frames precedent); the own-export import restores them deleted;
  - the generic `/api/v1/{collection}` routes match `block-groups`, and the dedicated routes shadow every one of them (`TestBlockGroupsGenericRoutesShadowed`);
  - the generated op schema reads `ops.go` only, so the web app does not know the entity and skips its ops (`web/src/lib/ops.ts:124`); no web file changed;
  - `schema_fixture_test.go` leaves `block_group` out of the shared fixture (one added line); `hupo_blockgroup_test.go` pins the entry field by field (kinds, defaults, no content fields or prefixes, the `Plural` key) and proves no package variable or other `init` in `internal/sync` reads `Schema` or `Plural` before it runs.
- **Routes.** `internal/httpapi/blockgroups.go`, modelled on `frames.go`, writes through `ApplyStrict`. camelCase JSON; `400 invalid_input` with `error.field`; the 51st live group `422 limit_reached` (the frames code and status, not 409); `404 not_found` for an unknown, deleted or other account's id; read and agent tokens may read, writes `403 insufficient_scope`. A keyed create replays with 200 and `Idempotent-Replayed: true` (time-entries precedent). DELETE answers 204: upstream's generic delete writes `http.StatusNoContent` (`collections.go:592`) and frames and slots document 204; the OpenAPI "200" on 58 deletes is the static analysis label. So `openAPIExamplelessMax` moves 94 → 95 (a body-less 204 cannot have an example; the owner's ruling).
- **Import keeps ids** (like themes and objectives), not new ids.
- **No MCP tool (the owner's ruling).** `TestToolSurfaceIsClosed` and `mcp_test.go` pin the tool list in hand-written upstream lines, so there is no `list_block_groups`.
- **Blocked page.** `web/public/hupo/blocked.html` and `hupomnemata-mark.svg`, script-free. Its test serves `web.Handler()`, so it needs a web build first.
- **Menu bar.** REST only through `tauri-plugin-http`, same allowlist, no CORS change. `src/ot/blockGroups.ts` maps ISO 1–7 ↔ JS 0–6 (7 ↔ 0) and `position` → `sortOrder`; `userId` from `/me`. Create keys `hupo-bg-<uuid>`, made when the form opens. The blocker's `listGroups` is the store's `read`, so every sync point reads; plus a 5-minute interval and a sync after each write. Cache `hup:mb:block-groups` = `{readAt, owner, groups}` (the owner catches an account change before the first read); a failed read and offline at launch answer the cache; a 401 signs out; sign-out clears it (`clearAccountData`). Edits patch only the changed fields. `ApiError` gains `field`.
- **Editor.** Settings › Blocking: group rows (switch, summary, usage, Edit), Add group, one inline form, inline delete question. No reordering.
- **Rust.** `blocker.rs`: `EXEMPT_PREFIX = "https://hupomnemata.fly.dev/"`, `BLOCKED_PAGE = …/hupo/blocked.html`.
- **Deploy order.** The server goes out before any client writes a new entity: an older server refuses the whole sync batch.
- **Upstream files touched** (added/changed lines): `internal/httpapi/router.go` +1; `internal/importer/importer.go` +3, `plan.go` +6, `profile_opentodo.go` +3, `service.go` +4; `internal/sync/schema_fixture_test.go` +1; `internal/httpapi/audit_routes_test.go` +2; `internal/httpapi/openapi_examples_test.go` 1 changed (94 → 95); `docs/api.md` +12; generated: `docs/openapi.json` +696, `internal/httpapi/openapi.json.gz` (binary), `internal/httpapi/testdata/v1_surface.json` +158. `ops.go`, `export.go`, the web app and the agenttools list are unchanged.

### Decisions (P8b): blocker in every browser process

- **Every process, by pid.** A second process of a browser used to stop blocking. For each installed browser of the table, the blocker finds every running process with its bundle id on each pass and reads and writes each on its own: front/back, windows and active-tab URLs per pid; a write goes to the pid its window was read from; a pid that ended between read and write is skipped (`-600`, nothing launched, no error state). A process with no windows costs one read. Back-offs stay per browser (not running 10 s; denied, timeout, error 30 s); a browser is `ok` when any of its processes answered, else the worst failure.
- **Addressing: Apple Events from Rust**, `NSAppleEventDescriptor descriptorWithProcessIdentifier:` (`typeKernelProcessID`), processes from `NSRunningApplication`. JXA `Application(<pid>)` resolves the pid back to the bundle id, and AppleScript can name one process of a shared bundle id only through Remote Apple Events, a system setting that is off. `objc2` 0.6.5 and `objc2-foundation` 0.3.2 are direct dependencies at the versions already locked; the selectors behind `objc2-core-services` (not locked) go through `msg_send!`. Chrome's window `id` is text in its `sdef`; parsed as an integer.
- **Frontmost per pid.** `NSWorkspace.frontmostApplication`'s pid, no Apple Event to the browser; only the front window of that pid counts for an allowance.
- **Accessible names.** Meditation keeps `Monday` … `Sunday`, `From`, `To`, `Time n`; the blocking form has `Block on Monday` … `Block on Sunday`, `Block from`, `Block until`. A test asserts no fixed control name appears twice in Settings.

### Decisions (P8c): blocked page through the service worker

- **Route.** The service worker answered `/hupo/blocked.html` with the app. A navigation whose path starts with `/hupo/` is now answered by `serverDocument(event)`, like `SERVER_PAGES`: the server's document from the network, sandboxed (`sandbox allow-forms allow-same-origin`) once refusal is on. The page runs no script, so the sandbox changes nothing it does.
- **Fork-only module, minimal upstream edit.** `web/src/lib/hupo/swPaths.ts` exports `HUPO_SERVER_PAGES = [/^\/hupo\//]`. `web/src/sw.ts` gains 3 lines, 0 removed: the import, a comment, and `SERVER_PAGES.push(...HUPO_SERVER_PAGES)` on its own line so the upstream array line stays intact. If upstream renames `SERVER_PAGES`, the build fails rather than dropping the route silently.
- **Mark.** `hupo/hupomnemata-mark.svg` and `hupo/blocked.html` are in the signed file list (`scripts/app-manifest.mjs` lists all of `dist`), so the worker serves the mark checked from its cache.
- **Tests.** `web/src/lib/hupo/swPaths.test.ts` pins the pattern. No test drives the worker's fetch handler, so a merge that touches `sw.ts` needs a live check of the blocked page.

### Decisions (P11b): cancelled Outlook meetings

- **Rule.** Outlook keeps a cancelled meeting in the feed without `STATUS:CANCELLED`. A calendar-feed event counts as cancelled when it is free (`TRANSP:TRANSPARENT`) and its SUMMARY, trimmed, starts case-insensitively with `Canceled:` or `Cancelled:`. A busy event with that prefix stays.
- **Mark, don't drop.** The rule sets `ev.Cancelled = true` before expansion, not in `ReadCalendar`'s keep filter: dropping a cancelled override (`RECURRENCE-ID`) would bring back the series' original occurrence; a marked one is removed by `ExpandContext` as `STATUS:CANCELLED` is.
- **Fork-only code, minimal upstream edit.** `internal/calfeed/hupo_cancelled.go` (`hupoMarkOutlookCancelled`), tested through `Fetch` in `hupo_cancelled_test.go`. `internal/calfeed/fetch.go` gains one line, after the `ReadCalendar` error switch and before `ExpandContext`: `hupoMarkOutlookCancelled(cal.Events) // fork-only (Hupomnemata P11b)`. If upstream renames `cal.Events` or `Event.Free`/`Cancelled`, the build fails rather than dropping the rule silently.
