# Proposal

## Why

The P8 run found that the menu bar's blocker addresses each browser by bundle id (`tell application id "com.google.Chrome"`). When a second process with that bundle id runs, a headless Chrome of a developer tool or a second profile, the event goes to one of them, the user's windows are never read and blocking silently stops, in the daily app too. The P8b run reproduced it on the installed build: with a headless or a second windowed Chrome running, an example.com window stayed unblocked for 20 s; without one it was blocked in about 2 s. The same run pressed the meditation section's weekday buttons instead of the blocking form's, because both share their names, and Settings read "1 sites".

## What Changes

- The blocker finds every running process of each installed browser and reads and writes each on its own, by process id: windows, the front window and the writes are per process; a write goes to the process its window was read from; a process that ended between read and write is skipped without launching anything. One process per browser behaves as before. Back-offs stay per browser.
- The browser calls become Apple Events addressed by process id, sent from the app (`appleevents.rs`), since neither AppleScript nor JavaScript for Automation can address one process of several with the same bundle id. No new package: `objc2` and `objc2-foundation` are added as direct dependencies at the versions Tauri already locks.
- The blocking form's controls are named Block on Monday … Block on Sunday, Block from and Block until; every fixed control in Settings has a unique accessible name. Meditation keeps its names.
- A group row reads 0 sites, 1 site, N sites.

Out of scope: the browser table (Chrome, Safari, Brave, Edge), the server, the web app.

ROADMAP.md: none. This is a Hupomnemata-only change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-menubar`: blocking holds in every process of a supported browser; Settings controls have unique names.
