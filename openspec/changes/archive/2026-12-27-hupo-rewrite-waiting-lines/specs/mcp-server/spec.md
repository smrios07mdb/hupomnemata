## MODIFIED Requirements

### Requirement: A rewrite names the version it read
`update_tasks` updates and `update_project` SHALL accept `description` only together with `base_version`, the `body_version` that `get_task` or `get_note` returned for that task or project, as `update_note` does for standalone notes. A `description` without it SHALL be the tool error `invalid_input`, whose message says what to send and which tool adds text instead. When the stored version differs, the call SHALL be the tool error `body_changed`, naming the task or project and its current version and telling the assistant to read it again, and nothing in the call SHALL be written. Each note a call rewrites SHALL be checked when planned and again in the transaction that writes it. A task created earlier in the same turn needs no version. The same SHALL hold for the in-app assistant, on the server and on the device, offline included, and for `agent` tokens over REST with `If-Match`. Edits by a person SHALL never be refused by this check, and changes that leave `description` alone need no version. A rewrite that passes the check, by these tools or `update_note`, SHALL take the place of the appended text no device has merged yet: the same transaction SHALL set each such `appends.<id>` to `""`, so no device adds it after the new text. `get_task` SHALL show that text under `untrusted_text.appended`, as `get_note` does. The assistant on a device MAY leave pending the appended text that device could not merge because the note is full.

#### Scenario: Note changed since it was read
- **WHEN** an assistant reads a task's note, the person types in it on a phone that syncs, and the assistant calls `update_tasks` with a new `description` and the old `base_version`
- **THEN** the result is the tool error `body_changed`, the typed text stays, and the message says to read the note again

#### Scenario: Current version
- **WHEN** an assistant rewrites a project's note with the `base_version` it just read and nothing changed meanwhile
- **THEN** the note is replaced and the previous text stays in the project's history

#### Scenario: No version sent
- **WHEN** an assistant calls `update_project` with `description` and no `base_version`
- **THEN** the result is the tool error `invalid_input` naming `base_version` and `get_note`, and nothing is written

#### Scenario: One of several changed
- **WHEN** one call rewrites two tasks and only the first changed since it was read
- **THEN** neither is written and the error names the first

#### Scenario: Append, then tidy
- **WHEN** an assistant appends two lines while the apps are closed, reads the note and rewrites it keeping only one of them
- **THEN** the note shows the new text alone, the kept line once and the removed line not at all, also after a device syncs

#### Scenario: A line arrives with an earlier clock
- **WHEN** a line appended on a device with an earlier clock than the note's text reaches the server after the assistant read the note
- **THEN** the rewrite is the tool error `body_changed` and the line stays

#### Scenario: Waiting lines on a task
- **WHEN** an assistant calls `get_task` on a task with an appended line no device has merged
- **THEN** the line is under `untrusted_text.appended` with its id
