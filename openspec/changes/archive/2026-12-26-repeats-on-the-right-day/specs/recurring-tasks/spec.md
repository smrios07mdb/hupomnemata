## ADDED Requirements

### Requirement: Server completions count from the user's day
Wherever the server completes, skips, splits or lists occurrences of a recurring task (REST, the assistant tools, CalDAV, public links and task pages), "today" SHALL be the user's logical today: the time zone their devices last reported, with their day start. For a public link or a task page it SHALL be the day of the person who made it. An IANA time zone named in the call SHALL replace the reported one. While no device has reported a time zone, REST, CalDAV and links SHALL use the server's local date and the assistant tools UTC. The result SHALL be the one a device of the user would write at that moment, so both converge.

#### Scenario: Evening west of the server
- **WHEN** a task with `every day` due 12 October is completed through the API, an assistant or a calendar app at 20:00 on 13 October in New York, when the server's date is already 14 October
- **THEN** its due date becomes 13 October, as when it is completed in the app

#### Scenario: Completion-relative rule
- **WHEN** a task with `every 3 days after completion` is completed by an assistant at that moment
- **THEN** its due date becomes 16 October

### Requirement: Completing the current occurrence through its route
`POST /api/v1/tasks/{id}/occurrences/{date}/complete` on the current occurrence SHALL, in the same batch that moves the series, reopen the completed subtasks of a recurring checklist and pass a rotating chore to the next person, as completing the series does; the record SHALL keep who held the occurrence. On a later occurrence, and when skipping, neither SHALL change.

#### Scenario: Checklist through the route
- **WHEN** a script completes the current occurrence of "Weekly review", which reopens its subtasks, and both subtasks are ticked
- **THEN** the review moves to next week and both subtasks are open again
