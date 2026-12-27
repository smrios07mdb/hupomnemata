---
title: Hupomnemata project clean-up
summary: Which tasks leave a trashed project before the Hupomnemata fork purges it, and where the code is.
audience: developer
section: Contributing
specs: [hupo-trash-keeps-tasks]
screens: []
order: 94
---
# Hupomnemata project clean-up

This page exists only in the Hupomnemata fork (`HUPOMNEMATA.md`). Upstream purges every task of a trashed project with it. The fork first moves out the tasks nobody deleted:

| Task in the trashed project | Where it goes |
| --- | --- |
| Added or moved in after the project was trashed, also by a device that synced late | The Inbox of the project's workspace |
| Added on another device, and not yet received by the device that trashed the project | The Inbox |
| A past completion of a repeating task that still exists | With that task |
| A past completion of a repeating task moved into another sharing scope | The Inbox |
| A subtask of a task that stays | With its parent |

Everything else in the project is erased with it, and so is anything deleted on its own. In a shared project a task cannot change its sharing scope, so the owner's Inbox gets a copy without its comments and files. That also holds for a task a member syncs after the project is purged.

The sync request's cursor tells the server what the trashing device had received. A device with more unsent changes than one request holds (500) may receive a task before its deletion arrives.

The server decides, in `internal/sync/hupo_trash_keep.go`. The web app keeps a purged project's live tasks until its next sync (`removeLocally` in `web/src/lib/trash.ts`).
