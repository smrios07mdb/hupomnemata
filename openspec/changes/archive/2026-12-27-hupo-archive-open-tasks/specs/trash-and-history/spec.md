## MODIFIED Requirements

### Requirement: Automatic archive of completed projects
When the last open task of a project with at least one task is completed and no sub-project at any depth has an open task, the client SHALL offer to archive the project with a one-key confirmation. A project that has tasks of its own, and whose own tasks and sub-projects’ tasks, at any depth, have had no open one for 30 days, SHALL be archived automatically with a dismissible notice naming it, unless the user disabled automatic archiving on that device. Automatic archiving SHALL be written as an ordinary archive operation so devices converge, and SHALL never apply to the Inbox. The client SHALL archive automatically only right after a sync that succeeded since it decided to, so after opening or waking it first has the changes of other devices, and offline it archives nothing. The notice’s undo SHALL restore every project that pass archived, sub-projects included, and no project that was already archived. A sub-project already archived does not count as open. A project whose flow is Area (an ongoing list) SHALL never be offered nor archived automatically. The offer SHALL also have "Don’t ask again", after which this device SHALL neither offer the project nor archive it automatically, as for a project the user un-archived.

#### Scenario: Offer on last completion
- **WHEN** the user completes the only remaining open task in "Trip 2026"
- **THEN** a prompt offers "Archive Trip 2026? Enter" and Enter archives it, while any other key dismisses the prompt

#### Scenario: Automatic archive after inactivity
- **WHEN** "Trip 2026" has had no open task for 30 days and automatic archiving is enabled on this device
- **THEN** the project is archived, a notice with an undo action is shown, and other devices see it archived after sync

#### Scenario: Open task in a sub-project
- **WHEN** the tasks of "Home" were finished 31 days ago and "Shed", two levels below it, has an open task
- **THEN** "Home" is neither offered nor archived

#### Scenario: Offline after sleep
- **WHEN** a laptop wakes without a connection and "Trip 2026" looks idle for 30 days on it
- **THEN** nothing is archived until a sync succeeds

#### Scenario: A task added elsewhere
- **WHEN** a task was added to "Trip 2026" on a phone while the laptop slept
- **THEN** the laptop receives it before deciding, and "Trip 2026" stays

#### Scenario: Undo
- **WHEN** the pass archives "Home" with its sub-project "Garden", while "Attic" below "Home" was archived before, and the user chooses Undo
- **THEN** "Home" and "Garden" are restored and "Attic" stays archived

#### Scenario: Opt out per device
- **WHEN** the user disables automatic archiving in Settings on this device
- **THEN** no project is archived automatically from this device while other devices keep their own setting

#### Scenario: An area is never offered
- **WHEN** the user completes the last open task of the area "Chores"
- **THEN** no archive offer appears, and the daily pass never archives "Chores"

#### Scenario: Don’t ask again
- **WHEN** the user chooses "Don’t ask again" on the offer for "Shopping"
- **THEN** completing the last task of "Shopping" again offers nothing on this device, and the daily pass leaves it alone
