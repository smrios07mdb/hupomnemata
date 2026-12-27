## ADDED Requirements

### Requirement: A sent entry claims its stored file
A restore from a backup leaves files that the restored database does not know as stored, and devices send their entries again without `uploaded_at`. When an account's sync sends an entry of its own file attachment, with its digest, and the file the entry names is stored with the entry's size and digest, the server SHALL set `uploaded_at` in the same exchange. It SHALL NOT claim a file that differs in size or digest, nor for an entry that sync refused, such as one that takes another account's id or names a file its author cannot see. A copy and the original whose file it shares SHALL both be accepted when one request sends them, in whatever order, and a device SHALL send the original no later than the copy. An entry whose file is gone SHALL stay not uploaded. A task's, note's or comment's file that a device holds as uploaded SHALL say that it is missing on the server when the server does not have it, and SHALL stop saying so once the server marks it uploaded again. One that reads not uploaded, with no bytes on the device, SHALL say a day after it was added that it is not on the server and may need to be added again.

#### Scenario: Restored database, file still stored
- **WHEN** a file is added after a backup, the backup is restored, and the author's device syncs
- **THEN** the attachment reads uploaded and the file opens, without the device sending its bytes

#### Scenario: Stored file does not match
- **WHEN** a sent entry states another size or digest than the file stored under its id
- **THEN** the attachment stays not uploaded

#### Scenario: Another account's file
- **WHEN** an account sends an entry that takes another account's attachment id, or names its file, with the right size and digest
- **THEN** the entry is refused and nothing is claimed

#### Scenario: File is gone
- **WHEN** the file is no longer stored and the author's device, which holds no copy, shows the attachment
- **THEN** the item reads "Missing on the server" and opening it says the file is missing

#### Scenario: Copy sent before its original
- **WHEN** a note's file is copied, both rows are added after a backup, and the restored server gets the copy first
- **THEN** both are accepted and both open

#### Scenario: Never arrived
- **WHEN** a device signed in after the restore shows a file added more than a day ago that reads not uploaded
- **THEN** the item reads "Not on the server" and opening it says it may need to be added again

## MODIFIED Requirements

### Requirement: Upload of file bytes
`PUT /api/v1/attachments/{id}/content` SHALL accept the raw bytes of an attachment whose metadata the caller created, as a streamed request body, verify the byte count against the stored size and the digest against the stored digest, and store the file. It SHALL require authentication, SHALL refuse a second upload of an attachment that reads uploaded, SHALL mark an attachment uploaded again without reading the body when its file is already stored, with its size and digest, but it reads not uploaded, SHALL answer 400 `attachment_mismatch` when the stored file has another size or digest, and SHALL enforce the per-file limit and the account quota before reading the body when the length is known.

#### Scenario: Upload after sync
- **WHEN** a device has synced an attachment's metadata and uploads matching bytes
- **THEN** the response is 204, the file is stored, and the attachment's `uploaded_at` is set

#### Scenario: Anonymous request
- **WHEN** a request without credentials sends bytes to the content route
- **THEN** the response is 401 `unauthorized` and nothing is stored

#### Scenario: Digest mismatch
- **WHEN** the uploaded bytes do not hash to the stored digest or their count differs from the stored size
- **THEN** the response is 400 `attachment_mismatch`, the temporary file is removed and the attachment stays not uploaded

#### Scenario: Not the author or unknown
- **WHEN** an account uploads bytes for an attachment it did not create, or for an id that does not exist in a scope it can see
- **THEN** the response is 404 `not_found` and nothing is stored

#### Scenario: Stored file, row not uploaded
- **WHEN** the author uploads bytes for an attachment whose file is stored, with its size and digest, but which reads not uploaded
- **THEN** the response is 204 and the attachment, and every copy sharing its file, reads uploaded again

#### Scenario: Already uploaded
- **WHEN** bytes are uploaded for an attachment that already has its file
- **THEN** the response is 409 `already_uploaded` and the stored file is unchanged

#### Scenario: Stored file of another size or digest
- **WHEN** the author uploads bytes for an attachment that reads not uploaded, and the file stored for it has another size or digest
- **THEN** the response is 400 `attachment_mismatch` and the attachment stays not uploaded
