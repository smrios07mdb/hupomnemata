# Tasks

## 1. Server facts

- [x] 1.1 Pin the time-entry `Idempotency-Key` with a fork-only test. Verify: `go test ./internal/httpapi -run TestHupoTimeEntry -count=1`.

## 2. Shell

- [x] 2.1 `snapshot_json` carries `startedAt`; a break records its start. Verify: `cargo test` in `menubar/src-tauri`.

## 3. Web view

- [x] 3.1 `src/ot/hosts.ts`: find or create "Focus (no task)" and "Breathe". Verify: `ot/hosts.test.ts`.
- [x] 3.2 `src/ot/live.ts`: segments, `/running` checks, retries, crash recovery. Verify: `ot/live.test.ts`.
- [x] 3.3 `src/ot/drain.ts`: plan and runner, ack rule, account change. Verify: `ot/drain.test.ts`.
- [x] 3.4 Pomodoro lengths from `user_prefs`; Settings › Focus read-only. Verify: `pomodoroPrefs.test.ts`, `SettingsView.test.tsx`.
- [x] 3.5 `App.tsx` triggers, sign-in, sign-out, toast. Verify: `App.test.tsx`; `npx vitest run` in New York, UTC and Tokyo; `npm run typecheck`; `npm run build`.

## 4. Records

- [x] 4.1 `menubar/README.md`, `menubar/OPENTODO-CONTRACT.md`, `changelog.d/Added/hupo-menubar-sessions.md`, `HUPOMNEMATA.md`. Verify: `make docs-check`, `make repo-check`, `make openspec-validate`, `make deploy-check`.
- [x] 4.2 Native run against the live server with P7 fixtures only. Verify: the counts and server fields recorded in `HUPOMNEMATA.md`.
