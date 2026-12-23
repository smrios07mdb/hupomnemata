# Design

## Context

The app keeps its preferences in the `user_prefs` row. Sign-in, email, tokens, backups, sharing and encryption are stored elsewhere.

## Goals / Non-Goals

Goals: no secret or private text can be returned, now or after an upstream merge. Non-goals: settings of the server.

## Decisions

### D1: two lists, both written by hand
`get_settings` returns named fields only. It leaves out text the person wrote (priority names, saved queries, billing snippets, allowed app links), ids and orders, and the app's own marks. A test fails when `user_prefs` gains a field that is in neither list, so a merge has to decide.

### D2: the app's own limits
The Today limit is a whole number from 0 to 20 (`internal/closedlist`), day start any time the app reads (00:00 to 06:00, so a stored 03:30 can be written back; Settings offers whole hours), week start and time format one of the values Settings offers. A stored value the app cannot use reads as the app reads it.

### D3: undo
Preferences have no history page. The result gives each previous value, which can be written back; the write is an op with the assistant's device and an `agent.write` audit event, like Favourites.

## Data model

None.

## Risks / Trade-offs

- A token limited to chosen workspaces gets neither tool: settings are the whole account's.
