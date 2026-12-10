# Tasks

## 1. Shell

- [x] 1.1 `appleevents.rs`: Apple Events by pid, fixed shapes; `blocker.rs` reads and writes every process through a `Driver`. Verify: `cargo test` in `menubar/src-tauri` (two processes, both written, an ended process skipped, front per process, back-offs per browser, events by pid with no URL but the blocked page).

## 2. Settings

- [x] 2.1 Blocking form names `Block on <day>`, `Block from`, `Block until`; `1 site`. Verify: `SettingsView.test.tsx` (unique names, site count).

## 3. Gates

- [x] 3.1 `npm run typecheck`; `npx vitest run` in New York, UTC and Tokyo; `npm run build`; `make openspec-validate`; native run with a headless and a second windowed Chrome.
