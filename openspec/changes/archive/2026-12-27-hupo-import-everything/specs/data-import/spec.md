## ADDED Requirements

### Requirement: Every exported kind comes back or is named
Importing an own export SHALL restore every collection the export writes, with the original ids: besides those of "Own export completeness", calendar frames and slots, habit day counts, goals with their links and values, Resurface dates and request forms (without the logo picture, which the export does not hold). Anything not restored SHALL be named in `docs/import.md` under "Left out". When another account made the export, its daily notes SHALL take the importing account's daily-note id for their day, everything naming them SHALL follow, and a day that already has a note SHALL keep it. An attachment sharing another's stored file SHALL be in the ZIP export under its own id when that file is stored, also when the server never marked it uploaded, and SHALL be imported with that file as its own.

#### Scenario: Goals, frames, slots and habit amounts
- **WHEN** an export holding a goal with a linked habit and two values, a frame, a slot and an amount habit at 3 of 8 is imported into an empty account
- **THEN** a fresh export lists them all with the same ids and values, and importing the file again writes nothing

#### Scenario: A moved note's file
- **WHEN** a note with a file was moved to a differently shared project and the account exports a ZIP
- **THEN** the ZIP holds the file under the copy's attachment id, and importing it restores the file

#### Scenario: A daily note in another account
- **WHEN** an export holding a daily note with a comment, a file, a Resurface date and a link to it is imported into another account
- **THEN** the note is that account's daily note for the day, and all four point at it
- **AND** a note whose text holds no old daily-note id keeps its `notes_doc`

#### Scenario: A day that already has a note
- **WHEN** the importing account already has a daily note for that day, and the import overwrites existing items
- **THEN** that note keeps its text, and the preview counts the daily note left out

#### Scenario: An older export
- **WHEN** an export without some of these collections is imported
- **THEN** everything it holds is imported as before

## MODIFIED Requirements

### Requirement: Own export completeness
Importing an own export SHALL also recreate its sections, reminders, saved views, attachments and time entries with their original ids, store recurrence canonical and carry every other schema field, and SHALL place every project, label, view and task in a workspace: an exported workspace the importing account owns (matched by id, then by name ignoring case) keeps its items; any other exported workspace is created for the importing account when it was the exporter's own and the account has room under its workspace limit, and otherwise its items go to the importing account's default workspace with a note naming the workspace. Members and groups are never imported; the preview notes their count. Time entries whose `user_id` is not the importing account SHALL be dropped with a warning that counts them, like another account as assignee; a running entry SHALL be imported as it is. File attachments SHALL come with their bytes from the ZIP export, within the account's limits, and be counted in a note for the JSON export alone. A file whose id already names a file stored on the server SHALL be linked only when the importing account itself sees that attachment, uploaded, with the same size and digest, and the stored bytes match; otherwise the row SHALL be refused with an error on its row, and the stored file and every other account's attachment stay unchanged. Comments, on tasks and on standalone notes, whose `author_id` is the importing account or the account that made the export (the file's `userId`) SHALL be imported under the importing account, with their original ids, body, mentions, times and deletion state, through the op log as that account: mentions are filtered to current members of the task's project at receipt like any comment's, only the importing account's own reactions are kept (the exporting account's reactions become the importing account's on comments the exporting account wrote, and on no other), a reply whose parent comment is neither imported, nor in the account, nor left for a second import past the cap becomes a top-level comment, a comment whose task or note is neither in the file nor in the account is an error on its row, a comment the account already holds under another author is left unchanged, and a comment whose id the account already has is skipped like any existing entity, so a second import creates no duplicate. A guest's reply through a task page SHALL be imported only when that page of the same task is the importing account's; one the account already has is skipped as existing. Comments of any other account, and guest replies without such a page, SHALL NOT be imported; whenever a comment is imported or skipped as another person's, the preview notes both counts in one note ("12 comments imported, 3 by other people not imported"). An import SHALL create at most 5,000 comments; the rest are skipped with a note, and importing the file again brings them. An attachment SHALL keep its `comment_id` when that comment is imported or already in the account on the attachment's task by the importing account, and lose it otherwise. Another account as assignee SHALL be dropped with a warning. Writes are ops.

#### Scenario: Round trip keeps sections, series and reminders
- **WHEN** an export holding sections, a recurring task with occurrence records and future reminders is imported into an empty account
- **THEN** a fresh export of that account lists the same sections, tasks (with `section_id`, `recurrence`, `series_id`), reminders and views as the file

#### Scenario: Other people's comments are reported
- **WHEN** an export with 12 comments, all by accounts other than the importing and the exporting one, is previewed
- **THEN** the preview carries the note "0 comments imported, 12 by other people not imported", and no comment is written

#### Scenario: Own comments come back
- **WHEN** an export with 12 comments by the importing account (one a deleted comment, one with the account's thumbs-up) and 3 comments by other members is imported into the same account after the comments were purged
- **THEN** the 12 comments exist with their ids, bodies, threads, times, deletion state and the account's reaction, the 3 others are not written, and the preview notes "11 comments imported, 3 by other people not imported"

#### Scenario: Restoring into a new account
- **WHEN** an account's export with comments it wrote on tasks and on notes is imported into a new, empty account
- **THEN** the comments exist under the new account with their ids, threads and the exporter's own reactions

#### Scenario: Reply to another person's comment
- **WHEN** the importing account's reply answers a comment by another member that is not imported and not in the account
- **THEN** the reply is imported as a top-level comment of its task

#### Scenario: Reactions of other accounts
- **WHEN** an own comment carries reactions by the importing account and by two other members
- **THEN** only the importing account's reactions are written

#### Scenario: Importing the same file again
- **WHEN** an export whose comments were imported is imported again
- **THEN** every comment row is skipped as already existing and no comment is written twice

#### Scenario: Guest reply without its page
- **WHEN** an export holds a guest's reply through a task page that is not one of the importing account's pages for that task
- **THEN** the reply is not written and is counted among the comments by other people

#### Scenario: Attachment on an imported comment
- **WHEN** an export holds a link attachment on an own comment of the same task
- **THEN** the attachment keeps its `comment_id`, and an attachment on another person's comment is imported with `comment_id` null

#### Scenario: Offline device receives the restored data
- **WHEN** the import finishes while a device of the account is offline and the device later syncs
- **THEN** it receives the sections, reminders and recurring tasks as ordinary operations and converges under last-writer-wins

#### Scenario: An attachment id of another account
- **WHEN** a ZIP export is imported whose file attachment has the id of an uploaded file in another account's private task
- **THEN** that row is refused with an error stating another file with this id is stored on this server, the importing account sees no attachment with that id, and the other account's file is unchanged

#### Scenario: ZIP export restores files
- **WHEN** a ZIP export holding 5 attachment files is imported into an empty account
- **THEN** the 5 attachments exist with their original ids, names and bytes, are uploaded (devices can open them after sync), and a file over the per-file limit or beyond the quota is reported on its row and skipped

#### Scenario: JSON export alone
- **WHEN** the JSON export of an account with 5 file attachments and 2 link attachments is imported
- **THEN** the 2 link attachments are recreated, the preview notes that 5 files need the ZIP export, and no file attachment is written

#### Scenario: Round trip keeps time entries
- **WHEN** an export holding 40 time entries of the exporting account (one deleted) and 3 entries another member wrote on a shared task is imported into an empty account
- **THEN** a fresh export lists the 40 entries with their ids, times, notes and deletion state under the importing account's `user_id`, the preview counts them as "time entries" and warns that 3 entries of another account were dropped, and the row chips read the same tracked totals once a device syncs

#### Scenario: Workspaces restored
- **WHEN** an export with the workspaces "Personal" (default) and "Work" (owned by the exporter, with two members) is imported into a fresh account
- **THEN** the default workspace's items go to the importing account's default workspace, a "Work" workspace is created with the account as its only member, Work's projects, labels and views carry its new id, and the preview notes that 2 members are not imported

#### Scenario: Workspace the account cannot create
- **WHEN** the export holds a workspace the exporter was only a member of, or the importing account already owns 20 workspaces
- **THEN** that workspace's items are imported into the default workspace and the preview notes the workspace by name
