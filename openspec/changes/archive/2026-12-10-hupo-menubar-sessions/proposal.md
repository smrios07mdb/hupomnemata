# Proposal

## Why

Finished focus and breathing sessions pile up in the menu bar shell's ledger (`sessions-ledger.tsv`) and nothing writes them to the server (P6 kept them for later). A focus running on the Mac is also invisible to the web app. P7 puts sessions on the server with plain time entries and the habit log, the routes `menubar/OPENTODO-CONTRACT.md` items 4, 5 and 7 checked.

## What Changes

- A focus shows as the server's running time entry while it runs. Each stretch of work (start, and each resume) is one entry started with `POST /api/v1/time-entries {taskId}` and a derived `Idempotency-Key`; a pause or the end closes only that entry with `PATCH … {endedAt}`. The menu bar never calls `POST /api/v1/time-entries/stop`.
- A timer started elsewhere is closed by the server when a focus starts, and a toast names its task. A timer started elsewhere during a focus is left running.
- The ledger is drained into closed time entries, one per segment-less focus row, with a key derived from the row's kind and start, and acknowledged only after every write for that row answered 2xx. A focus that already has segments writes no new entry. Bare focus goes to the standing task "Focus (no task)" (Someday). A breathing session adds an entry on the daily habit "Breathe" and logs its day done.
- The pomodoro lengths come from the account's `user_prefs`, clamped into the shell's ranges; Settings › Focus shows them read-only with a button to the server's Settings.
- A killed app's running segment is closed at the next launch. Sign-out drains first (5 s at most); a sign-in as another account empties the ledger before any write.
- The shell's pomodoro snapshot gains `startedAt`.

Out of scope: `/api/v1/sync` writes from the menu bar, `focus_run` or a focus field on entries (D15), showing timers the menu bar did not start, block groups (P8), migration of old sessions (P9/P10), any Go server or web app change.

ROADMAP.md: none. This is a Hupomnemata-only change. No new environment variable, no op log change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-menubar`: sessions are written to the server; the P6 requirement that kept the ledger undrained is replaced; the pomodoro lengths come from the account.
