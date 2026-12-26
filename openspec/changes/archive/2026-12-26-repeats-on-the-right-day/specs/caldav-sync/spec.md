## ADDED Requirements

### Requirement: Repeat end dates in UTC
An inbound `RRULE` whose `UNTIL` is a UTC DATE-TIME, on a task whose due time is fixed to a time zone, SHALL end the rule on the date of the last occurrence time at or before that moment in the task's zone. An `UNTIL` that is a date, or on a floating or all-day task, SHALL keep its calendar date.

#### Scenario: End of the year in New York
- **WHEN** a client sends a daily task due 09:00 in America/New_York with `UNTIL=20270101T045959Z`, the end of 31 December there
- **THEN** its rule is `every day until 2026-12-31`
