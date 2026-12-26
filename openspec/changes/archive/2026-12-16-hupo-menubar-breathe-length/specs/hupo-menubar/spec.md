## ADDED Requirements

### Requirement: Breathing length set from the popover
The menu bar SHALL keep one breathing session length per Mac, a whole number of minutes from 1 to 60; a stored value that is anything else SHALL read as 5 without changing the other meditation settings. A stepper SHALL change it by 1 minute in the reminder panel (heads-up and due), in a `Breathe` row under the focus header, and in Settings › Meditation, and every place SHALL show the same stored value. The stepper SHALL be a group named Breathing length with the buttons Shorter breathing session, disabled at 1, and Longer breathing session, disabled at 60. Each step SHALL be saved at once and sent to the shell, so the next session runs for that length; a session already running SHALL keep its end, and a reminder that is showing SHALL stay. The `Breathe` row SHALL show only while signed in with no reminder showing and no breathing session running, and its Start breathing button SHALL start a session as ⌥⇧M does.

#### Scenario: Step in the reminder panel
- **WHEN** a reminder is at its heads-up or due with a 5-minute length and the user presses Longer breathing session
- **THEN** the reminder stays, its text reads 6 minutes at once, and Start runs a 6-minute session

#### Scenario: Breathe row
- **WHEN** the user is signed in, no reminder shows and no breathing session runs
- **THEN** the row under the focus header shows the length, its stepper and Start breathing, which starts a session of that length

#### Scenario: Breathe row hidden
- **WHEN** a breathing session runs, a reminder shows, or the user is signed out
- **THEN** the `Breathe` row is not shown

#### Scenario: Same number in Settings
- **WHEN** the length is stepped in the popover, with Settings open or closed, and another meditation setting is then changed in Settings
- **THEN** Settings shows the stepped length and saving the other setting keeps it

#### Scenario: Bounds
- **WHEN** the length is 1 or 60
- **THEN** Shorter breathing session is disabled at 1 and Longer breathing session at 60

#### Scenario: Fast clicks
- **WHEN** the user steps twice before the shell has answered the first step
- **THEN** the length changes by 2 minutes

#### Scenario: Invalid stored length
- **WHEN** the stored length is 0, 61, 4.5 or text
- **THEN** the length is 5 and the other stored settings are kept

#### Scenario: Running session
- **WHEN** the length changes while a breathing session runs
- **THEN** that session ends when it was going to
