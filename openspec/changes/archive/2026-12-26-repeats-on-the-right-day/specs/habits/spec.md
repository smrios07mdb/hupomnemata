## MODIFIED Requirements

### Requirement: Checking in an overdue habit
When a habit without a target or an amount is overdue and the logical today is one of its scheduled days, its check-in (the row's button, the Today strip, the habit's page and a reminder's Done) SHALL record today as done or tiny, leave the scheduled days it skipped over without a record so they read as missed, and move the habit to its next scheduled day after today, with one Undo that takes back both. On a day the habit is not scheduled, the check-in SHALL complete its late occurrence as before. Logging today through `log_habit`, its route or a routine (done, tiny or skipped) and reaching the day's amount SHALL do the same. On the last day of its rule the habit SHALL complete, due on today. For a habit with a target, logging today SHALL write today's record and leave the series where it stands. Past days SHALL stay editable from the thread and the month grid. The writes SHALL be ordinary field operations that work offline and converge as any edit.

#### Scenario: Overdue daily habit
- **WHEN** Read, every day, is due Monday 5 October and the user checks it in on Wednesday 14 October
- **THEN** 14 October reads done, 5 to 13 October read missed, Read is due 15 October, and one Undo makes it due 5 October again with no record for the 14th

#### Scenario: Not a scheduled day
- **WHEN** Gym, every Monday, is due Monday 12 October and the user checks it in on Wednesday 14 October
- **THEN** 12 October reads done and Gym is due 19 October

#### Scenario: One day late
- **WHEN** Read, every day at 21:00 with a reminder at that time, is due 13 October and the user checks it in on the morning of 14 October
- **THEN** 14 October reads done, Read is due 15 October, and no reminder fires on the evening of the 14th

#### Scenario: Logged by an assistant
- **WHEN** Read, every day, is due 5 October and an assistant calls `log_habit` with `state: "done"` on 14 October
- **THEN** 14 October reads done, 5 October has no record, and Read is due 15 October

#### Scenario: An amount reached
- **WHEN** Water, 8 glasses every day, is due 10 October and its amount reaches 8 on 14 October
- **THEN** 14 October reads done and Water is due 15 October
