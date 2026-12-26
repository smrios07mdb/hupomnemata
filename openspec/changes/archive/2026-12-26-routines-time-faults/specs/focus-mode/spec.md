## MODIFIED Requirements

### Requirement: Focus screen
The app SHALL offer a Focus screen at `/focus` and `/focus/<task id>`, reachable from the command palette, the task panel's menu ("Focus on this task") and `g` then `Shift+F`. It SHALL show one open task as one centred stage, in this order:
1. the task's project, small and muted;
2. its title, large, clamped to three lines with the whole title in its accessible name;
3. its next open subtask as one line that can be ticked, when it has one;
4. a large timer (during a break, "Break · N min" in its place, as "Break in sight" says);
5. one state line naming the mode where it matters, the phase and the cycle position (none while a break runs);
6. the session's controls.

The notes and the full subtask checklist SHALL be behind one "Notes and subtasks" disclosure under the controls, closed by default, its state remembered on the device only. There SHALL be no task list, no card around the timer and no printed shortcut line on screen (unless the user's "Show shortcut hints" preference is on). It reads local rows only, works offline, and follows changes to the task from other devices as they sync. No op is written for showing it.

#### Scenario: Open from a task
- **WHEN** the user opens the menu of the task "Write the report" in its panel and picks "Focus on this task"
- **THEN** `/focus/<its id>` opens showing that task's project and title, its next open subtask, and the timer ready and not running, with the notes behind "Notes and subtasks"

#### Scenario: Notes edited elsewhere
- **WHEN** the Focus screen shows a task with "Notes and subtasks" open, and another device edits its notes, which sync
- **THEN** the notes on the Focus screen change without a reload and the timer keeps running

#### Scenario: Task completed elsewhere
- **WHEN** the shown task is completed or moved to the Trash on another device while a session runs
- **THEN** the session ends as if the task had been completed here, the done state names the task, and the next task of the focus list is offered

#### Scenario: Offline
- **WHEN** the device has no network connection
- **THEN** the Focus screen opens, a session starts, runs and finishes, and nothing is lost

#### Scenario: Tick the next subtask
- **WHEN** the stage shows the next subtask "Collect the merged PRs" and the user ticks it
- **THEN** the subtask is completed with Undo, the stage shows the following open subtask, and the timer keeps running

#### Scenario: Disclosure remembered
- **WHEN** the user opens "Notes and subtasks", leaves Focus and opens it again on another task on the same device
- **THEN** the disclosure is open

#### Scenario: Another workspace
- **WHEN** a session runs on a task of the workspace "Home" and the user switches to the workspace "Work"
- **THEN** the session and its time entry run on, the Focus screen still shows that task, and completing the task ends the session
