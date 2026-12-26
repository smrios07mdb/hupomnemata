# hupo-menubar Specification

## Purpose
The Hupomnemata macOS menu bar app as a client of the OpenTodo REST API: sign-in with an API token, the Today list, check-off, the scratchpad, focus sessions and site block groups.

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
The menu bar SHALL read `GET /api/v1/tasks` and `GET /api/v1/projects` and SHALL list the tasks the web app's Today lists: open, not deleted, due or deadline on or before the logical today, or a start date (not Someday) on or before it, except that a start on the logical today with a `start_time` later than the Mac's local time SHALL wait until that time; tasks of archived projects, graduated habits and tasks assigned to someone else left out. The logical today SHALL be the Mac's local date shifted by `user_prefs.day_start`; a zoned due SHALL be read in the Mac's zone. The Earlier group SHALL hold tasks due before today or whose deadline passed and that are not due today, and SHALL come first. Rows SHALL be ordered by due date and time, then priority, then position, as the web app orders Today. Tasks with `habit: true` SHALL not be listed or counted. The tray title SHALL be the number of open rows. One shared test vector SHALL pass against both this rule and the web app's functions. Offline, the last list read is shown with an "Offline" line; the server's list wins at the next read.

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

#### Scenario: A timed start waits
- **WHEN** a task with no due date starts today at 15:00 and it is 10:00
- **THEN** it is not a row, and it is a row at a read from 15:00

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

### Requirement: Open Hupomnemata
The footer SHALL offer Open Hupomnemata, which opens the signed-in server's URL in the default browser.

#### Scenario: Open the server
- **WHEN** the user presses Open Hupomnemata
- **THEN** the default browser opens the server URL the menu bar is signed in to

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

### Requirement: Blocked tabs land on the server
The shell SHALL send a blocked tab to `https://hupomnemata.fly.dev/hupo/blocked.html` with the reason as its hash, and SHALL never block a page under `https://hupomnemata.fly.dev/`. The old dashboard's pages SHALL no longer be exempt. The shell SHALL read and block in every running process of a supported browser that has windows, each on its own: a second process with the same bundle id (a headless instance or a second profile) SHALL NOT stop blocking in the user's windows, a write SHALL go to the process its window was read from, and a process that ends between read and write SHALL be skipped without launching anything.

#### Scenario: Old dashboard
- **WHEN** a group blocks `github.io` during a focus
- **THEN** `https://smrios07mdb.github.io/dashboard/` is blocked like any other page of it

#### Scenario: A second process of the browser
- **WHEN** a headless Chrome or a Chrome with another profile runs beside the user's, and the user opens a blocked site
- **THEN** the user's window goes to the blocked page within 10 s, and so does a blocked tab in the second process's windows

### Requirement: Breathing length set from the popover
The menu bar SHALL keep one breathing session length per Mac, a whole number of minutes from 1 to 60; a stored value that is anything else SHALL read as 5 without changing the other meditation settings. A stepper SHALL change it by 1 minute in the reminder panel (heads-up and due), in a `Breathe` row under the focus header, and in Settings › Meditation, and every place SHALL show the same stored value. The stepper SHALL be a group named Breathing length with the buttons Shorter breathing session, disabled at 1, and Longer breathing session, disabled at 60. Each step SHALL be saved at once and sent to the shell, so the next session runs for that length; a session already running SHALL keep its end, and a reminder that is showing SHALL stay. The `Breathe` row SHALL show only while signed in with no reminder showing and no breathing session running, and its Start breathing button SHALL start a session as ⌥⇧M does.

#### Scenario: Step in the reminder panel
- **WHEN** a reminder is at its heads-up or due with a 5-minute length and the user presses Longer breathing session
- **THEN** the reminder stays, its text reads 6 minutes at once, and Start runs a 6-minute session

#### Scenario: Breathe row
- **WHEN** the user is signed in, no reminder shows and no breathing session runs
- **THEN** the row under the focus header shows the length, its stepper and Start breathing, which starts a session of that length

#### Scenario: Breathe row hidden
- **WHEN** a breathing session runs, a reminder shows, or the user is signed out
- **THEN** the `Breathe` row is not shown

#### Scenario: Same number in Settings
- **WHEN** the length is stepped in the popover, with Settings open or closed, and another meditation setting is then changed in Settings
- **THEN** Settings shows the stepped length and saving the other setting keeps it

#### Scenario: Bounds
- **WHEN** the length is 1 or 60
- **THEN** Shorter breathing session is disabled at 1 and Longer breathing session at 60

#### Scenario: Fast clicks
- **WHEN** the user steps twice before the shell has answered the first step
- **THEN** the length changes by 2 minutes

#### Scenario: Invalid stored length
- **WHEN** the stored length is 0, 61, 4.5 or text
- **THEN** the length is 5 and the other stored settings are kept

#### Scenario: Running session
- **WHEN** the length changes while a breathing session runs
- **THEN** that session ends when it was going to

### Requirement: Breathing overlay drawn as a bloom
While a breathing session runs, the overlay on every display SHALL draw one bloom, hidden from assistive technology: a glow, an outer layer of eight petals at 0° to 315° in 45° steps, an inner layer of eight petals turned by a further 22.5°, and a bright core. The bloom SHALL open on the breath in and fold on the breath out, on a 10-second cycle that is fully open at 4 seconds. Every animation of the bloom SHALL take the same delay, computed from the session's start, so all displays breathe together. The words, the time left and Esc SHALL work as they do without the bloom.

#### Scenario: Session running
- **WHEN** a breathing session runs
- **THEN** each display shows one bloom with 16 petals, 8 in each layer, one glow and one core, with the words and the time left

#### Scenario: Displays in step
- **WHEN** the overlay windows of one session load at different moments
- **THEN** every bloom is at the same point of the cycle, fully open 4 seconds into it and folded at its end

#### Scenario: Reduced motion
- **WHEN** the system asks for reduced motion
- **THEN** the bloom stays open and still, and the words stay on Breathe in

#### Scenario: No session
- **WHEN** no breathing session runs
- **THEN** the overlay draws no bloom

### Requirement: Time left legible over bright screens
While a breathing session runs, the time left SHALL keep a contrast of at least 4.5:1 against what is behind it, in light and dark, including a white desktop behind the overlay.

#### Scenario: Dark over a white desktop
- **WHEN** a breathing session runs in dark with a white desktop behind the overlay
- **THEN** the time left has a contrast of at least 4.5:1

### Requirement: Stretching videos from the popover
While signed in, the popover SHALL show a `Stretch` row under the `Breathe` row's place, whether or not that row shows. Its button SHALL open and close the list of videos, each with its name and, when known, its length in minutes. One click on a video SHALL open `https://www.youtube.com/watch?v=<id>` in the default browser, hide the popover and close the list. The shell SHALL build that address itself and SHALL refuse an id that is not 11 characters of `A-Z a-z 0-9 _ -`. The popover's content security policy SHALL NOT change and the app SHALL NOT play or fetch any video itself. The list SHALL be kept per Mac and SHALL work offline; the videos themselves need a connection. It SHALL start with six follow-along videos, two each of about 5, 10 and 20 minutes.

#### Scenario: Open a video
- **WHEN** the user opens the Stretch list and clicks a video
- **THEN** the default browser opens that video on YouTube and the popover hides

#### Scenario: A bad id
- **WHEN** `stretch_open` is called with anything but an 11-character video id, such as a full link
- **THEN** nothing is opened and Spotify is not asked

#### Scenario: Empty list
- **WHEN** every video has been removed
- **THEN** the list says to add one in Settings, also after a restart

### Requirement: Stretching pauses Spotify
Opening a stretching video SHALL pause Spotify with one pause, never a play or a toggle, and SHALL NOT launch a closed Spotify. The app SHALL NOT start the music again because of the video; a breathing session that had paused Spotify SHALL NOT play it again at its end. Starting or resuming a focus keeps its own "play on focus" rule.

#### Scenario: Music playing
- **WHEN** Spotify is playing and the user clicks a video
- **THEN** Spotify is paused once and stays paused

#### Scenario: Spotify closed or not installed
- **WHEN** Spotify is closed or not installed and the user clicks a video
- **THEN** the video opens and Spotify is not launched

#### Scenario: During a breathing session that paused the music
- **WHEN** a video is opened and the breathing session then ends
- **THEN** Spotify stays paused

### Requirement: Stretching videos edited in Settings
Settings › Stretch SHALL add a video from a pasted link and a video name, with an optional length of 1 to 600 whole minutes; move a video up or down; and remove one, with Undo. A link SHALL be accepted only when it is `https`, its host is `youtube.com`, `www.youtube.com`, `m.youtube.com` or `youtu.be`, it has no user name or port, and it names one video. A refused entry SHALL say how to fix it and SHALL NOT change the list. A video already in the list SHALL NOT be added twice.

#### Scenario: Add a video
- **WHEN** the user pastes `https://youtu.be/<id>`, types a name and presses Add
- **THEN** the video is last in the list, in Settings and in the popover

#### Scenario: Look-alike or unsafe link
- **WHEN** the user pastes a link such as `http://youtube.com/watch?v=<id>`, `https://youtube.com.example.com/watch?v=<id>`, `https://youtube.com@example.com/watch?v=<id>` or `https://notyoutube.com/watch?v=<id>`
- **THEN** nothing is added and the field says to paste a `youtube.com` or `youtu.be` video link

#### Scenario: Reorder and remove
- **WHEN** the user moves a video up, removes another and presses Undo
- **THEN** the popover lists the videos in the new order, with the removed one back in its place
