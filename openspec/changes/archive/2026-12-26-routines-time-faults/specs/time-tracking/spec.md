## ADDED Requirements

### Requirement: Editing an entry's times
When an entry is edited, a time the user did not change SHALL keep its stored value, seconds included. In an entry that crosses midnight a changed time SHALL be the one nearest to the old one, and an entry whose times were edited SHALL be shorter than 24 hours.

#### Scenario: Only the note
- **WHEN** an entry ran from 09:00:50 to 09:02:10 and the user edits its note
- **THEN** only the note changes

#### Scenario: Past midnight
- **WHEN** an entry runs from 22:00 to 00:30 and the user changes its end to 23:45
- **THEN** it ends at 23:45 on the evening it started and lasts 1 h 45 m

#### Scenario: Timer left on until the next day
- **WHEN** an entry runs from 09:00 to 11:00 the next day and the user changes its end to 17:30
- **THEN** it ends at 17:30 on the day it started and lasts 8 h 30 m
