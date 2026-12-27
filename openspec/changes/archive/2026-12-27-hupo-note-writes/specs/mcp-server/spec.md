## MODIFIED Requirements

### Requirement: Project note in write tools
`update_project` SHALL accept `description` (the whole Markdown note) or `append_description` (Markdown added after a blank line to the end of the current note), not both in one update, under the length limits of `rich-text-editing`. `append_description` SHALL write one pending append (`rich-text-editing` "Appended text merges into the document"), under an optional `append_id`, and no other field of the note; `description` SHALL follow "A rewrite names the version it read". Neither SHALL write `notes_doc`; devices fold the text into the note's document. `list_projects` and `get_note` SHALL show appended text no device merged yet. Owners, admins and editors MAY write the note; a viewer SHALL get the tool error `forbidden`.

#### Scenario: Keep a client's note current
- **WHEN** an allowed assistant calls `update_project` with `append_description: "## 2026-10-29\nCall notes: budget approved."` on "Client X", an editor role
- **THEN** the note ends with that block on every device after sync and the earlier content is unchanged

#### Scenario: Note edited on a device at the same time
- **WHEN** the person adds a paragraph to the note on the laptop while offline and the assistant appends its block, and the laptop syncs
- **THEN** every device converges on the same note with the person's paragraph and the assistant's block, each once

#### Scenario: Viewer
- **WHEN** the token's user is a viewer of the shared project and the assistant writes its `description`
- **THEN** the result is the tool error `forbidden` and nothing changes

#### Scenario: Line added before the typing
- **WHEN** the assistant appends its block first and the person then types in the note, on a phone that has not received the block
- **THEN** after both sync every device shows the typed text and the block, each once

### Requirement: Encrypted accounts and the completed tool set
For an account with end-to-end encryption, the new content arguments (`update_project` `description`, `update_labels` `name`, `log_time` and `update_time_entries` `note`) SHALL follow "Encrypted accounts and write tools": ciphertext envelopes only without an opted-in device, plain text through an opted-in device. `append_description` SHALL be sealed for the pending append it becomes: by an opted-in device from plain text, or by the caller, who SHALL then send the `append_id` it was sealed for. Plain text without a device SHALL be the tool error `encryption_enabled`. Reminders, archiving, timers without a note, and label colours and positions carry no content and SHALL work for encrypted accounts.

#### Scenario: Append without a device
- **WHEN** an allowed assistant of an encrypted account with no opted-in device calls `update_project` with a plain-text `append_description`
- **THEN** the result is the tool error `encryption_enabled` and nothing changes

#### Scenario: Reminder on an encrypted account
- **WHEN** the same assistant calls `add_reminders` on a task with an encrypted title
- **THEN** the reminder is created and fires on the user's devices, whose notification reads the generic text or the decrypted title as the device decides

#### Scenario: Append sealed by the caller
- **WHEN** `ot mcp --decrypt` sends `append_description` as an envelope with its `append_id`
- **THEN** the envelope is stored as that pending append, and the account's devices decrypt it and add it to the note

## ADDED Requirements

### Requirement: A rewrite names the version it read
`update_tasks` updates and `update_project` SHALL accept `description` only together with `base_version`, the `body_version` that `get_task` or `get_note` returned for that task or project, as `update_note` does for standalone notes. A `description` without it SHALL be the tool error `invalid_input`, whose message says what to send and which tool adds text instead. When the stored version differs, the call SHALL be the tool error `body_changed`, naming the task or project and its current version and telling the assistant to read it again, and nothing in the call SHALL be written. Each note a call rewrites SHALL be checked when planned and again in the transaction that writes it. An accepted rewrite SHALL also empty the pending appends of the version it names, and `get_task` SHALL show them beside the description as `get_note` does. A task created earlier in the same turn needs no version. The same SHALL hold for the in-app assistant, on the server and on the device, offline included, and for `agent` tokens over REST with `If-Match`. Edits by a person SHALL never be refused by this check, and changes that leave `description` alone need no version.

#### Scenario: Note changed since it was read
- **WHEN** an assistant reads a task's note, the person types in it on a phone that syncs, and the assistant calls `update_tasks` with a new `description` and the old `base_version`
- **THEN** the result is the tool error `body_changed`, the typed text stays, and the message says to read the note again

#### Scenario: Current version
- **WHEN** an assistant rewrites a project's note with the `base_version` it just read and nothing changed meanwhile
- **THEN** the note is replaced and the previous text stays in the project's history

#### Scenario: Rewrite after adding lines
- **WHEN** an assistant adds two lines to a project's or task's note while every app is closed, reads the note and rewrites it with the version it read
- **THEN** every device shows the rewritten text alone, without the two lines below it

#### Scenario: No version sent
- **WHEN** an assistant calls `update_project` with `description` and no `base_version`
- **THEN** the result is the tool error `invalid_input` naming `base_version` and `get_note`, and nothing is written

#### Scenario: One of several changed
- **WHEN** one call rewrites two tasks and only the first changed since it was read
- **THEN** neither is written and the error names the first
