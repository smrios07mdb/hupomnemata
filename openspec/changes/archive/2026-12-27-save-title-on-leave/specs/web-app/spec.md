## ADDED Requirements

### Requirement: A typed title is saved when its field is not left
A task title the user changed SHALL be saved when the page hides or closes, when the user goes Back, and when another task opens in the same place, to the task it was typed in and with the same effect as leaving the field. One edit SHALL be saved once. An unchanged title SHALL write nothing, and an empty title SHALL keep the stored one. Escape SHALL drop what was typed, so that nothing saves it later, and a dialog around the field SHALL still close; with Vim keys on, Escape outside a dialog SHALL leave the field and keep the text. A page that closes before its write finishes SHALL lose nothing: the edit SHALL be noted on the device at once and saved at the next start, unless the task changed since. Signing out SHALL remove the note.

#### Scenario: The app closes
- **WHEN** the user types a new title in the task panel, on the task page or on the phone task page and closes the app without leaving the field
- **THEN** the task has the new title, at the latest once the app is opened again

#### Scenario: Renamed since the app closed
- **WHEN** a title could not be written as the app closed and the task was renamed before the next start
- **THEN** the newer title stays

#### Scenario: Back
- **WHEN** the user types a new title and goes Back
- **THEN** the task has the new title, written once

#### Scenario: Another task in the same place
- **WHEN** the user types a new title and another task opens in the same place
- **THEN** the first task has the new title and the second is unchanged

#### Scenario: Hidden, then left
- **WHEN** the page hides while a changed title is being typed, and the user returns and leaves the field
- **THEN** the title was written once

#### Scenario: Escape
- **WHEN** the user changes a title, presses Escape and goes Back
- **THEN** the task keeps its old title
