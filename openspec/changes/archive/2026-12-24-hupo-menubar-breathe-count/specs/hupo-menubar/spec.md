## MODIFIED Requirements

### Requirement: Session ledger drained to the server
The menu bar SHALL write each row of the shell's session ledger to the server and acknowledge it with `sessions_ack` only after every write for that row answered 2xx. It SHALL drain at sign-in or launch while signed in, on the shell's `sessions` event, when the popover is shown and every 5 minutes while signed in, one drain at a time, oldest row first. A focus row whose focus has a live segment with an id SHALL write no new entry; segments of it still running as the menu bar's own SHALL be closed at the row's end. A focus row without segments SHALL become one closed time entry from its start lasting its active time, with note `pomodoro · <outcome>` and `Idempotency-Key: hupo-te-focus-<startedAt>`. A bare focus row SHALL go to the task "Focus (no task)"; a row whose task answers 404 SHALL go there with note `pomodoro · <outcome> · was: <title>`. A meditation row SHALL become one closed entry on the habit "Breathe" with note `breathe · <outcome>` and key `hupo-te-meditation-<startedAt>`, and SHALL log the habit done for the logical day of the row's start (its local date in the Mac's time zone, or the day before while the time is before `user_prefs.day_start`, as last read); a 400 about the date SHALL be logged to the console and the row still acknowledged. "Breathe" SHALL be the open habit of that title that is not graduated, and one paused without an end date SHALL count as not graduated: its sessions SHALL log their days and the pause SHALL go on. Where no such habit exists one SHALL be created, due on the logical today. A 401 SHALL stop the drain and show sign-in; any other failure SHALL stop the drain and keep the row. Rows SHALL leave the ledger only by acknowledgement after their writes, or by `sessions_clear` when a different account signs in. Offline, rows stay in the ledger and a later trigger writes them with the same keys, so the server converges on one entry per row.

#### Scenario: Focus without segments
- **WHEN** the ledger holds a completed 25-minute focus on task T that has no live segments
- **THEN** T gains one closed 25-minute entry with note `pomodoro · completed` and the row is acknowledged

#### Scenario: Focus with segments
- **WHEN** the ledger holds a focus whose live segment has an id
- **THEN** no new entry is written, an open segment is closed at the row's end, and the row is acknowledged

#### Scenario: Bare focus
- **WHEN** the ledger holds a focus with no task
- **THEN** the entry is on "Focus (no task)", which has `start: "someday"` and is in neither Today nor the Inbox

#### Scenario: Deleted task
- **WHEN** the row's task answers 404
- **THEN** the entry is on "Focus (no task)" with note `pomodoro · <outcome> · was: <title>`

#### Scenario: Breathing
- **WHEN** the ledger holds a breathing session
- **THEN** "Breathe" gains one entry of its length and its day is logged done; a second session the same day adds a second entry and still one done day

#### Scenario: Breathing while the habit is paused
- **WHEN** "Breathe" is paused with no end date and the ledger holds a breathing session
- **THEN** the entry and the logged day are on that habit, no second "Breathe" is created and the habit stays paused

#### Scenario: Breathing after midnight
- **WHEN** `day_start` is 03:00 and a breathing session started at 00:30
- **THEN** the day logged done is the date before

#### Scenario: Retry after a failure or a quit
- **WHEN** a drain stops after the first of three rows because the server fails, or the app is killed mid-drain
- **THEN** only the first row is acknowledged, and the next drain sends its key again, which replays, and writes the other two: three entries in all

#### Scenario: Ack only after 2xx
- **WHEN** a write for a row answers 500
- **THEN** the row stays in the ledger

#### Scenario: Account change
- **WHEN** a different account signs in than the one that last drained
- **THEN** the ledger is cleared before any write

#### Scenario: Sign-out drains first
- **WHEN** the user ends a focus and signs out
- **THEN** its entry is written (5 s at most) before the token is cleared
