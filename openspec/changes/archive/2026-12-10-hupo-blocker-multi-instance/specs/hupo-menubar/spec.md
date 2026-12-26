## MODIFIED Requirements

### Requirement: Block groups edited in Settings
Settings › Blocking SHALL list each group with its rule summary, an enabled switch and an Edit button, and SHALL let the member add, edit and delete a group inline. A new group SHALL be created with one `Idempotency-Key` per form, reused when Save is pressed again. An edit SHALL send only the fields it changed. Delete SHALL ask inline, never with a browser dialog. A field the server refuses SHALL show the server's message by that field and save nothing. Every control SHALL have an accessible name, and no two fixed controls in Settings SHALL share one: the blocking form's day buttons and hours are Block on <day>, Block from and Block until, apart from the meditation section's <day>, From and To. A group's row SHALL count its sites as 0 sites, 1 site or N sites.

#### Scenario: Add a group
- **WHEN** the member fills the form and presses Save, the first answer is lost and they press Save again
- **THEN** both requests carry the same key and one group is created

#### Scenario: Invalid site
- **WHEN** the server refuses a line of Sites with 400 `invalid_input` naming `domains`
- **THEN** its message shows by Sites and the form stays open

#### Scenario: Delete
- **WHEN** the member presses Delete group, then Delete
- **THEN** the group is deleted after an inline "Delete <name>?"; Keep instead deletes nothing

#### Scenario: Unique names
- **WHEN** Settings shows the meditation section and a group open for editing with a schedule
- **THEN** no fixed control's accessible name appears twice, and the form's Monday button is named Block on Monday

#### Scenario: One site
- **WHEN** a group has one site
- **THEN** its row reads 1 site

### Requirement: Blocked tabs land on the server
The shell SHALL send a blocked tab to `https://hupomnemata.fly.dev/hupo/blocked.html` with the reason as its hash, and SHALL never block a page under `https://hupomnemata.fly.dev/`. The old dashboard's pages SHALL no longer be exempt. The shell SHALL read and block in every running process of a supported browser that has windows, each on its own: a second process with the same bundle id (a headless instance or a second profile) SHALL NOT stop blocking in the user's windows, a write SHALL go to the process its window was read from, and a process that ends between read and write SHALL be skipped without launching anything.

#### Scenario: Old dashboard
- **WHEN** a group blocks `github.io` during a focus
- **THEN** `https://smrios07mdb.github.io/dashboard/` is blocked like any other page of it

#### Scenario: A second process of the browser
- **WHEN** a headless Chrome or a Chrome with another profile runs beside the user's, and the user opens a blocked site
- **THEN** the user's window goes to the blocked page within 10 s, and so does a blocked tab in the second process's windows
