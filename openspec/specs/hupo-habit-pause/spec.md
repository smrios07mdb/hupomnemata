# hupo-habit-pause Specification

## Purpose
Pausing one habit from an assistant, its return by date or by hand, and what every screen, reminder, tool and older client shows meanwhile.

## Requirements

### Requirement: Pause a habit
`pause_habit` SHALL pause one habit from the user's logical today, with a return date after today and at most 366 days away, or without an end. While it is paused the habit SHALL NOT be due, late or at risk, SHALL send no reminder on any channel or device, and its scheduled days SHALL count neither as missed nor as done, so its streak stays as it was. Days missed before today SHALL stay missed. A day logged during the pause, or part of an amount logged that day, SHALL keep counting, and SHALL NOT make the paused days around it missed. Pausing a paused habit SHALL change its end. The writes SHALL be ordinary field operations labelled with the assistant's device, converging by last-writer-wins, and SHALL follow the write gate and limits of the other write tools; the call counts as one item. A date not after today or too far away, a rule with no day left on or after it, a task that is not an open habit and a graduated habit SHALL be refused with nothing written.

#### Scenario: A week off
- **WHEN** a daily habit with a streak of 2 is paused on 12 October until 19 October
- **THEN** 12 to 18 October read as skipped, the habit is due on 19 October and its streak is still 2

#### Scenario: No end
- **WHEN** a habit is paused without a date
- **THEN** it is in no list of due tasks until it is resumed, and `list_habits` lists it with `paused` true and `paused_until` null

#### Scenario: A read token
- **WHEN** a caller without permission to write calls `pause_habit`
- **THEN** the call is refused and nothing is written

#### Scenario: A target habit
- **WHEN** a habit of 3 times a week is paused for two whole weeks after a week it met
- **THEN** those weeks neither break its streak nor count

#### Scenario: A habit to avoid
- **WHEN** an assistant calls `pause_habit` on a habit to avoid
- **THEN** the call is refused and nothing changes, because a pause would move the date its clean days count from

### Requirement: The habit comes back
On its return date a paused habit SHALL be due again by itself, on its first scheduled day on or after that date, on every device, offline too, with no job on the server. `resume_habit` and the app's Resume SHALL end the pause today: the paused days before today stay skipped, the habit is due on its first scheduled day on or after today, and a day the user skipped themselves stays skipped. The app's Resume SHALL work offline and offer Undo. Resuming a habit that is not paused SHALL be refused.

#### Scenario: By date
- **WHEN** the return date arrives and nobody has opened the app
- **THEN** the habit is due that day and no longer reads as paused

#### Scenario: By hand
- **WHEN** a habit paused on 12 October until 19 October is resumed on 15 October
- **THEN** 12 to 14 October stay skipped, it is due on 15 October, and Undo pauses it until 19 October again

### Requirement: Shown as paused
`list_habits`, `get_habit` and the habits route SHALL return `paused` and `paused_until`, the return date or null. The habit's page SHALL show "Paused until <date>", or "Paused" without an end, with a Resume button in place of today's check-in. The Habits screen, its week board and the phone's list SHALL show a paused habit with the same words and Resume, and nothing to check in. A habit paused without an end SHALL be listed among the open habits, not under Graduated.

#### Scenario: The habit's page
- **WHEN** the user opens a habit paused until 20 November
- **THEN** the page reads "Paused until 20 Nov" beside Resume, and offers no check-in

### Requirement: Older clients keep a paused habit
A client that does not know the pause SHALL lose none of it: a pause with a date reads there as skipped days and a later due date, one without an end as a graduated habit. Its edits and logged days SHALL merge with the pause. When such a client resumes, graduates or moves the habit into the pause, the habit SHALL no longer read as paused anywhere.

#### Scenario: An edit from an older client
- **WHEN** an older client renames a habit paused until 19 October and logs 14 October as done
- **THEN** the habit is still paused until 19 October, has the new name, and 14 October counts as done
