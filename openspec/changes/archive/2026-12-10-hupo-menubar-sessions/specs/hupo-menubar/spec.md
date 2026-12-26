## REMOVED Requirements

### Requirement: Session ledger kept for later
**Reason**: P7 writes sessions to the server; the ledger is drained.
**Migration**: replaced by "Session ledger drained to the server". Rows leave the ledger only by acknowledgement after their writes, or when a different account signs in.

## ADDED Requirements

### Requirement: Session ledger drained to the server
The menu bar SHALL write each row of the shell's session ledger to the server and acknowledge it with `sessions_ack` only after every write for that row answered 2xx. It SHALL drain at sign-in or launch while signed in, on the shell's `sessions` event, when the popover is shown and every 5 minutes while signed in, one drain at a time, oldest row first. A focus row whose focus has a live segment with an id SHALL write no new entry; segments of it still running as the menu bar's own SHALL be closed at the row's end. A focus row without segments SHALL become one closed time entry from its start lasting its active time, with note `pomodoro · <outcome>` and `Idempotency-Key: hupo-te-focus-<startedAt>`. A bare focus row SHALL go to the task "Focus (no task)"; a row whose task answers 404 SHALL go there with note `pomodoro · <outcome> · was: <title>`. A meditation row SHALL become one closed entry on the habit "Breathe" with note `breathe · <outcome>` and key `hupo-te-meditation-<startedAt>`, and SHALL log the habit done for the row's local start date in the Mac's time zone; a 400 about the date SHALL be logged to the console and the row still acknowledged. A 401 SHALL stop the drain and show sign-in; any other failure SHALL stop the drain and keep the row. Rows SHALL leave the ledger only by acknowledgement after their writes, or by `sessions_clear` when a different account signs in. Offline, rows stay in the ledger and a later trigger writes them with the same keys, so the server converges on one entry per row.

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

### Requirement: Live focus on the server
While a focus runs, the menu bar SHALL keep one running time entry for it on the server. At focus start and at each resume it SHALL call `POST /api/v1/time-entries {taskId}` with `Idempotency-Key: hupo-tl-<focusStartedAt>-<n>` (n = 1 for the start, then 2, 3, …), each entry a segment. A pause SHALL close its own segment with `PATCH /api/v1/time-entries/{id} {endedAt}`; the focus end SHALL close it at the earlier of now and the planned end. Before a start it SHALL read `GET /api/v1/time-entries/running`; when another entry runs, the start goes ahead (the server closes the other at the new start) and a toast SHALL read `Stopped the timer on <taskTitle>`. Before a close it SHALL read `/running` and patch only while its own segment is running. It SHALL never call `POST /api/v1/time-entries/stop`. The live state SHALL be kept in `localStorage` before each request; a failed close SHALL be retried with its original time before any later request; a failed start is not retried. At launch, a stored focus that is not the shell's current focus SHALL have its running segment closed at the earlier of now and its planned end. A bare focus SHALL use "Focus (no task)". Breathing has no live entry.

#### Scenario: Start shows as running
- **WHEN** the user starts a focus on task T
- **THEN** `/running` answers an entry on T with `endedAt` null

#### Scenario: Pause closes only its own segment
- **WHEN** the user pauses the focus
- **THEN** that segment is closed and `/running` answers `entry: null`

#### Scenario: Resume adds a segment
- **WHEN** the user resumes and the focus completes
- **THEN** T has two entries that do not overlap

#### Scenario: Timer started elsewhere before the focus
- **WHEN** an entry on task U runs and the user starts a focus on T
- **THEN** U's entry ends at the focus start and a toast reads `Stopped the timer on U`

#### Scenario: Timer started elsewhere during the focus
- **WHEN** another device starts an entry during the focus
- **THEN** that entry is still running after the focus ends and T gains no further entry

#### Scenario: Failed close retried
- **WHEN** the pause's close fails
- **THEN** it is sent again with the same `endedAt` before the next request

#### Scenario: Crash recovery
- **WHEN** the app is killed during a focus and relaunched
- **THEN** the orphan segment is closed at about the relaunch time, never after its planned end

### Requirement: Pomodoro lengths from the account
The pomodoro's focus, short break, long break and long-break-after numbers SHALL come from the account's `user_prefs` (read at sign-in, then at most daily), with the web app's defaults for 0 or missing values, clamped into the shell's ranges (short 1–60, long 1–90 minutes), and SHALL be sent to the shell whenever they change. The compact tray timer stays a per-Mac setting. Settings › Focus SHALL show the four numbers read-only with the line `Set in Hupomnemata › Settings › Focus` and a button that opens the server's focus settings. Offline, the last numbers read stay in use.

#### Scenario: Clamped
- **WHEN** `user_prefs` holds 50, 10, 120 and 3
- **THEN** the shell gets 50, 10, 90 and 3, and Settings shows `90 min` for the long break

#### Scenario: Defaults
- **WHEN** the values are 0 or missing
- **THEN** the shell gets 25, 5, 15 and 4

#### Scenario: Read-only
- **WHEN** the user opens Settings › Focus
- **THEN** the four numbers have no steppers
