## MODIFIED Requirements

### Requirement: Block groups in the export and the import
`GET /api/v1/export` SHALL carry the account's block groups as `block-groups`, deleted ones as tombstones, and importing an account's own export SHALL restore them with their fields and ids, a tombstone as deleted. An account with end-to-end encryption SHALL restore them the same way: they are plain text by design, so its device uploads them with the structure.

#### Scenario: Export
- **WHEN** an account with two live groups and one deleted group exports
- **THEN** `block-groups` holds all three, the deleted one with `deleted_at` set

#### Scenario: Own-export import
- **WHEN** a fresh account imports that export
- **THEN** it has two live groups with the same ids, names, domains, triggers and schedule, and the third answers 404 and is a tombstone in its export

#### Scenario: Import into an encrypted account
- **WHEN** a member with end-to-end encryption imports their JSON export with two groups
- **THEN** both groups are back with their names, sites, triggers and schedule, and the preview names them
