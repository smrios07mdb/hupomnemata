## ADDED Requirements

### Requirement: Block groups from the server
The menu bar SHALL read the account's block groups from `GET /api/v1/block-groups` after sign-in, at launch when signed in, when the popover is shown, every 5 minutes and after each of its own writes, one read at a time, and SHALL send their rules to the shell's blocker. It SHALL cache each successful read with its account in `hup:mb:block-groups`, SHALL keep the blocker on the cached list when a read fails for any reason but a 401, and SHALL clear the cache on sign-out and on a sign-in as another account.

#### Scenario: Sign-in
- **WHEN** a member with one group signs in
- **THEN** the group is read, cached and its rules reach the blocker

#### Scenario: Server unreachable
- **WHEN** a read fails offline or with a 5xx answer
- **THEN** the blocker gets the cached list

#### Scenario: Token revoked
- **WHEN** a read answers 401
- **THEN** the menu bar signs out and every block is lifted

#### Scenario: Sign-out
- **WHEN** the member signs out
- **THEN** the cached list is removed and the blocker gets the disabled configuration

### Requirement: Block groups edited in Settings
Settings › Blocking SHALL list each group with its rule summary, an enabled switch and an Edit button, and SHALL let the member add, edit and delete a group inline. A new group SHALL be created with one `Idempotency-Key` per form, reused when Save is pressed again. An edit SHALL send only the fields it changed. Delete SHALL ask inline, never with a browser dialog. A field the server refuses SHALL show the server's message by that field and save nothing. Every control SHALL have an accessible name.

#### Scenario: Add a group
- **WHEN** the member fills the form and presses Save, the first answer is lost and they press Save again
- **THEN** both requests carry the same key and one group is created

#### Scenario: Invalid site
- **WHEN** the server refuses a line of Sites with 400 `invalid_input` naming `domains`
- **THEN** its message shows by Sites and the form stays open

#### Scenario: Delete
- **WHEN** the member presses Delete group, then Delete
- **THEN** the group is deleted after an inline "Delete <name>?"; Keep instead deletes nothing

### Requirement: Blocked tabs land on the server
The shell SHALL send a blocked tab to `https://hupomnemata.fly.dev/hupo/blocked.html` with the reason as its hash, and SHALL never block a page under `https://hupomnemata.fly.dev/`. The old dashboard's pages SHALL no longer be exempt.

#### Scenario: Old dashboard
- **WHEN** a group blocks `github.io` during a focus
- **THEN** `https://smrios07mdb.github.io/dashboard/` is blocked like any other page of it
