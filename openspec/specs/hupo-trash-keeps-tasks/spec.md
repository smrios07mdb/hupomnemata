# hupo-trash-keeps-tasks Specification

## Purpose
Defines what leaves a trashed project before it is purged in the Hupomnemata fork, so a clean-up never erases a task nobody deleted.

## Requirements

### Requirement: Undeleted tasks leave a project before it is purged
Before the server purges a project, by request, by Empty Trash or by the retention job, it SHALL move out of it every task with no deletion time that either is a late arrival, is a past completion of a repeating task that still exists, or is a subtask of a task that stays. A late arrival SHALL go to the Inbox of the project's workspace, a past completion with its repeating task and a subtask with its parent. A past completion whose repeating task was moved into another sharing scope, where a copy of it still exists, SHALL go to the Inbox, also when the original left the Trash first. A task is a late arrival when its project was written after the project's deletion, when the server received it after the deletion from another device than the one that deleted, or when the server received it from another device after the point the deleting device had synced to. Every other task of the project SHALL be purged with it. The moves SHALL be ordinary operations, so offline devices converge on them by last-writer-wins and a later change by a person wins over a move. Restoring the project before the purge SHALL leave every task in it.

#### Scenario: Task added offline
- **WHEN** device A trashes a project, device B, offline, adds a task to it and syncs, and the Trash is emptied
- **THEN** the task is in the Inbox on every device, and the tasks that were in the project when it was trashed are purged

#### Scenario: The deleting device was behind
- **WHEN** device A adds a task to a project and syncs, device B, offline since before that, trashes the project and syncs later, and the Trash is emptied
- **THEN** the task is in the Inbox on every device

#### Scenario: Repeating task moved to a shared project
- **WHEN** a repeating task with a past completion is moved from a private project to a shared one, and the private project is trashed and purged
- **THEN** the completion is in the Inbox, with its comments and time entries

#### Scenario: Past completions of a moved repeating task
- **WHEN** a repeating task with two past completions is moved to another project, the old project is trashed and then purged
- **THEN** both completions are in the task's project, with their comments and time entries

#### Scenario: Really deleted
- **WHEN** a task was deleted on its own, or was in the project when the project was trashed
- **THEN** purging the project purges it

#### Scenario: Shared project
- **WHEN** a member adds a task to a shared project its owner trashed, and the owner empties the Trash
- **THEN** the owner's Inbox holds a copy of the task and the original is purged

### Requirement: A device that syncs after the purge
An operation that places a task in a purged project of the author's personal scope SHALL be followed, in the same batch, by the move the purge would have made: with its repeating task or parent, else to the Inbox. For a purged shared project the same rule SHALL run on its scope: the owner's Inbox SHALL get a copy of what stays, the originals SHALL be purged and the owner's devices woken.

#### Scenario: Late new task
- **WHEN** device B adds a task to a project offline, device A trashes and purges the project, and B then syncs
- **THEN** B's task is in the Inbox on both devices

#### Scenario: Late task in a shared project
- **WHEN** a member adds a task to a shared project offline, the owner trashes and purges the project, and the member then syncs
- **THEN** the owner's Inbox holds a copy of the task and the original is purged

#### Scenario: Late completion
- **WHEN** device B completes a repeating task offline while it is in a project, device A moves it to another project and purges the old one, and B then syncs
- **THEN** the completion is in the repeating task's project

### Requirement: The device waits for the server's decision
When the client purges a project it SHALL remove locally the tasks that have a deletion time, and SHALL keep its other tasks and their unsent operations until a sync names them as purged or moves them. It SHALL keep the project as long as such a task refers to it, so none shows in a list meanwhile, and SHALL sync soon after the purge. Offline, a purge stays pending and nothing is removed.

#### Scenario: Purge from the device
- **WHEN** the user permanently deletes a trashed project that holds a task added offline on another device
- **THEN** the task is not removed locally, and after the next sync it is in the Inbox
