---
title: Hupomnemata assistant tools
summary: The settings and habit pause tools the Hupomnemata fork adds for assistants, how a pause is stored, and where the code is.
audience: developer
section: Contributing
specs: [hupo-assistant-settings, hupo-habit-pause]
screens: []
order: 93
---
# Hupomnemata assistant tools

This page exists only in the Hupomnemata fork (`HUPOMNEMATA.md`). The fork adds four [MCP](../mcp.md) tools. They follow the same permissions and limits as the others, and are not offered to the in-app assistant.

## Settings

`get_settings` returns the synced preferences a person can change in the app. `update_settings` changes four of them: `today_limit`, `day_start`, `week_start` and `time_format`. Any other name is refused by name.

Both lists are in `internal/agenttools/read_hupo_settings.go`. `TestEverySettingIsDecided` fails when upstream adds a preference: return it, or list it in the test as left out.

## Pausing a habit

`pause_habit` takes a return date or none; `resume_habit` ends the pause today. A habit to avoid cannot be paused: its clean days count from its date, which a pause moves.

| Pause | What is written | On an older client |
| --- | --- | --- |
| Until a date | A skipped record for each scheduled day, and the due date moved to the first one from the return on | Skipped days and a later due date |
| Without an end | `habit_graduated_at`; resuming writes the skipped records | A graduated habit |

`habit_paused` on the task says which: `FROM..UNTIL STAMP` or `FROM..`. The stamp is the completion time of the records the pause wrote, so resuming removes only those.

The planners are `internal/habits/hupo_pause.go` and `web/src/lib/hupo/habitPause.ts`, pinned together by `web/src/lib/hupo/habitPause.vectors.json`. The app only shows a pause and resumes. `pauseState.ts` beside it, read by the reminder watcher on the first load, stays free of the planner: the bundle budget has little room.

A calendar app that syncs over [CalDAV](../caldav.md) keeps showing the due date of a habit paused without an end.
