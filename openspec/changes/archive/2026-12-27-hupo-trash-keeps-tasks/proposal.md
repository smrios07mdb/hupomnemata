## Why

Cleaning up a trashed project erased tasks nobody had deleted. A task added on an offline device after the project was trashed showed in no list, then went with the project. The past completions of a repeating task moved to another project went with the old one.

## What Changes

- Before a project is purged, by hand, by Empty Trash or after the retention period, the tasks that reached it after it was trashed, or that the trashing device had not received, move to the Inbox.
- Past completions of a repeating task that still exists move with that task, or to the Inbox when it moved into another sharing scope. A subtask of a task that stays moves with its parent.
- A device that syncs after the clean-up and puts a task into the erased project gets it moved the same way.
- In a shared project, where a task cannot change its sharing scope, the owner's Inbox gets a copy.
- The web app keeps a purged project's live tasks until the server says where they went.

## Out of scope

- What a task added to a trashed, not yet purged project looks like before the clean-up (at once in the Inbox, or listed in the Trash). That choice is open.
- Standalone notes added to a trashed project: they are still purged with it.
- Comments and files on the copy made for a shared project.

Roadmap: none, this is a fault fix. No new environment variable, no new op field, no breaking change to the op log.
