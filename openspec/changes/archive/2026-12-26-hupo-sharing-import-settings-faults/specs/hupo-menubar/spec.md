## MODIFIED Requirements

### Requirement: Check-off with undo
Ticking a row SHALL send `PATCH /api/v1/tasks/{id}` with `completed_at` set to now and offer Undo for 5 s; Undo SHALL send `completed_at: null`. When the account does not keep open subtasks (`/me.keep_open_subtasks` false), the task's open subtasks SHALL be completed with it and reopened by Undo; that setting SHALL be read with each list, and a failure to read it alone SHALL keep the last one read. A recurring task SHALL complete the same way with no Undo. A failed write SHALL put the row back and show an error toast. Nothing is queued offline; the server's state wins at the next read.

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

#### Scenario: The setting changes on another device
- **WHEN** the user turns on keeping open subtasks in the web app while the menu bar runs, opens the popover and ticks a parent with an open subtask
- **THEN** only the parent is completed

### Requirement: Block groups from the server
The menu bar SHALL read the account's block groups from `GET /api/v1/block-groups` after sign-in, at launch when signed in, when the popover is shown, every 5 minutes and after each of its own writes, one read at a time, and SHALL send their rules to the shell's blocker. The blocker SHALL take every set the server's block group routes and its import accept: 50 groups, 200 sites a group, names of 80 characters. It SHALL cache each successful read with its account in `hup:mb:block-groups`, SHALL keep the blocker on the cached list when a read fails for any reason but a 401, and SHALL clear the cache on sign-out and on a sign-in as another account.

#### Scenario: Sign-in
- **WHEN** a member with one group signs in
- **THEN** the group is read, cached and its rules reach the blocker

#### Scenario: Server unreachable
- **WHEN** a read fails offline or with a 5xx answer
- **THEN** the blocker gets the cached list

#### Scenario: Token revoked
- **WHEN** a read answers 401
- **THEN** the menu bar signs out and every block is lifted

#### Scenario: Sign-out
- **WHEN** the member signs out
- **THEN** the cached list is removed and the blocker gets the disabled configuration

#### Scenario: A large or long-named group
- **WHEN** a group has 51 sites, or a name of 41 characters, or the account has 21 groups
- **THEN** the blocker takes the rules, and every later change of any group reaches it

### Requirement: Block groups edited in Settings
Settings › Blocking SHALL list each group with its rule summary, an enabled switch and an Edit button, and SHALL let the member add, edit and delete a group inline. A new group SHALL be created with one `Idempotency-Key` per form, reused when Save is pressed again. An edit SHALL send only the fields it changed, and Save with nothing changed SHALL close the form and send nothing. Delete SHALL ask inline, never with a browser dialog. A field the server refuses SHALL show the server's message by that field and save nothing. Every control SHALL have an accessible name, and no two fixed controls in Settings SHALL share one: the blocking form's day buttons and hours are Block on <day>, Block from and Block until, apart from the meditation section's <day>, From and To. A group's row SHALL count its sites as 0 sites, 1 site or N sites.

#### Scenario: Add a group
- **WHEN** the member fills the form and presses Save, the first answer is lost and they press Save again
- **THEN** both requests carry the same key and one group is created

#### Scenario: Invalid site
- **WHEN** the server refuses a line of Sites with 400 `invalid_input` naming `domains`
- **THEN** its message shows by Sites and the form stays open

#### Scenario: Delete
- **WHEN** the member presses Delete group, then Delete
- **THEN** the group is deleted after an inline "Delete <name>?"; Keep instead deletes nothing

#### Scenario: Unique names
- **WHEN** Settings shows the meditation section and a group open for editing with a schedule
- **THEN** no fixed control's accessible name appears twice, and the form's Monday button is named Block on Monday

#### Scenario: One site
- **WHEN** a group has one site
- **THEN** its row reads 1 site

#### Scenario: Save without a change
- **WHEN** the member opens a group with Edit and presses Save at once
- **THEN** the form closes, no request is sent and no error shows
