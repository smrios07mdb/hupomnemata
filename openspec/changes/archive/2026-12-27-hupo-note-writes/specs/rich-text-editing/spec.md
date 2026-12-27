## MODIFIED Requirements

### Requirement: Appended text merges into the document
Tasks, projects and notes SHALL carry an additive field family `appends.<id>` whose non-empty values are Markdown text waiting to be added at the end of the note. A plain-text writer that only adds text (the CLI, MCP, the append routes) SHALL write one new key and SHALL NOT write `description` or `notes_doc`, so no existing text is replaced. Every device that holds the note SHALL, when it applies such a value and before any local write of the note, insert the text parsed as Markdown at the end of the visible body as a document insertion whose every block carries the append's id, and publish the document and projection with that key set to `""` in the same batch. A device SHALL NOT fold an append whose block is already in its merged document, and when a merge holds more than one block with the same append id, every device SHALL keep only the copy whose first block has the smallest document item id and delete the blocks of the others, so all devices converge on one copy. Until a device folds it, the REST API, the export, MCP and the CLI SHALL show the note as its projection followed by its pending appends in clock order. The server SHALL accept a non-empty value only for a key that has none yet, `""` from anyone who may write the entity, at most 100 pending appends per entity, and a projection plus pending appends of at most 64 KB counted in UTF-8 bytes. A fold that would make the document or its projection exceed its size limit SHALL NOT be done and the append stays pending. Offline devices fold appends they receive when they sync; an append made in the web app itself is a direct document edit. Clients that do not know the family SHALL ignore it. A client that stored an append it did not know SHALL merge it into the note once it is updated to a version that does.

#### Scenario: Append while a phone edits offline
- **WHEN** a script appends "- ship Friday" to a note while a phone, offline, adds a paragraph in the middle of the same note, and the phone syncs later
- **THEN** every device shows the phone's paragraph and "ship Friday" at the end, once

#### Scenario: Two devices fold at once
- **WHEN** two online devices both receive the same append and fold it before seeing each other's document
- **THEN** after they sync every device shows the appended text exactly once

#### Scenario: Readable before any device folds
- **WHEN** a script appends text to a task's note and no device has synced since
- **THEN** `GET /api/v1/tasks/{id}` and MCP `get_note` show the note's text followed by the appended text

#### Scenario: An append is written once
- **WHEN** a client sends a second non-empty value for an append id that already has one
- **THEN** the op is refused and the stored append is unchanged

#### Scenario: An append that would not fit
- **WHEN** a note's projection is 60 KB of non-Latin text and a script appends 10 KB more
- **THEN** the server refuses the append as too large and the note is unchanged

#### Scenario: Older app receives a project append
- **WHEN** a phone with an app from before project notes took appends syncs one, and is updated later
- **THEN** its syncs go on working, and after the update the text is in the project's note once

### Requirement: Plain-text replacement checks the version
A read of a task, project or note through the REST API SHALL return `body_version`, the greatest clock among its `description`, `notes_doc` and `appends` keys. A `PATCH` that writes `description` with `If-Match` SHALL be refused with 409 `body_changed`, carrying the current version and writing nothing, when the stored version differs, checked in the same transaction as the write. A `PATCH` without `If-Match` SHALL replace the text, except from an `agent` token, whose `PATCH` of a task's or project's `description` SHALL be refused with 400 `invalid_input` naming the header. A write of `description` without `notes_doc` through the REST API or MCP SHALL be refused with 409 `note_ahead` (MCP: tool error `note_ahead`), writing nothing, while the stored `notes_doc` is newer than the stored `description` (the document travelled without its projection), whether or not it carries `If-Match`; the error SHALL say to edit the note in the app or to append. Appends, writes that carry `notes_doc` and devices' sync are not affected. A replacement whose version matches SHALL also set the pending appends of that version to `""` in the same transaction; an append that reached the server later with an older clock SHALL stay pending. An accepted replacement SHALL become the document by the fold-back rule, on whichever device next opens the note, offline included, and all devices converge through the merge rules.

#### Scenario: Version matches
- **WHEN** the CLI reads a note and patches its `description` with `If-Match` set to the version it read, and nothing changed meanwhile
- **THEN** the write is accepted and the next device that opens the note shows the new text as formatted content

#### Scenario: Version is stale
- **WHEN** a device saved an edit to the note after the CLI read it and the CLI then patches with the old version
- **THEN** the response is 409 `body_changed` and the device's edit stays

#### Scenario: Unauthenticated patch
- **WHEN** a request without credentials patches a note's `description` with `If-Match`
- **THEN** the response is 401 `unauthorized` and nothing is written

#### Scenario: A note replacement refuses when the document has newer text
- **WHEN** a note's document was published without its projection and the CLI reads the note and patches its `description` with the version it read
- **THEN** the response is 409 `note_ahead`, nothing is written, and an append to the same note is still accepted

#### Scenario: Assistant patches without the version
- **WHEN** an `agent` token patches a task's `description` without `If-Match`
- **THEN** the response is 400 `invalid_input` saying to send `If-Match` with the version read, and nothing is written
