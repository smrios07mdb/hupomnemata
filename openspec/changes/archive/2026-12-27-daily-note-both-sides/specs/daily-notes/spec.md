## MODIFIED Requirements

### Requirement: One note per day
A daily note SHALL be a standalone note with an additive field `day` (`YYYY-MM-DD`) and the name-based id derived from the user's id and the day, so every device of the user that creates the note of a day creates the same note. It SHALL be created with the day's date in the user's date format as its title, the setting's project, the template's labels, and the filled template written as the note's plain-text text only, from which the document is built once by the fold-back of plain-text writes, named after the day and the text rather than the write's clock, whether a device or the routine step creates the note, so every creator builds the same document. The server SHALL refuse, changing nothing, an operation that sets `day` on a note whose id is not the name-based id of the operation's author and that day. `day` SHALL never change after creation. What the user types or pastes into a draft SHALL NOT be part of the creation text: it SHALL be written after the creation, as an edit of the note's document on a line of its own, in the note of the day it was typed for, also when another day is on screen by then. A creation with empty text SHALL remove nothing the note's document holds. Creating the note of a day whose note is in the Trash SHALL restore it, with the files removed with it.

#### Scenario: Two devices offline
- **WHEN** the laptop and the phone are both offline on 2026-11-12, the user writes "Call the bank" in today's note on the laptop and "Ferry at 9" on the phone, and both sync
- **THEN** every device has one note for 2026-11-12, with the template's text once and both lines

#### Scenario: Forged day
- **WHEN** a client sends an operation setting `day` to 2026-11-12 on a note with a random id
- **THEN** the server refuses it as invalid and the note is unchanged on every device

#### Scenario: Deleted and opened again
- **WHEN** the user moves the note of 2026-11-10 to the Trash and then opens that day and types
- **THEN** the note comes back from the Trash with the new text, and there is still one note for that day

#### Scenario: First letters on two devices
- **WHEN** the laptop and the phone are both offline, each opens today's draft and types its first words there, and both sync
- **THEN** every device shows the template once and both devices' words

#### Scenario: No template, created again empty
- **WHEN** the template is none, the user types into the draft of a day on the phone, and the laptop, not yet synced, creates the same day later with nothing typed
- **THEN** the typed words still show on both devices once they sync and open the note

#### Scenario: The day changes while typing
- **WHEN** the user types into the draft of 2026-11-12 and moves to 2026-11-11, which has a note, before the new note is written
- **THEN** the letters are in the note of 2026-11-12, and the note of 2026-11-11 is unchanged

#### Scenario: Trashed day with files
- **WHEN** the note of a day is in the Trash with files removed with it, and the user opens that day and types
- **THEN** the note comes back with those files, and a file removed at another time stays removed
