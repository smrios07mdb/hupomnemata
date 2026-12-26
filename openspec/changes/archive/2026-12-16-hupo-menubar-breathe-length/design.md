# Design

## Context

The length is `length` in `localStorage['hup:mb:meditation']`, sent to the shell by `meditation_configure`, which takes 1–60. A session's end is fixed when it starts.

## Decisions

- **One value.** No length for one session only. The stepper edits the saved length everywhere.
- **The stored value is what shows.** The stepper and the reminder's text read the stored length, not the shell's snapshot: with fast clicks an older snapshot can land after a newer click, and a step counted from it would lose a minute. `savePrefs` tells its subscribers as soon as the value is stored.
- **Settings does not own the length.** The reminder panel stays on screen above Settings, so both can step it. Settings saves its other fields with the length stored at that moment.
- **Each click saves.** No debounce: a configure is one call in the app.
- **A running session is left alone.** The shell fixes its end at the start.
