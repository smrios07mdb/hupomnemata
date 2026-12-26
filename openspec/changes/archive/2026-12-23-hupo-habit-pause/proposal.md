# Proposal

## Why

An assistant can log a habit but not pause one. Away periods cover every repeating task at once, need a last day and need the app. Someone with a sore knee wants to stop one habit, keep its streak, and have it come back by itself.

## What Changes

- Two write tools, `pause_habit` (with a return date or none) and `resume_habit`.
- `list_habits`, `get_habit` and the habits route return `paused` and `paused_until`.
- While paused, a habit is not due and sends no reminder; its days count neither as missed nor as done.
- The habit's page shows "Paused until <date>" (or "Paused") with a Resume button in place of today's check-in.
- A target habit's unmet week or month that holds a skipped day neither breaks its streak nor counts. This also corrects away periods, which already promise it.

Out of scope: a Pause button in the app, pausing from the in-app assistant, the REST write routes and the CLI, and hiding the due date a calendar app reads over CalDAV for a pause without an end.

ROADMAP.md: none. This is a Hupomnemata-only change. No new environment variable. One additive op field; not breaking.

## Capabilities

### New Capabilities
- `hupo-habit-pause`: pausing one habit, its return, and what every screen, reminder and tool shows meanwhile.

### Modified Capabilities

None edited, so upstream's spec files don't conflict on a merge.

## Impact

- New: `internal/habits/hupo_pause.go`, `internal/sync/hupo_habitpause.go`, `internal/push/hupo_pause.go`, `internal/agenttools/write_hupo_pause.go`, `internal/agenttools/hupo_apply.go`, `web/src/lib/hupo/habitPause.ts`, `web/src/lib/hupo/pausedPeriods.ts`, `web/src/app/hupo/HabitPaused.tsx`.
- Upstream lines edited: listed in `HUPOMNEMATA.md`, "Merging upstream".
