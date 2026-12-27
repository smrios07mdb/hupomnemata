# A title being typed is saved when the app closes

## Why

A task's title was saved only when its field was left. Closing or hiding the app, going Back, or opening another task in the same place dropped what had been typed, although the note beside it was saved.

## What Changes

- A changed title is also saved as the page hides or closes, and when its field goes away.
- A closing page cannot finish a database write, so a title being saved is noted in the browser's storage until it is written; the next start writes what was left.
- An unchanged or empty title writes nothing, and one edit is saved once.
- Escape drops the typed title; a dialog around the field still closes on the same press.

No server or database change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `web-app`: A typed title is saved when its field is not left (new).
