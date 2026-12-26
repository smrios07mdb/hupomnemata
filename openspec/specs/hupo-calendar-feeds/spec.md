# hupo-calendar-feeds Specification

## Purpose

Hupomnemata's additions to calendar feeds (subscriptions to published calendars): how the fork reads what vendors publish beyond the standard.

## Requirements

### Requirement: Outlook cancelled meetings are hidden
A calendar feed event SHALL be treated as cancelled, like an event with `STATUS:CANCELLED`, when it is free (`TRANSP:TRANSPARENT`) and its summary, trimmed, starts with `Canceled:` or `Cancelled:` in any case. A busy event with that summary SHALL be kept. A cancelled override (`RECURRENCE-ID`) SHALL remove its instance of the series, without bringing back the series' original time. CalDAV calendar sync is not affected.

#### Scenario: Free Canceled event
- **WHEN** a feed holds a free event titled `Canceled: X`
- **THEN** the subscription stores no occurrence of it

#### Scenario: Other spelling and case
- **WHEN** a feed holds free events titled `Cancelled: X` and `canceled: x`
- **THEN** the subscription stores no occurrence of either

#### Scenario: Busy Canceled event stays
- **WHEN** a feed holds a busy (`TRANSP:OPAQUE`) event titled `Canceled: X`
- **THEN** its occurrence is stored

#### Scenario: Normal free event stays
- **WHEN** a feed holds a free event whose title does not start with the prefix
- **THEN** its occurrence is stored

#### Scenario: Cancelled instance of a series
- **WHEN** a feed holds a weekly series of three and a free `Canceled:` override of the second instance
- **THEN** the first and third occurrences are stored and the second is not, neither at the override's time nor at the series' original time
