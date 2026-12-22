## MODIFIED Requirements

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
