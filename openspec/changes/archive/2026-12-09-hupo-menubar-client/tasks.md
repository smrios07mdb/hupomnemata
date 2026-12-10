# Tasks

## 1. Package

- [x] 1.1 Copy `menubar/` from the old repo without build output; add `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `tailwind.config.ts`, `.gitignore`. Verify: `npm ci` and `npm run typecheck` pass in `menubar/`.
- [x] 1.2 Remove every `@/` import; copy the pure helpers the menu bar uses. Verify: `grep -rnE "@/|supabase|dctfspcbkqvvyptddtif|dashboard-caldav-proxy|github\.io/dashboard" src src-tauri/tauri.conf.json` prints nothing.

## 2. OpenTodo client

- [x] 2.1 `src/ot/client.ts`, `keychain.ts`, `prefs.ts`. Verify: `client.test.ts` (bearer, JSON, Idempotency-Key, 401 event, error shape).
- [x] 2.2 `src/ot/today.ts` and the shared vector (at least 20 cases). Verify: `today.test.ts` in menubar and `web/src/lib/hupo/today.vectors.test.ts` in web, in New York, UTC and Tokyo.
- [x] 2.3 Sign-in, Today, check-off, scratchpad, offline cache on the client. Verify: `SignIn.test.tsx`, `checkOff.test.ts`, `ot/scratch.test.ts`, `loadToday.test.ts`, `App.test.tsx`.
- [x] 2.4 No ledger drain. Verify: a test that nothing calls `sessions_ack` or `sessions_clear`.

## 3. Shell

- [x] 3.1 Keychain commands, the server URL argument for Open Hupomnemata, the CSP and build paths. Verify: `cargo test` in `src-tauri`, `npm run build`, `codesign -dv` shows `net.mdblabs.hupomnemata.menubar` and `Hupomnemata Local Signing`.
- [x] 3.2 API calls through `tauri-plugin-http` (D10): plugin registered in `lib.rs`, `http:default` in the popover capability only with the three-origin allowlist, no cookie jar. Verify: `client.test.ts` (refuses another server before any request; uses the injected fetch, not the page's).

## 4. Records

- [x] 4.1 `menubar/README.md`, `changelog.d/Added/hupo-menubar-client.md`, `HUPOMNEMATA.md`. Verify: `make docs-check`, `make repo-check`, `make openspec-validate`, `make deploy-check`.
- [x] 4.2 Native run against the live server with P6 fixtures only. Verify: the counts and server fields recorded in `HUPOMNEMATA.md`.
