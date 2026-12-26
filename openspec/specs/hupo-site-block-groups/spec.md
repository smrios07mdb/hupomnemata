# hupo-site-block-groups Specification

## Purpose
Site block groups for the Hupomnemata fork: the `block_group` entity on the server, its REST routes, its place in the export and the import, and the page a blocked tab shows. The menu bar reads, edits and enforces them.

## Requirements

### Requirement: Block groups on the server
The server SHALL keep each account's site block groups as the personal entity `block_group`, written only through the op log. A group SHALL have a name (1 to 80 characters after trimming), a list of 0 to 200 domains, `enabled`, three triggers (`blockInFocus`, `blockOnSchedule`, `dailyLimitOn`), the schedule's ISO weekdays and its `HH:MM` start and end, the allowance's minutes (1 to 1440) and a position. An account SHALL have at most 50 live groups. Each field SHALL converge by last-writer-wins, so two devices editing different fields of one group both keep their edit, and an offline client's later write of one field wins only that field. Enforcement and usage counts are not the server's: the Mac enforces the last list it read.

#### Scenario: Create with defaults
- **WHEN** a signed-in client posts `{"name": "News"}` to `/api/v1/block-groups`
- **THEN** the answer is 201 with `enabled: true`, every trigger off, `domains: []`, `scheduleDays: [1,2,3,4,5]`, `scheduleFrom: "09:00"`, `scheduleTo: "17:00"`, `dailyLimitMinutes: 30`, and a position after every live group

#### Scenario: Create with a key twice
- **WHEN** the same create is posted twice with one `Idempotency-Key`
- **THEN** the first answers 201, the second 200 with `Idempotent-Replayed: true` and the same id, and the account has one group

#### Scenario: Invalid values are refused with the field named
- **WHEN** a create or patch carries an empty or 81-character name, a domain that is not a site address (`x`, `a..b`, `-a.com`, `http://x.com`), 201 domains, a weekday 0 or 8, a time `25:00`, a start equal to the end, or 0 or 1441 minutes
- **THEN** the answer is 400 `invalid_input` whose `error.field` names the field, and nothing is written

#### Scenario: Domains are normalised
- **WHEN** a create carries `["X.com ", "x.com", "www.News.com"]`
- **THEN** the group's domains are `["x.com", "www.news.com"]`

#### Scenario: Overnight schedule
- **WHEN** a create carries `scheduleFrom: "22:00"` and `scheduleTo: "06:00"`
- **THEN** it is accepted as a window past midnight

#### Scenario: The 51st group
- **WHEN** an account with 50 live groups creates another
- **THEN** the answer is 422 `limit_reached` and nothing is written

#### Scenario: Patch one field
- **WHEN** a client patches `{"enabled": false}`
- **THEN** only `enabled` (and `updatedAt`) change

#### Scenario: Delete
- **WHEN** a client deletes a group
- **THEN** the answer is 204, the group answers 404 afterwards, it is missing from the list, and the export carries it as a tombstone

### Requirement: Block group routes are authenticated and personal
Every block group route SHALL require a session or a token. A `read` or `agent` token SHALL read and SHALL NOT write. Another account's group SHALL answer as if it did not exist.

#### Scenario: No credentials
- **WHEN** a request without a session or token reaches any block group route
- **THEN** the answer is 401

#### Scenario: Read token
- **WHEN** a `read` token lists groups and then posts, patches or deletes one
- **THEN** the list answers 200 and each write answers 403 `insufficient_scope` with nothing written

#### Scenario: Another account's group
- **WHEN** user B gets, patches or deletes user A's group by id
- **THEN** each answers 404 and A's group is unchanged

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

### Requirement: No generic write path for block groups
Every request to `/api/v1/block-groups` and `/api/v1/block-groups/{id}` SHALL reach the dedicated handlers, so no write skips their checks.

#### Scenario: A body the generic route would take
- **WHEN** a client posts op field names (`schedule_from`) or an unknown field to a block group route
- **THEN** the answer is 400 and nothing is written

### Requirement: No assistant tool for block groups yet
The server SHALL offer no MCP or assistant tool that reads or writes block groups; one is added with the Krisp plan after P10.

#### Scenario: Tool list
- **WHEN** an assistant lists the MCP tools
- **THEN** no tool names block groups

### Requirement: Blocked page
The server SHALL serve `/hupo/blocked.html` to anyone, signed in or not, as a static page that runs no script and loads nothing from another origin. Its reason line SHALL follow the URL's hash: `#focus`, `#schedule` or `#limit`. A browser that has the web app installed SHALL show the server's blocked page, never the app: the web app's service worker SHALL answer a navigation under `/hupo/` with the server's document, sandboxed once refusal is on, and SHALL keep answering `/` with the app.

#### Scenario: Signed out
- **WHEN** a browser with no session opens `/hupo/blocked.html#focus`
- **THEN** the answer is 200 `text/html`, the page shows "This site is blocked right now" and the focus reason, and makes no request to another origin

#### Scenario: Web app installed
- **WHEN** a browser whose page is controlled by the web app's service worker opens `/hupo/blocked.html#schedule`
- **THEN** the page is the server's blocked page with the schedule reason, not the app, and opening `/` afterwards still shows the app
