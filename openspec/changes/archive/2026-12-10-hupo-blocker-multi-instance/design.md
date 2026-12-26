# Design

## Context

`blocker.rs` ran fixed AppleScript templates through `osascript`, the bundle id the only variable in their text. Apple Events to a bundle id go to one process of it. The P8b spike tried, against a second running Chrome: JavaScript for Automation `Application(<pid>)` (resolves the pid back to the bundle id and answered with the user's windows), AppleScript `of machine "eppc://…?pid="` (needs Remote Apple Events, off; hangs), and Apple Events from Rust with a `typeKernelProcessID` target (reads and writes the chosen process). The last is taken.

## Decisions

- **A driver behind the pass.** `pass` and `check` take a `Driver`: `front()` (the frontmost app's pid, from `NSWorkspace`, no Apple Event), `read(browser)` (every process from `NSRunningApplication`, each read on its own) and `write(browser, pid, window, seen, target)`. Tests inject a fake; the app uses `AppleEvents`.
- **Fixed event shapes.** `get id of every window`, `get URL of <tab> of window id N`, `set URL of <tab> of window id N to <blocked page>`, each addressed to one pid. The URL read is compared in memory before the set; the set carries only the blocked page. Nothing is launched: an event to an ended process fails with `-600`.
- **Status per browser.** Ok when any process answered; none running, not running (10 s); else the worst failure (denied, timeout, error: 30 s), so one stuck process does not stop the user's.
- **Front per process.** Only the front window of the process that is the frontmost app counts for an allowance.
- **Names.** The blocking form's day buttons and hours carry `Block on <day>`, `Block from`, `Block until`; meditation keeps `Monday`, `From`, `To`, which the native harness notes use.

## Dependencies

`objc2` 0.6.5 and `objc2-foundation` 0.3.2 (already in `Cargo.lock` through Tauri), and the `libc`, `NSRunningApplication`, `NSWorkspace` features of `objc2-app-kit`. Selectors behind `objc2-core-services` are called through `msg_send!`, so that crate is not added. No change to the server image.
