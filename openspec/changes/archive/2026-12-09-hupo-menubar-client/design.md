# Design

## Context

The old menu bar (`To-Do Dashboard/menubar`, `427bcac`) is a Tauri 2 app whose web view imported the old PWA's modules through `@/` (Supabase client, Dexie repo, Today plan, capture parser). OpenTodo offers none of those modules to an outside client; it offers REST with bearer tokens (`menubar/OPENTODO-CONTRACT.md`).

## Goals / Non-Goals

**Goals:** the same popover (Today, Scratchpad, focus header, Sound, Settings) on OpenTodo data; no runtime import from `web/src`; a Today list that cannot drift silently from the web app's.

**Non-Goals:** a write queue beyond the scratchpad draft; showing habits; P7/P8 work.

## Decisions

- **D1 Self-contained package.** `menubar/` has its own `package.json` and lock file with the old root's versions of the dependencies it uses, and nothing else (no Supabase, Dexie or PWA plugin). Pure helpers it needs (`whenLabel`, `PriorityChip`, `clock`, `cat`, block-group types and `ruleSummary`, the design tokens CSS) are copied into `menubar/src/`, trimmed to what the menu bar uses.
- **D2 Today port, shared vector.** `menubar/src/ot/today.ts` ports the rule; `web/src/lib/hupo/today.vectors.json` holds the cases; `menubar/src/ot/today.test.ts` and `web/src/lib/hupo/today.vectors.test.ts` (importing `views.ts`, `dayLists.ts`, `dates.ts`) both run it. The vector lives under `web/` so `hupo-image.yml` runs it on every push and an upstream change to the rule fails there.
- **D3 Habits out.** `habit: true` tasks are not rows and not counted. The web sidebar badge counts them (contract item 2), so the menu bar count can be lower by the number of habits due.
- **D4 Writes.** `client.ts` sends `Authorization: Bearer`, JSON, and an `Idempotency-Key` on every create; errors are `{error:{code,message}}`; a 401 fires one signed-out event. Check-off is `PATCH completed_at`; undo `PATCH completed_at: null`.
- **D5 Scratchpad keys.** Pressing Send gives each line a key `hupo-sp-<uuid>` saved with the draft (`hup:mb:scratch-keys`). A line leaves the draft only after its create answered 2xx; follow-up calls (labels, reminders, links, spent time) use keys derived from the line's key.
- **D6 Prefs.** `GET /api/v1/export` at sign-in and at most once a day; `day_start` and the four focus fields are stored locally with the web app's defaults and bounds.
- **D7 Keychain in Rust.** `keychain_get/set/clear` (crate `security-framework`) — the token never sits in `localStorage`. The server URL does: `https://hupomnemata.fly.dev`, or `http://127.0.0.1` / `http://localhost` (D10).
- **D8 CSP.** `connect-src ipc: http://ipc.localhost https://hupomnemata.fly.dev http://127.0.0.1:* http://localhost:*`. Another https server would need a CSP change and a rebuild; that is accepted.
- **D9 Ledger kept.** The web view never calls `sessions_ack` or `sessions_clear`; the commands stay in the shell for P7.
- **D10 API calls leave from Rust.** The popover's origin is `tauri://localhost`, and the server's CORS list (`OPENTODO_CORS_ORIGINS`, `ParseOrigin` in `internal/config/cors.go`) accepts only http and https origins, so the web view's own fetch cannot reach the API without an upstream Go change. The client uses `tauri-plugin-http` 2.9.0 (crate and `@tauri-apps/plugin-http`), registered in `lib.rs`, a fourth Rust edit. It is built without default features, so it keeps no cookie jar. `http:default` is granted only in the popover window's capability, with the URL allowlist `https://hupomnemata.fly.dev/*`, `http://127.0.0.1:*/*` and `http://localhost:*/*`. The client refuses any other server before a request. It sends `Authorization: Bearer`, `Content-Type: application/json` and `Idempotency-Key`, and no cookies. The plugin adds `Origin: tauri://localhost` by itself; the server answers bearer requests carrying it normally.

## Data model impact

None. No new fields, no op changes.

## Size and memory

The menu bar's bundle drops Supabase and Dexie. `security-framework` is already in Tauri's dependency tree on macOS. No effect on the container image or server memory.

## Risks

- The day_start and focus prefs come from the export, which grows with the account (contract open item 3).
- A token pasted into the clipboard during sign-in stays there until the user copies something else.
