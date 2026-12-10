# Hupomnemata

Hupomnemata is a modified version of [OpenTodo](https://github.com/OpenTodoApp/OpenTodo),
a free, open-source to-do app licensed under the AGPL-3.0. OpenTodo's licence and
copyright notices are kept unchanged (`LICENSE`). This fork is also AGPL-3.0-only.

- Upstream: https://github.com/OpenTodoApp/OpenTodo
- This fork: https://github.com/smrios07mdb/hupomnemata
- Based on: OpenTodo v1.17.2 (`3e627c7`)

## Branches

- `main`: an unmodified mirror of upstream `main`.
- `hupo`: the deployed branch. Upstream release tags are merged into it.

## Changes from upstream

| Date | Change | Where |
| --- | --- | --- |
| 2026-12-09 | Fork notice; the app's Source code link points to this fork | `HUPOMNEMATA.md`, `web/src/app/SettingsView.tsx` |
| 2026-12-09 | Brand fonts: Newsreader for the `text-display`, `text-h1` and `text-h2` steps, IBM Plex Mono for mono, body stays Inter (`hupo-brand-fonts`). If upstream renames those classes, headings fall back to Inter silently | `web/src/brand/`, one import line in `web/src/main.tsx`, `openspec/specs/hupo-brand/`, `changelog.d/Changed/hupo-brand-fonts.md` |
| 2026-12-09 | Menu bar app moved into the fork on OpenTodo's REST API (`hupo-menubar-client`): token sign-in (Keychain), Today, check-off with Undo, scratchpad. Self-contained package, nothing upstream edited; the Today rule is a port pinned by a vector shared with `web/src/lib/dayLists.ts` | `menubar/`, `web/src/lib/hupo/`, `openspec/specs/hupo-menubar/`, `docs/contributing/hupomnemata-menubar.md`, `changelog.d/Added/hupo-menubar-client.md` |

## Deploy

- Config: `hupo/fly.toml` (app `hupomnemata`, region `iad`, https://hupomnemata.fly.dev). One machine, 256 MB shared-cpu-1x, one 1 GB volume, no dedicated IPv4.
- Image: `.github/workflows/hupo-image.yml` tests every push to `hupo` and pushes `registry.fly.io/hupomnemata:<full sha>` (and `:hupo`). It never deploys.
- Deploy from the Mac, once `hupo-image.yml` is green for that SHA: `fly deploy -c hupo/fly.toml --image registry.fly.io/hupomnemata:<full sha> --ha=false`.
- Keychain items (account `hupomnemata`): `hupo-owner-password`, `hupo-backup-passphrase`, `hupo-b2-bucket`, `hupo-b2-endpoint`, `hupo-b2-key-id`, `hupo-b2-app-key`. Check each has a value (an item can exist and be empty), printing lengths only:

  ```sh
  for s in hupo-owner-password hupo-backup-passphrase hupo-b2-bucket hupo-b2-endpoint hupo-b2-key-id hupo-b2-app-key; do
    n=$(security find-generic-password -a hupomnemata -s "$s" -w 2>/dev/null | tr -d '\n' | wc -c | tr -d ' ')
    echo "$s $n"   # 0 means missing or empty
  done
  ```
- Actions secret `FLY_API_TOKEN`: Fly deploy token `hupo-image`, expires 2027-12-09.
- Backups: Backblaze B2 bucket `hupomnemata-backups-ovcitl`, prefix `hupomnemata`, daily 08:00 UTC, keep 7, encrypted.
- Settings → About reads **Self-built**: the image has no web signing key, so updates are not signature-checked.
- Every upstream workflow is disabled in the fork (`disabled_manually`); only `hupo-image.yml` runs.

### Decisions (P5)

- Registry: Fly's (`registry.fly.io/hupomnemata`) with a Fly deploy token, not GHCR (a first GHCR push is private and only the GitHub UI can make it public).
- Config in `hupo/fly.toml`, not `deploy/hupomnemata/`: `scripts/deploy-check.mjs` fails on any `deploy/<folder>` without an upstream checker.
- The workflow builds and pushes only; deploys run from the Mac with an explicit SHA, so a push never changes the live server.
- Unsigned web app (Self-built), accepted.
- Restore drill on the Mac with `bin/opentodo restore` at the deployed commit into a throwaway data dir, not a scratch Fly volume.
- Backup time 08:00 UTC (about 03:00 in New York).
- Region `iad`: `mia` is not offered by `fly platform regions`.
- The `check` job builds the web app (`scripts/ci-web-build.sh`) before `go test ./...`: `internal/web` embeds `dist`.
- `superfly/flyctl-actions` is pinned to tag `1.6` (`ed8efb3`, same commit as `v1`) with the comment `# v1.6.0`: the repo check wants vX.Y.Z and the tag has no patch number.
- API writes with the session cookie send `Origin: https://hupomnemata.fly.dev`: a cookie write without a JSON body (logo upload, `backups/test`, `backups/run`) is refused with `bad_origin` otherwise.

### Decisions (P6)

- Sign-in is a server URL and a pasted full API token (token `hupo-menubar`, Keychain item `hupo-menubar-token`). The app keeps it in the Keychain, service `net.mdblabs.hupomnemata.menubar`, account `api-token`, through Rust commands (`security-framework`) that answer the popover window only. A read token is refused; any 401 returns to sign-in with "Token no longer valid".
- `menubar/` is a self-contained package (own `package.json`, lockfile, Vite, Tailwind, TS config). There are no `@/` imports, nothing is imported from `web/src` at runtime, and no upstream build file or the Makefile is edited.
- The Today rule is ported to `menubar/src/ot/today.ts`. `web/src/lib/hupo/today.vectors.json` (27 Today cases, 7 day-start cases) runs against both the port and the web functions.
- Habits (`habit: true`) are left out of the rows and the tray count. The web Today badge counts them.
- Check-off is `PATCH completed_at`, with a 5 s Undo. When `keep_open_subtasks` is false, open subtasks complete with the parent and reopen on Undo. Recurring tasks get no Undo.
- Scratchpad: parse, then create, keyed `hupo-sp-<uuid>`. Keys are saved with the draft, and a line leaves the draft only after its 201/200. Labels go as ids in `labels` (`docs/api.md:706`), not `label_ids` (the MCP shape). No project means Inbox.
- Preferences (`day_start`, focus fields) come from `GET /api/v1/export` at sign-in and at most once a day. Pomodoro still uses its local preferences.
- Offline, the last good list is cached and shown with an "Offline" line. There is no write queue beyond the scratchpad draft.
- Block groups get an empty, read-only backend ("Block groups move to the server in P8"). The sessions ledger is not drained, and no code path deletes a row.
- The footer button "Open Hupomnemata" opens the signed-in server. MCP on the server stays off.
- **API calls go through Rust (fourth Rust edit).** The server's CORS parser (`ParseOrigin`, `internal/config/cors.go`) accepts only http and https origins. The popover's origin is `tauri://localhost`, so it cannot be allowed without changing upstream Go, and the web view's own fetch failed the preflight (405).
  - The client uses `tauri-plugin-http` 2.9.0, crate and `@tauri-apps/plugin-http` both. 2.10 needs Tauri 2.13, and Tauri stays at 2.12.5. The crate is built without default features, so it has no cookie jar.
  - `http:default` is granted in the popover's capability only, with the allowlist `https://hupomnemata.fly.dev/*`, `http://127.0.0.1:*/*`, `http://localhost:*/*`. The client refuses any other server before a request.
  - The plugin adds `Origin: tauri://localhost` itself. The server answers bearer requests with it normally; no `bad_origin` was seen.
- CSP `connect-src` is `ipc: http://ipc.localhost https://hupomnemata.fly.dev http://127.0.0.1:* http://localhost:*`; devCsp adds port 1421. No Supabase or Vercel origin is left.
- `docs/contributing/hupomnemata-menubar.md` is added: docs-check wants every spec listed by a page under `docs/`. It is the one `docs/` file P6 touches, which widens the P6 acceptance list by that path.
- System Events names the process `hupomnemata-menubar`, not `Hupomnemata` (see `menubar/README.md`).

## Port progress

| Chunk | Scope | Status | Commit | Notes |
| --- | --- | --- | --- | --- |
| P1 | Fork, `hupo` branch, fork notice, source link | ☑ | `fa7b6b9` | Mac baseline needs a case-sensitive volume and Node 24 (see P2). Known Mac baseline failures: `TestTaskPageLiveRead` (flaky, same-millisecond comment/publish); `link.test.ts` "writes one dark theme / a light and dark pair / every key as the vector" and `deploy-check` "theme-kit/: one module that reads, links and colours themes as the app does" (arm64 zlib deflate bytes differ from the x86 vectors; both decode to the same themes) |
| P2 | Brand fonts | ☑ | `d8ac3b6` | Shots: Settings → Integrations → AI assistants (MCP) |
| P3 | Fly.io account | ☑ | | Fly account (Free plan, card), flyctl 0.5.29; spend alert set by Sergio, not verified by Claude |
| P4 | Menu bar contract check | ☑ | `d3f6649` | `menubar/OPENTODO-CONTRACT.md`. Ran on node@24 via PATH (Homebrew's default `node` is 26.15.0) |
| P5 | Deploy | ☑ | `8820c9f` | Fly app `hupomnemata` (`iad`; `mia` is not offered), image from `hupo-image.yml` to registry.fly.io; B2 backups; restore drill on the Mac. First image run: check 14m13s (web `link.test.ts` passes on x86 Linux), image 2m01s. First backup 37,675 bytes in 426 ms (`opentodo-20261209-215444-85182aa2.tar.gz.enc`); drill restored 3 tasks, server had 3 |
| P6 | Menu bar: client, sign-in, Today, scratchpad | ☑ | `b6be939` | Native run `p612091847`, new build launched by path, old app parked and restored byte-for-byte, ledger absent before and after. Sign-in by AX and paste stored the Keychain item. Tray `7`; rows Earlier E, then B, A, G, I, C, D (F, H, I1 absent). A: tick completed, Undo reopened. G: no Undo, due moved to the next day, plus one completed occurrence record. I: I1 completed with it, Undo reopened both. Scratchpad: 3 Inbox tasks, S1 due tomorrow 15:00, p1, 30 min, draft empty. Sign-out removed the Keychain item; signed in again. 14 P6 tasks deleted, 0 left. Image run `48450880792`: check 14m25s, image 1m59s. Not deployed |
| P7 | Menu bar: focus and breathing sessions | ☐ | | |
| P8 | Site block groups | ☐ | | |
| P9 | Migration script and rehearsal | ☐ | | |
| P10 | Production migration | ☐ | | |
| P11 | Calendar cut-over | ☐ | | |
| P12 | Configuration | ☐ | | |
| P13 | Retire the old stack | ☐ | | |
