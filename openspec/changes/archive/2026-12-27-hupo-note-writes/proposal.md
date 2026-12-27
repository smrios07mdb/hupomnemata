# An assistant's note writes keep what you type

## Why

When an assistant changed a task's or project's note while the person typed in it, only one of the two texts was left:

- Adding a line to a project note rewrote the whole note. Tasks and standalone notes already had a safe append.
- Rewriting a whole task or project note replaced text the assistant had never seen. Standalone notes already refused that.

## What Changes

- Projects take pending appends (`appends.<id>`), and `append_description` writes one. Routines that add to a project note do too.
- `update_tasks` and `update_project` take `description` only with `base_version`. An old version is refused with `body_changed`, a missing one with `invalid_input`. `agent` tokens over REST send `If-Match`.
- `get_task` returns `body_version` and the lines no device merged yet.
- An accepted rewrite also replaces those lines, so they do not come back below it. This holds for every write that names its version, standalone notes and `ot` included.
- One call can check the versions of several notes.
- An app that received a project append before it knew them merges it after its update.

The op schema grows by one field family and loses nothing. A project read over REST and in the export carries `appends`. No route, no environment variable, no change to the look. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `mcp-server`: Project note in write tools; Encrypted accounts and the completed tool set; A rewrite names the version it read (new).
- `rich-text-editing`: Appended text merges into the document; Plain-text replacement checks the version.
