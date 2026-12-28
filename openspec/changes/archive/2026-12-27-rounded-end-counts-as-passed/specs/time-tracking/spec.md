## MODIFIED Requirements

### Requirement: Editing an entry's times
When an entry is edited, a time the user did not change SHALL keep its stored value, seconds included. An entry whose times were edited across midnight SHALL be shorter than 24 hours.

In a finished entry that crosses midnight, a changed start alone SHALL be the latest such clock time not after the end, and a changed end alone the first such time from the start on. An end no more than five minutes after now counts as passed, and SHALL NOT move alone to a time more than five minutes after now: the edit is refused as an end before the start. When both change, they SHALL be on the day the entry began, unless both are after midnight (before 06:00, or a start not after the old end); the end SHALL be the first such time from the start on.

A running entry SHALL count as ending now: a changed start alone SHALL be the latest such clock time not in the future. When both times are typed on a timer that began on an earlier day, they SHALL be on the day the entry began, unless both are after midnight, the start is not after now, and either the end is not after now or both are before 06:00. When the start is on an earlier day than now, a typed end SHALL be the first such time from the start on.

An entry that already lasts 24 hours or more SHALL keep a changed start on the day it began.

#### Scenario: Only the note
- **WHEN** an entry ran from 09:00:50 to 09:02:10 and the user edits its note
- **THEN** only the note changes

#### Scenario: Past midnight
- **WHEN** an entry runs from 22:00 to 00:30 and the user changes its end to 23:45
- **THEN** it ends at 23:45 on the evening it started and lasts 1 h 45 m

#### Scenario: End moved on a long way
- **WHEN** an entry runs from 22:00 to 00:30 and the user changes its end to 14:00
- **THEN** it ends at 14:00 on the day after it began and lasts 16 h

#### Scenario: End moved to a time still to come
- **WHEN** an entry ran from 22:00 to 00:30 and at 10:00 that morning the user changes its end to 21:50
- **THEN** the edit is refused because the end is before the start, and the entry keeps its times

#### Scenario: Start moved back a long way
- **WHEN** an entry runs from 22:00 to 00:30 and the user changes its start to 09:00
- **THEN** it starts at 09:00 on the day it began and lasts 15 h 30 m

#### Scenario: Both times moved to the morning
- **WHEN** an entry runs from 22:00 to 00:30 and the user changes its start to 09:00 and its end to 10:00
- **THEN** it runs from 09:00 to 10:00 on the day it began

#### Scenario: Both times after midnight
- **WHEN** an entry runs from 22:00 to 00:30 and the user changes its start to 00:45 and its end to 01:30
- **THEN** it runs from 00:45 to 01:30 on the day after it began

#### Scenario: Running past midnight
- **WHEN** a timer started at 23:50 is still running at 00:40 and the user changes its start to 00:05
- **THEN** it starts at 00:05 today and has run 35 minutes

#### Scenario: Stopping a running entry by hand
- **WHEN** a timer started at 23:50 is still running at 00:40 and the user types an end of 00:30
- **THEN** it ends at 00:30 today and lasts 40 minutes

#### Scenario: Correcting a timer left running overnight
- **WHEN** a timer started yesterday at 14:00 is still running at 10:00 and the user types a start of 09:00 and an end of 15:00
- **THEN** it runs from 09:00 to 15:00 on the day it started

#### Scenario: Correcting a timer to a time of night still to come
- **WHEN** a timer started yesterday at 05:30 is still running at 00:40 and the user types a start of 04:30 and an end of 05:15
- **THEN** it runs from 04:30 to 05:15 on the day it started

#### Scenario: Timer left on until the next day
- **WHEN** an entry runs from 09:00 to 11:00 the next day and the user changes its end to 17:30
- **THEN** it ends at 17:30 on the day it started and lasts 8 h 30 m
