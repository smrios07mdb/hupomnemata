# hupo-menubar Specification

## Purpose
The Hupomnemata macOS menu bar app as a client of the OpenTodo REST API: sign-in with an API token, the Today list, check-off and the scratchpad.

## Requirements

### Requirement: Token sign-in
The menu bar SHALL sign in with a server URL and a pasted API token. It SHALL accept only `https://hupomnemata.fly.dev` and `http://127.0.0.1` or `http://localhost` on any port, and SHALL send no request to any other server. Its requests SHALL leave from the app's Rust side and carry no cookies. It SHALL check the token with `GET /api/v1/me` and accept it only when `auth.scope` is `full` or `app`. It SHALL keep the token in the macOS Keychain (service `net.mdblabs.hupomnemata.menubar`, account `api-token`) and never in web storage. Any 401 from the server SHALL clear the stored token and show the sign-in screen with "Token no longer valid". Signing out SHALL delete the Keychain item. Offline, sign-in cannot complete and the screen says the server could not be reached; nothing is stored.

#### Scenario: Full token accepted
- **WHEN** the user enters `https://hupomnemata.fly.dev` and a full token and presses Sign in
- **THEN** the Keychain holds the token and the popover shows Today

#### Scenario: Read token refused
- **WHEN** the pasted token has the `read` scope
- **THEN** sign-in shows "This token is read-only" and nothing is stored

#### Scenario: Server outside the allowlist
- **WHEN** the user enters any other server, such as `https://example.com`
- **THEN** sign-in shows "This server is not allowed" and no request is sent

#### Scenario: Revoked token
- **WHEN** a request answers 401
- **THEN** the Keychain item is removed and the sign-in screen shows "Token no longer valid"

#### Scenario: Sign out
- **WHEN** the user presses Sign out
- **THEN** the Keychain item is gone and the sign-in screen is shown

### Requirement: Today list as the web app computes it
The menu bar SHALL read `GET /api/v1/tasks` and `GET /api/v1/projects` and SHALL list the tasks the web app's Today lists: open, not deleted, due or deadline on or before the logical today, or a start date (not Someday) on or before it; tasks of archived projects, graduated habits and tasks assigned to someone else left out. The logical today SHALL be the Mac's local date shifted by `user_prefs.day_start`; a zoned due SHALL be read in the Mac's zone. The Earlier group SHALL hold tasks due before today or whose deadline passed and that are not due today, and SHALL come first. Rows SHALL be ordered by due date and time, then priority, then position, as the web app orders Today. Tasks with `habit: true` SHALL not be listed or counted. The tray title SHALL be the number of open rows. One shared test vector SHALL pass against both this rule and the web app's functions. Offline, the last list read is shown with an "Offline" line; the server's list wins at the next read.

#### Scenario: Membership by due, deadline and start
- **WHEN** tasks are due today, have only a deadline today, or only a start date yesterday
- **THEN** each is a row

#### Scenario: Earlier group
- **WHEN** a task was due yesterday
- **THEN** it is listed under Earlier, above today's rows

#### Scenario: Habit left out
- **WHEN** a habit is due today
- **THEN** it is not a row and the tray count does not include it

#### Scenario: Day start
- **WHEN** `day_start` is 04:00 and it is 03:30 on the Mac
- **THEN** Today is the previous calendar day's list

#### Scenario: Offline
- **WHEN** the server cannot be reached
- **THEN** the last list read is shown with an "Offline" line

### Requirement: Check-off with undo
Ticking a row SHALL send `PATCH /api/v1/tasks/{id}` with `completed_at` set to now and offer Undo for 5 s; Undo SHALL send `completed_at: null`. When the account does not keep open subtasks (`/me.keep_open_subtasks` false), the task's open subtasks SHALL be completed with it and reopened by Undo. A recurring task SHALL complete the same way with no Undo. A failed write SHALL put the row back and show an error toast. Nothing is queued offline; the server's state wins at the next read.

#### Scenario: Plain task
- **WHEN** the user ticks a task and presses Undo within 5 s
- **THEN** the server has `completed_at` set, then `null`, and the tray count drops by one and comes back

#### Scenario: Recurring task
- **WHEN** the user ticks a task that repeats every day
- **THEN** its due date moves to the next day and no Undo is offered

#### Scenario: Open subtasks
- **WHEN** the user ticks a parent with one open subtask and the account does not keep open subtasks
- **THEN** both are completed, and Undo reopens both

#### Scenario: Write fails
- **WHEN** the PATCH fails
- **THEN** the row shows open again and an error toast appears

### Requirement: Scratchpad sends one task per line
Each non-empty scratchpad line SHALL be read with `POST /api/v1/quick-add/parse` (with the logical today and the wall time) and created with `POST /api/v1/tasks` carrying the parsed fields. A line without a project SHALL go to the Inbox. Labels SHALL become `label_ids` (missing labels created first), reminders, links and spent time SHALL be created after the task. Every create SHALL carry an `Idempotency-Key`; each line's key SHALL be made when Send is pressed and saved with the draft. A line SHALL leave the draft only after its create answered 200 or 201. The draft and its keys survive a quit; offline, the lines stay and a later Send retries them with the same keys.

#### Scenario: Three lines
- **WHEN** the user sends three lines
- **THEN** three tasks exist in the Inbox and the draft is empty

#### Scenario: Parsed fields
- **WHEN** a line reads `call dentist tomorrow 3pm p1 +30m`
- **THEN** the task is due tomorrow at 15:00 with priority 1 and a 30-minute estimate

#### Scenario: Retry after a failure
- **WHEN** a create answers 500 and the user presses Send again
- **THEN** the same keys are sent and no task is created twice

#### Scenario: Quit between lines
- **WHEN** the app quits after the first of three lines was created
- **THEN** the other two lines and their keys are in the draft at the next start

### Requirement: Session ledger kept for later
The menu bar SHALL NOT write focus or breathing sessions to the server and SHALL NOT delete any row of the shell's session ledger, on sign-out or otherwise.

#### Scenario: Sign out keeps the ledger
- **WHEN** the user signs out with rows in the ledger
- **THEN** the ledger has the same rows

### Requirement: Open Hupomnemata
The footer SHALL offer Open Hupomnemata, which opens the signed-in server's URL in the default browser.

#### Scenario: Open the server
- **WHEN** the user presses Open Hupomnemata
- **THEN** the default browser opens the server URL the menu bar is signed in to
