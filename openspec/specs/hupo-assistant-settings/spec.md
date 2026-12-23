# hupo-assistant-settings Specification

## Purpose
Which of the person's app settings an assistant can read, and the short list it can change.

## Requirements

### Requirement: Read settings
`get_settings` SHALL return the synced preferences a person can change in the app and name those `update_settings` can change. It SHALL never return sign-in, email, token, backup, sharing or encryption settings, nor text the person wrote. A stored value the app cannot use SHALL read as the app reads it. A token limited to chosen workspaces SHALL be refused.

#### Scenario: Reading
- **WHEN** an assistant calls `get_settings` on an account that never changed a setting
- **THEN** the Today limit is 0, the day starts at 00:00, and week start and time format are `system`

### Requirement: Change a short list of settings
`update_settings` SHALL change only the Today limit (0 for off, or 1 to 20), day start (a whole hour from 00:00 to 06:00), week start (`system`, `mon`, `sun`, `sat`) and time format (`system`, `12h`, `24h`), with the same limits as the app's Settings. A call that names any other setting SHALL be refused naming it, and a value out of range SHALL be refused naming the setting; in both cases nothing is changed. The change SHALL be written through the op log with the assistant's device, reach every device on the next sync and converge by last-writer-wins, follow the write gate and limits of the other write tools, and return each previous value so it can be undone.

#### Scenario: An allowed setting
- **WHEN** an assistant sets the Today limit to 5
- **THEN** Today holds 5 tasks on every device, and the result gives the previous limit

#### Scenario: A setting outside the list
- **WHEN** a call sets the Today limit and the theme
- **THEN** it is refused naming the theme and the Today limit does not change

#### Scenario: A read token
- **WHEN** a caller without permission to write calls `update_settings`
- **THEN** the call is refused and nothing is written
