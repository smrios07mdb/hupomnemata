## MODIFIED Requirements

### Requirement: Block groups in the export and the import
`GET /api/v1/export` SHALL carry the account's block groups as `block-groups`, deleted ones as tombstones, and importing an account's own export SHALL restore them with their fields and ids, a tombstone as deleted. An account with end-to-end encryption SHALL restore them the same way: they are plain text by design, so its device uploads them with the structure. An import SHALL hold a live group to the limits of the routes: one with a value they refuse, or an id that is not 1 to 64 letters, digits and hyphens, SHALL be an error row naming why, names and domains SHALL be stored normalised as the routes store them, a field the file leaves out SHALL get its default, and a new live group past the 50th SHALL be skipped with a reason. The other rows SHALL still be imported.

#### Scenario: Export
- **WHEN** an account with two live groups and one deleted group exports
- **THEN** `block-groups` holds all three, the deleted one with `deleted_at` set

#### Scenario: Own-export import
- **WHEN** a fresh account imports that export
- **THEN** it has two live groups with the same ids, names, domains, triggers and schedule, and the third answers 404 and is a tombstone in its export

#### Scenario: Import into an encrypted account
- **WHEN** a member with end-to-end encryption imports their JSON export with two groups
- **THEN** both groups are back with their names, sites, triggers and schedule, and the preview names them

#### Scenario: Import of a group outside the limits
- **WHEN** an export holds a live group with an 81-character name, 201 domains, the domain `https://x.com/a` or the id `a_b`, next to a valid one
- **THEN** the preview and the job report the first as an error with its reason, and only the valid group is written

#### Scenario: Import past the 50th group
- **WHEN** an account with 30 live groups imports an export holding 30 other live groups
- **THEN** 20 are created and 10 are skipped with a reason, and the account has 50 live groups
