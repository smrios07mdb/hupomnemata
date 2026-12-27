## MODIFIED Requirements

### Requirement: A calendar per project
A connection SHALL offer to write to one calendar (the default) or to a calendar per project: the person matches projects to the account's writable calendars, and a task's event SHALL be written to the calendar of its nearest matched project (the project or one of its ancestors) or, without one, to the connection's target calendar. Moving a task to a project with another calendar SHALL move its event there, and so SHALL matching its project to another calendar or going back to one calendar: the tasks SHALL keep their dates, and no event OpenTodo wrote SHALL stay in the calendar it left, also in one no project is matched to any more. A delete refused in the calendar it left SHALL NOT stop the connection, and SHALL NOT by itself make the server forget the event, since a password that can only read is refused the same way. For a task that still gets an event, the server SHALL keep its record of the old one until the new event is written, and then leave the old event where it is. For a task that gets none, the server SHALL try the delete again at later checks, and forget the event once the account accepts a write in another calendar and none in that one, or once discovery marks that calendar read-only while another can be written. An event moved in the calendar app to another calendar SHALL be read like an event deleted from its calendar. OpenTodo SHALL never create calendars.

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

#### Scenario: A password that can only read while a project changes calendar
- **WHEN** the account refuses every write, a project is matched to another calendar, and a password that can write is entered later
- **THEN** each open task's event exists once, in the calendar the task now goes to, and no event OpenTodo wrote stays in the old one
