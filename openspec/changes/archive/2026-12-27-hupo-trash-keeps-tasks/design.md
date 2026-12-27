## Decisions

- **Which tasks survive.** The maintainer chose "only late arrivals": a task that was in the project when it was trashed is erased with it, as "Permanently delete … and its tasks?" says. Rejected: keeping every task without its own `deleted_at`, because deleting a project marks only the project, so every task in it would land in the Inbox.
- **What "after it was trashed" means.** The task's `project_id` value was written after the project's `deleted_at`, or the server received it later from another device than the one that trashed. Either test alone misses one order of two late syncs.
- **A deleting device that was behind.** The sync request's cursor says how far it had synced when its deletion arrives. Tasks of other devices received after that point get their `project_id` rewritten unchanged from `server:trash-unseen`, which the arrival test then reads as late. No table or field, and restoring and trashing again outdates the mark.
- **A repeating task moved into another sharing scope.** The move is one batch, so the copy's `created_at` has the tombstone's time and device and the original's value. The clean-up reads that link while the original exists. Purging the original first marks its past completions (`server:trash-moved`). Rejected: a new op field naming the copy, which changes the schema and misses moves already made.
- **The server decides.** Only it knows the order values arrived in. It writes the moves as ops from the reserved device `server:trash`, one millisecond after the value they replace, so a later edit still waiting on an offline device wins.
- **A move the clean-up wrote is never a late arrival**, so a completion moved on into a second trashed project is erased there with its repeating task.

## Data model impact

No new fields. Moves and marks are ordinary ops on `project_id`, `section_id`, `parent_id` and `workspace_id`.

## Known limits

- A deleting device with more unsent changes than one request holds (500) may receive a task before its deletion arrives; the task then counts as having been there.
- A move into another sharing scope whose original was purged before this change left no link: those completions are erased with the old project.
