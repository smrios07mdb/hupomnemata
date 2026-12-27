## MODIFIED Requirements

### Requirement: Plain-text replacement checks the version
A read of a task, project or note through the REST API SHALL return `body_version`, the greatest clock among its `description`, `notes_doc` and `appends` keys, followed while appends are pending by a mark of their ids, so that the version changes whenever the set of pending appends does. An accepted replacement that names the version SHALL set every pending append to `""` in the same transaction, since its writer read them; one that names no version SHALL leave them pending. A `PATCH` that writes `description` with `If-Match` SHALL be refused with 409 `body_changed`, carrying the current version and writing nothing, when the stored version differs, checked in the same transaction as the write. A `PATCH` without `If-Match` SHALL replace the text, except from an `agent` token, whose `PATCH` of a task's or project's `description` SHALL be refused with 400 `invalid_input` naming the header. A write of `description` without `notes_doc` through the REST API or MCP SHALL be refused with 409 `note_ahead` (MCP: tool error `note_ahead`), writing nothing, while the stored `notes_doc` is newer than the stored `description` (the document travelled without its projection), whether or not it carries `If-Match`; the error SHALL say to edit the note in the app or to append. Appends, writes that carry `notes_doc` and devices' sync are not affected. An accepted replacement SHALL become the document by the fold-back rule, on whichever device next opens the note, offline included, and all devices converge through the merge rules.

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

#### Scenario: An append with an earlier clock changes the version
- **WHEN** a pending append with an earlier clock than the note's `description` arrives
- **THEN** `body_version` differs from the one read before it
