# Sync keeps every change after an update or a long offline spell

## Why

Two faults lost changes with no message:

- An app that does not know an entity kind skips its operations, and its cursor passes them. After its update it never fetched them.
- The server takes 60 new comments a minute from one account and refuses the rest with `rate_limited`. The app treated that as a verdict and dropped them.

## What Changes

- **D1.** The device records the kinds it knows. After an update that adds kinds, it sends `pastKinds` with the ordinary exchange and gets the past operations of those kinds only, page by page, once. A device that recorded nothing yet asks for the kinds added since this fork's first build.
- **D2.** A comment refused with `rate_limited` is held like a change over a server limit, and sent again when the minute is over. Later new comments wait behind it, and so do edits, deletions and files of a waiting comment. The server refuses the rest of a request once it refused one comment in it, so the order holds.

`pastKinds` is an optional field on both sides of `POST /api/v1/sync`: an older app does not send it and an older server ignores it. The limit stays at 60 a minute. No new route, no op schema change, no environment variable, no change to the look.

Out of scope: comments an older app already dropped, and an older app's own handling of `rate_limited`. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `offline-first-sync`: Kinds new in an app update are fetched once (new); Comments over the limit wait on the device (new); A refusal on an unknown field keeps the change on the device.
