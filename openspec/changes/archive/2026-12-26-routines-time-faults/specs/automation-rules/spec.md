## MODIFIED Requirements

### Requirement: Time triggers
The server SHALL fire `due.reached` at a task's due time (09:00 in the user's time zone for a date-only due; a zoned due at its instant), `overdue` at the user's day start on the day after the due date, and `schedule` at the rule's time on its weekdays, or on its days of the month, in the user's time zone, each against a per-rule watermark kept on the server so that a restart, a slow pass or a missed minute fires each occurrence exactly once and never again. The user's time zone SHALL be the offset the user's devices last reported, UTC until then. When that offset moves forward, the times the clock jumped over SHALL count as reached; when it moves back, a time already fired SHALL not fire again. A scheduled rule SHALL act on every open, live task matching its condition at that moment, at most 500 per firing; more SHALL be recorded as a partial run and the rest left for the next firing. A day of the month past the end of a month SHALL not fire in that month, `last` SHALL fire on the month's last day, and a schedule SHALL fire at most once a day. A due or overdue trigger whose task is completed, deleted or re-dated before the time SHALL not fire for the old date.

#### Scenario: Sunday evening sweep
- **WHEN** a rule is scheduled on Sunday at 18:00 with the condition "overdue" and the actions "due tomorrow", and at 18:00 on Sunday in the user's zone eleven open tasks are overdue
- **THEN** all eleven get Monday's date in one run and each task's history shows the rule

#### Scenario: Server down at the time
- **WHEN** the server is stopped from 17:50 to 18:20 on that Sunday
- **THEN** the rule fires once on the next pass after 18:20, and not again at 18:00 on Monday

#### Scenario: Due date moved before the time
- **WHEN** a `due.reached` rule exists and a task due today at 15:00 is moved to Friday at 14:00
- **THEN** nothing fires at 15:00 today and the rule fires on Friday at 15:00

#### Scenario: Overdue once per due date
- **WHEN** an `overdue` rule "add label slipped" exists and a task due Monday is not done by Tuesday's day start, is moved to Wednesday, and is still not done by Thursday's day start
- **THEN** the rule fires on Tuesday and again on Thursday, once each, and never twice for the same due date

#### Scenario: Large sweep is partial
- **WHEN** a scheduled rule matches 700 tasks
- **THEN** 500 are changed in that firing, the run is marked partial with the count, and the remaining 200 are handled by the next firing if they still match

#### Scenario: First and last of the month
- **WHEN** a scheduled rule has `month_days: [1, "last"]` at 09:00 and runs through February 2027
- **THEN** it fires on 1 February and 28 February at 09:00 in the user's zone, once each

#### Scenario: A day the month lacks
- **WHEN** a scheduled rule has `month_days: [31]`
- **THEN** it fires on 31 March and 31 May and not in April

#### Scenario: The clock goes forward
- **WHEN** a rule is scheduled at 07:00, the clock went forward that night, and the user's first device reports the new offset at 07:10
- **THEN** the rule fires once, at the next pass

#### Scenario: The clock goes back
- **WHEN** a `due.reached` rule fired at 09:00 for a task due at 09:00, and the user's device then reports an offset one hour earlier
- **THEN** the rule does not fire again when it is 09:00 in the new offset

### Requirement: Idempotent runs
Every run SHALL be keyed by (rule, task, occurrence): the committed batch for an event trigger, the due's date and time for `due.reached` (its instant for a zoned due), the due date for `overdue`, the scheduled minute for `schedule`. A key SHALL be recorded before the run's batch is written and SHALL make any later attempt with the same key a no-op, so a replayed event, a retried pass or two passes overlapping never apply a rule twice.

#### Scenario: Replayed event
- **WHEN** the worker restarts after writing a run's batch but before marking its event processed
- **THEN** the event is seen again, the key is found and nothing is written a second time

### Requirement: Limits and pauses
An account SHALL run at most 60 rule runs per minute and 2,000 per day (UTC), counted when a run applies changes; a run refused by a limit SHALL be recorded as "skipped: limit" and is not retried. A rule that is refused by the per-minute limit three times within an hour SHALL be paused by the server with the reason "runaway" shown on the Rules page, and the user SHALL be notified in app once; the user turns it back on. Each run SHALL change at most 500 tasks. These bounds SHALL be fixed and documented. After the user resumes a pause of all their rules, time triggers SHALL go on from that moment: what came due during the pause does not fire.

#### Scenario: Runaway rule paused
- **WHEN** a rule fires on more than 60 tasks per minute for several minutes
- **THEN** after its third refusal within the hour the rule is shown paused with "Paused: it ran too often", one notification tells the user, and turning the switch back on resumes it

#### Scenario: Resume after a holiday
- **WHEN** the user pauses all rules for a week in which a daily rule had seven times and three tasks came due, and then resumes
- **THEN** nothing fires for that week, and the daily rule fires at its next time
