## MODIFIED Requirements

### Requirement: Calendar changes come back to the task
For the events it wrote, the server SHALL read changes from the target calendar every 5 minutes and about 20 seconds after the user's own task changes, using `sync-collection` with a sync token where the server supports it and an ETag listing otherwise. A new start, end or all-day state SHALL become the task's due (a timed event's length its estimate); a new title SHALL become the task's title; a deleted event SHALL leave the task without a due date and SHALL never delete or complete it. An event SHALL count as deleted only when a complete answer from the calendar that holds it shows it gone: an answer the calendar server cuts short (a `507` among its responses) SHALL be continued from the sync token it gives, or else the server SHALL read back the events it wrote by `calendar-multiget`. The appointments shown in Day and Week SHALL never be replaced by a list cut short: the window is read in smaller pieces, and a piece that stays cut SHALL end the cycle with `too_large`. Every change SHALL be an op applied through the op log with device `calsync:<connection-id>`, so devices converge on it with their next sync like with any other device's edit. Events the server did not write SHALL never change and SHALL never become tasks. No answer the server reads SHALL exceed 4 MB: when the listing of changes would, the server SHALL read back only the events it wrote, by `calendar-multiget` in batches of at most 50, treat an event the calendar no longer has as deleted and a new ETag as a change, and continue from the calendar's current sync token; changed events SHALL be read back in batches of at most 50, a batch whose answer is over 4 MB halved until it fits. Apart from that piece, only a single event over 4 MB SHALL stop the cycle with `too_large`.

#### Scenario: Event moved
- **WHEN** the user drags the event of a task from 09:00 to 14:00 the next day in their calendar app
- **THEN** after the next cycle the task is due the next day at 14:00, its history names calendar sync, and the user's devices show it after syncing

#### Scenario: Event made longer
- **WHEN** the user stretches a 30-minute event to 90 minutes
- **THEN** the task's estimate becomes 90 minutes

#### Scenario: Event deleted
- **WHEN** the user deletes the event of a task in the calendar
- **THEN** the task stays open without a due date and no event is written for it again

#### Scenario: A server without sync tokens
- **WHEN** the calendar server supports no `sync-collection`
- **THEN** changes are found from the ETag listing with the same results

#### Scenario: A calendar too large to list at once
- **WHEN** the target calendar holds so many events that listing them takes more than 4 MB, and the user moved one task's event and deleted another's
- **THEN** the cycle completes without `too_large`, the first task follows its event, the second stays open without a due date, and no answer read was over 4 MB

#### Scenario: An answer cut short
- **WHEN** the calendar server lists only some of the calendar's events and says so with a `507`, with or without a sync token to continue from
- **THEN** the tasks of the events it left out keep their dates, and an event moved or deleted past the cut still changes its task

### Requirement: A calendar per project
A connection SHALL offer to write to one calendar (the default) or to a calendar per project: the person matches projects to the account's writable calendars, and a task's event SHALL be written to the calendar of its nearest matched project (the project or one of its ancestors) or, without one, to the connection's target calendar. Moving a task to a project with another calendar SHALL move its event there, and so SHALL matching its project to another calendar or going back to one calendar: the tasks SHALL keep their dates, and no event OpenTodo wrote SHALL stay in the calendar it left, also in one no project is matched to any more. When the calendar it left can no longer be written, the event SHALL stay there and be forgotten, and the connection SHALL go on syncing. An event moved in the calendar app to another calendar SHALL be read like an event deleted from its calendar. OpenTodo SHALL never create calendars.

#### Scenario: Three projects, one connection
- **WHEN** a person matches Work, Home and Trip to the calendars of the same names in one Google connection
- **THEN** each project's dated tasks are written to its own calendar and other tasks to the target calendar

#### Scenario: Moving a task between projects
- **WHEN** a task with an event in Work's calendar is moved to Home
- **THEN** the next cycle deletes the event from Work's calendar and writes it to Home's

#### Scenario: Giving a project another calendar
- **WHEN** Home, with dated tasks, is matched to another calendar, or the connection goes back to one calendar
- **THEN** the next cycle writes each event once in the calendar its task now goes to and removes it from the old one, the tasks keep their dates, and deleting a moved event there still removes its task's date

#### Scenario: The old calendar can no longer be written
- **WHEN** a project's calendar becomes read-only, and the project is then matched to another calendar or the connection goes back to one calendar
- **THEN** the tasks' events are written in the calendar they now go to, the old events stay where they are, and the connection keeps syncing
