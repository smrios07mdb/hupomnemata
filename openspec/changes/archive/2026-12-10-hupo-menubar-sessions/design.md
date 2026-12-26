# Design

## Context

P6 (`2026-12-09-hupo-menubar-client`) left the shell's ledger untouched. The shell (`pomodoro.rs`, `meditation.rs`, `sessions.rs`) records each finished focus and breathing session of at least a minute and keeps it until the web view acknowledges it (`sessions_ack`). The server routes are plain REST: time entries (start form, closed form, `PATCH`, `/running`) and the habit log. `internal/httpapi/hupo_timeentry_idempotency_test.go` pins how a keyed time-entry create behaves (replays, never 409, a keyed running start does not restart).

## Goals / Non-Goals

**Goals:** a focus visible on the server while it runs; every finished session on the server exactly once, across quits, kills and retries; nothing written to another account.

**Non-Goals:** showing timers started elsewhere; a live entry for breathing; editing the pomodoro lengths on the Mac.

## Decisions

- **Live focus.** At focus start and each resume the web view calls `POST /api/v1/time-entries {taskId}` with `Idempotency-Key: hupo-tl-<focusStartedAt>-<n>` (n = 1, 2, …). Each such entry is a segment. A pause or the end closes the open segment with `PATCH {endedAt}`, at `min(now, plannedEndAt)` for the end. Before a start it reads `/running`: another entry running is closed by the server at the new start, and a toast says `Stopped the timer on <taskTitle>`. Before a close it reads `/running` and patches only while its own segment runs.
- **Live state.** `localStorage['hup:mb:live']` = `{focusStartedAt, plannedEndAt, taskId, segments: [{n, key, id, closeAt, closed}]}`, written before each request. A failed close keeps its `closeAt` and is retried before any later call; a failed start leaves `id: null`. Finished focuses move to `hup:mb:live-done` (last 50).
- **Ledger drain.** Triggers: sign-in or launch while signed in, the shell's `sessions` event, the popover shown, every 5 minutes. One drain at a time. Rows oldest first; each row is acknowledged with `sessions_ack([seq])` only after all its writes answered 2xx. A 401 stops the drain (sign-in screen); any other failure stops it and keeps the row.
  - Focus row matched to a live record with a segment id: no new entry; segments still running as ours close at the row's end.
  - Focus row without segments: one closed entry `{taskId, startedAt, endedAt: startedAt + activeMs, note: "pomodoro · <outcome>"}`, key `hupo-te-focus-<startedAt>`. A 404 on the task moves it to "Focus (no task)" with `· was: <title>`.
  - Meditation row: the same on "Breathe" (`breathe · <outcome>`, key `hupo-te-meditation-<startedAt>`), then the habit log for the row's local date and the Mac's zone. A 400 about the date is logged and the row still acknowledged.
- **Derived ledger key.** Ledger rows carry no uuid and `seq` restarts at 1 once the file empties, so the contract's `hupo-te-<ledger row uuid>` cannot be built. One focus and one breathing session run at a time on a Mac, so kind plus start is unique, and the key survives a lost `localStorage`.
- **Host tasks.** "Focus (no task)" (`start: "someday"`, out of Today and the Inbox) and "Breathe" (`habit: true`, `every day`) are found by exact title among open tasks, else created with keys `hupo-host-focus` / `hupo-host-breathe`; a tombstone replay or a conflict creates again with `<key>-<ms>`. Ids kept in `hup:mb:hosts` and checked on use.
- **Accounts.** `hup:mb:ledger-owner` holds the `/me` user id of the last account that drained; a sign-in as another user calls `sessions_clear` before any write and forgets the live state and hosts. Sign-out stops the session, drains for at most 5 s, then clears the token.
- **Pomodoro lengths.** From `user_prefs` (read at sign-in, then at most daily), clamped into the shell's ranges, sent with `pomodoro_configure` whenever they change. `compact` stays per Mac.
- **Shell.** `snapshot_json` adds `startedAt` (the focus or break start, `null` when idle); a break now records its start in `State::started_at`. No other shell change.

## Data model impact

None on the server: plain time entries, tasks and habit logs through existing routes. No new op field.

## Size

No new dependency; a few kB of TypeScript in the menu bar bundle. No change to the server image.

## Risks / Trade-offs

- A focus whose segment starts failed offline is under-counted, never doubled.
- A drained entry is not visible as a deletion: a keyed replay of a deleted time entry answers 200 without `deletedAt`, so a session the user deleted is acknowledged and not written again.
- "Breathe" is a habit due daily; it never shows in the menu bar's Today (habits are left out) but shows as a habit card in the web app.
