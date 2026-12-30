## ADDED Requirements

### Requirement: A typed note is saved when the page closes
Text typed in the notes of a task or a project, or in a standalone note, SHALL be saved when the page reloads, hides or closes, in the rich text and in the Markdown source. A page that closes before the save finishes SHALL lose nothing: the note's document SHALL be kept on the device at once and merged into the stored note at the next start, online or offline. The merge SHALL keep what other devices wrote in the meantime, and the late write SHALL carry the time the text was typed, so that a text written later elsewhere wins as it does over an offline edit. A save that did finish SHALL NOT be written again. The one exception is a command that writes other items together with the note, such as Make subtask or New note: when the page closes before that batch is written, none of it is kept, and words typed less than 0.4 seconds before the command can be lost with it. Signing out SHALL remove the kept text, and a page that closes after the sign-out SHALL keep none.

#### Scenario: Reload right after typing
- **WHEN** the user types in a note and reloads or closes the page at once
- **THEN** the note has the typed text once the app is opened again

#### Scenario: Another device edited the note
- **WHEN** a save was cut off and another device typed in the same note before the next start
- **THEN** the note has both edits

#### Scenario: Rewritten later elsewhere
- **WHEN** a save was cut off, the app starts offline, and a plain-text rewrite made after the typing arrives later
- **THEN** the later rewrite is the note's text

#### Scenario: Signing out
- **WHEN** a kept text is on the device and the user signs out
- **THEN** the browser's storage holds none of it
