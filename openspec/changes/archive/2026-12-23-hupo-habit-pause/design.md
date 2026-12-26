# Design

## Context

Upstream has no pause for one habit. It has away periods, which skip a range's occurrences of many series with skipped records, and graduation, which hides a habit with `habit_graduated_at`. Every released client reads both.

## Goals / Non-Goals

Goals: an older client that syncs a paused habit loses nothing and shows nothing wrong; the return needs no job; one write path, the op log.

Non-goals: a history of pauses.

## Decisions

### D1: a pause with a date is written as skips
Each scheduled day from today to the day before the return gets the skipped record an away period would write, and the series moves to its first scheduled day from the return on. Streaks, the month grid, reminders relative to the due date, Today and the digest need no change, on any version. At most 366 days. Alternative: a range that every reader applies. Rejected: an older client would show each day as due, then missed.

### D2: a pause without an end borrows the graduated flag
It cannot be written out. `habit_graduated_at` already takes a habit out of lists and reminders on every client. Resuming writes the skipped records of the days it lasted and clears the flag, on the same row, so links and reminders stay. While it lasts, readers that know the field show the habit as if it were written out to tomorrow. Alternative: a rolling year of records. Rejected: it ends without anyone saying so.

### D3: one field names the pause
`task.habit_paused` is `""`, `FROM..UNTIL STAMP` or `FROM..`; not content, last writer wins. `STAMP` is the `completed_at` of the records the pause wrote, so resuming removes those and never a day the user skipped. The field alone never pauses a habit: a dated pause holds while the habit is due on or after the return and not graduated, one without an end while it is graduated. So an older client that resumes, graduates or moves the habit ends the pause.

### D4: days missed before the pause stay missed
A pause starts today. An overdue day before it is not excused, as an overdue check-in does not excuse one. The tool's description names `log_habit` for that.

### D5: a long pause is several batches
A year of a daily habit passes `MaxOpsPerRequest`. As for away periods, the ops go in strict batches, the series last: a batch refused part-way sets no pause, the error says part was saved, and the same call finishes it. The days saved by the refused call keep its stamp, so resuming early leaves those skipped.

### D6: target habits
Their streak counts weeks or months. An unmet past period with a skipped day is left out of the streak and of strength; the current one is never at risk.

## Data model

One additive field on `task`. A server without it refuses its ops, so the server is updated before a client writes it; only the server's tools and the app served by it do.

## Interface budget

No new screen, pattern, property or shortcut. The paused line takes the place of the check-in row and has the shape of the Graduated line.

## Risks / Trade-offs

- An older client shows a pause without an end under Graduated. Its own Resume continues the habit as a new piece, with the days between unscheduled: the streak is kept there too.
- A calendar app over CalDAV keeps showing the due date of a pause without an end.
