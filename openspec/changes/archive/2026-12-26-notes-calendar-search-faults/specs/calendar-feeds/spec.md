## MODIFIED Requirements

### Requirement: Occurrence window and expansion
From each fetched calendar the server SHALL keep the `VEVENT` occurrences that overlap the window from 30 days before to 365 days after the fetch day, expanding recurrence rules, additional dates, exceptions and overridden instances (each names its occurrence by day and time, also when the calendar writes it in another form than the event's start), and SHALL keep at most 5,000 occurrences per subscription, earliest first. A rule beyond the supported grammar SHALL yield its first occurrence only and be counted in the subscription's warnings.

#### Scenario: Weekly meeting with an exception
- **WHEN** a feed holds a Monday 10:00 to 11:00 event repeating weekly with one `EXDATE` and one moved occurrence (`RECURRENCE-ID`)
- **THEN** the stored occurrences skip the excluded Monday, show the moved one at its new time and keep every other Monday in the window

#### Scenario: Supported rule parts
- **WHEN** a rule uses `FREQ` daily, weekly, monthly or yearly with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` with ordinals, `BYMONTHDAY`, `BYMONTH`, `BYSETPOS` or `WKST`
- **THEN** every occurrence in the window is produced

#### Scenario: Unsupported rule
- **WHEN** an event's rule uses `BYHOUR`
- **THEN** only its first occurrence is kept and the subscription's status counts one unsupported rule

#### Scenario: Occurrence cap
- **WHEN** a calendar expands to more than 5,000 occurrences in the window
- **THEN** the earliest 5,000 are kept and the status says the calendar was truncated

#### Scenario: Cancelled day written in another form
- **WHEN** an all-day event repeats every Monday and the feed cancels 8 June with an `EXDATE` at midnight in Berlin time instead of a plain date
- **THEN** 8 June is not shown and every other Monday is
