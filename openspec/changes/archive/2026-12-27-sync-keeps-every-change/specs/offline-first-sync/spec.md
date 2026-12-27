## MODIFIED Requirements

### Requirement: A refusal on an unknown field keeps the change on the device
The client SHALL announce `invalid_ops`. It SHALL keep an operation the server refused with reason `unknown_field`: the row SHALL keep its value, the change SHALL count as pending, and it SHALL be offered again with the changes a server limit holds. A held change, of either kind, SHALL be dropped instead of offered again once its field was written again since (the row's clock for the field wins over the change's under the last-writer-wins rule, whether the newer write was made on this device or pulled from another). A held change whose row is in the Trash SHALL stay held and SHALL NOT be offered while the row is there; once the row is restored it SHALL be offered again. A held change of `deleted_at` itself SHALL be offered as before. A comment or file the server has never received SHALL be offered whole even when it was deleted meanwhile. The rest of the outbox SHALL keep syncing. While such a change is held, the sync status SHALL show the error state with a sentence that says a change could not be accepted and stays on the device. An operation refused with reason `invalid` SHALL end like any refused change: it SHALL NOT be held or offered again, the field SHALL take the server's value, or its default when the server has none, and the not-accepted notice SHALL say that the server could not accept the value.

#### Scenario: One change the server cannot accept
- **WHEN** the server refuses one of two edits with reason `unknown_field`
- **THEN** both tasks keep their edited values, the other edit is synced, the status shows the error with that sentence and one pending change, and the held edit is sent again a minute later

#### Scenario: Accepted later
- **WHEN** a held change is sent again and the server now accepts it
- **THEN** the status returns to synced and nothing is pending

#### Scenario: A value the server will never accept
- **WHEN** the server refuses an edit of a task's title with reason `invalid` and sends its stored title
- **THEN** the task shows the stored title, nothing is pending or offered again, the status reads synced, and a notice says one change was not accepted because the server could not accept the value

#### Scenario: Written again before it is accepted
- **WHEN** a held change of a task's title is waiting and the user edits the title again, and the server applies the new edit
- **THEN** the held change is not offered again, and once nothing else is held the status returns to synced

#### Scenario: Held while in the Trash
- **WHEN** a held change of a task's title is waiting, the task is moved to the Trash and later restored
- **THEN** the change is not offered while the task is in the Trash, the task keeps its edited title, and after the restore the change is offered again with the next retry

## ADDED Requirements

### Requirement: Kinds new in an app update are fetched once
The client SHALL record the entity kinds it knows. When an app update adds kinds, the client SHALL ask, with its ordinary authenticated exchange, for the operations of only those kinds recorded up to its cursor, and SHALL keep its cursor where it is. The server SHALL answer in bounded pages, once the regular pull has nothing more, with only operations the caller can see. The client SHALL continue after the last page it applied, also after a restart, and SHALL not ask again once it has them all. The operations SHALL converge like any others: a newer value on the device wins. Offline, the request waits for the next exchange. An exchange between a client or server without this addition and one with it SHALL work as before.

#### Scenario: Goals added while a tablet ran the old app
- **WHEN** a tablet running an app without goals syncs past two goals made on a laptop, and the tablet's app is then updated
- **THEN** its next exchange brings both goals, its other data is not fetched again, and later exchanges do not ask for goals again

#### Scenario: Connection lost between pages
- **WHEN** the connection drops after the first page and returns
- **THEN** the device continues after that page and ends with every item

#### Scenario: Older server
- **WHEN** the server ignores the request for past kinds
- **THEN** the exchange completes as before and the device asks again with a later exchange

#### Scenario: Another account's items
- **WHEN** a device asks for the past operations of a kind another account also has
- **THEN** it receives only those in its own data and in projects shared with it

#### Scenario: Not signed in
- **WHEN** a request for past kinds carries no valid session or token
- **THEN** the server answers 401 and sends no operation

### Requirement: Comments over the limit wait on the device
The server SHALL accept 60 new comments a minute from one account and refuse further ones with reason `rate_limited`; once it refused one in a request, it SHALL refuse the later new comments of that request too. The client SHALL keep a comment refused with that reason, count it as pending, and send it again when the minute is over, without an action by the user. While a new comment waits, later new comments SHALL wait behind it, and edits, deletions and files of a waiting comment SHALL wait with it; all other changes SHALL keep syncing. Waiting comments SHALL survive a restart, and each SHALL be stored once, in the order written. Offline, they stay on the device.

#### Scenario: 150 comments after a flight
- **WHEN** a device sends 150 comments written offline
- **THEN** the server has the first 60 at once, 120 after a minute and all 150 after another, in the order written, and no notice says a change was not accepted

#### Scenario: Edited while it waits
- **WHEN** a waiting comment is edited and gets a file
- **THEN** the comment arrives in its turn with the edited text and the file

#### Scenario: Newer file while a comment waits
- **WHEN** a waiting comment has a file and the user adds a newer photo to a task
- **THEN** the photo is uploaded at once, and the comment's file is sent only after its comment

#### Scenario: Answer lost
- **WHEN** the server stored comments but its answer did not arrive, and the device sends them again
- **THEN** each comment is stored once
