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

## Port progress

| Chunk | Scope | Status | Commit | Notes |
| --- | --- | --- | --- | --- |
| P1 | Fork, `hupo` branch, fork notice, source link | ☑ | `fa7b6b9` | Mac baseline needs a case-sensitive volume and Node 24 (see P2). Known Mac baseline failures: `TestTaskPageLiveRead` (flaky, same-millisecond comment/publish); `link.test.ts` "writes one dark theme / a light and dark pair / every key as the vector" and `deploy-check` "theme-kit/: one module that reads, links and colours themes as the app does" (arm64 zlib deflate bytes differ from the x86 vectors; both decode to the same themes) |
| P2 | Brand fonts | ☑ | `d8ac3b6` | Shots: Settings → Integrations → AI assistants (MCP) |
| P3 | Fly.io account | ☑ | | Fly account (Free plan, card), flyctl 0.5.29; spend alert set by Sergio, not verified by Claude |
| P4 | Menu bar contract check | ☑ | `d3f6649` | `menubar/OPENTODO-CONTRACT.md`. Ran on node@24 via PATH (Homebrew's default `node` is 26.15.0) |
| P5 | Deploy | ☑ | `8820c9f` | Fly app `hupomnemata` (`iad`; `mia` is not offered), image from `hupo-image.yml` to registry.fly.io; B2 backups; restore drill on the Mac. First image run: check 14m13s (web `link.test.ts` passes on x86 Linux), image 2m01s. First backup 37,675 bytes in 426 ms (`opentodo-20261209-215444-85182aa2.tar.gz.enc`); drill restored 3 tasks, server had 3 |
| P6 | Menu bar: client, sign-in, Today, scratchpad | ☐ | | |
| P7 | Menu bar: focus and breathing sessions | ☐ | | |
| P8 | Site block groups | ☐ | | |
| P9 | Migration script and rehearsal | ☐ | | |
| P10 | Production migration | ☐ | | |
| P11 | Calendar cut-over | ☐ | | |
| P12 | Configuration | ☐ | | |
| P13 | Retire the old stack | ☐ | | |
