# Tasks

## 1. Client

- [x] 1.1 `src/ot/blockGroups.ts` and `client.del`; `ApiError.field`. Verify: `ot/blockGroups.test.ts`.

## 2. App and Settings

- [x] 2.1 `App.tsx`: the groups store behind the blocker, the 5-minute read, writes that read again; sign-out clears the cache. Verify: `App.test.tsx`.
- [x] 2.2 Settings › Blocking editor. Verify: `SettingsView.test.tsx`.

## 3. Shell

- [x] 3.1 `blocker.rs` exempt origin and blocked page. Verify: `cargo test` in `menubar/src-tauri`.

## 4. Gates

- [x] 4.1 `npm run typecheck`; `npx vitest run` in New York, UTC and Tokyo; `npm run build`; `make openspec-validate`.
