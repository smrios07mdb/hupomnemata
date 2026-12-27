# Open files added after the backup you went back to

## Why

After a restore from a backup, files added since then were listed but did not open, although they were still on the disk. Devices send such an entry again without `uploaded_at`, which only the server writes, and they no longer hold the bytes. The server did not look for the file.

The upload route also marked an attachment uploaded whenever a file was stored under its id, without comparing size or digest.

## What Changes

- A sync that sends an entry whose stored file has its size and digest marks it uploaded.
- The upload route compares size and digest before marking a stored file uploaded.
- The web app says "Missing on the server" on an uploaded file, comment files included, that the server no longer has, and "Not on the server" on one no device has sent for a day.
- A copy and its original sent after a restore are accepted in any order.

No data change, no new op field, no route, no environment variable. ROADMAP.md: none (bug fix).

## Capabilities

### Modified Capabilities

- `attachments`: Upload of file bytes; a sent entry claims its stored file.
