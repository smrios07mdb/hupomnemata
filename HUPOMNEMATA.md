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

## Port progress

| Chunk | Scope | Status | Commit | Notes |
| --- | --- | --- | --- | --- |
| P1 | Fork, `hupo` branch, fork notice, source link | ☑ | `fa7b6b9` | Mac baseline needs a case-sensitive volume and Node 24 (see P2). Known Mac baseline failures: `TestTaskPageLiveRead` (flaky, same-millisecond comment/publish); `link.test.ts` "writes one dark theme / a light and dark pair / every key as the vector" and `deploy-check` "theme-kit/: one module that reads, links and colours themes as the app does" (arm64 zlib deflate bytes differ from the x86 vectors; both decode to the same themes) |
| P2 | Brand fonts | ☑ | `d8ac3b6` | Shots: Settings → Integrations → AI assistants (MCP) |
| P3 | Fly.io account | ☑ | | Fly account (Free plan, card), flyctl 0.5.29; spend alert set by Sergio, not verified by Claude |
| P4 | Menu bar contract check | ☑ | `d3f6649` | `menubar/OPENTODO-CONTRACT.md`. Ran on node@24 via PATH (Homebrew's default `node` is 26.15.0) |
| P5 | Deploy | ☐ | | |
| P6 | Menu bar: client, sign-in, Today, scratchpad | ☐ | | |
| P7 | Menu bar: focus and breathing sessions | ☐ | | |
| P8 | Site block groups | ☐ | | |
| P9 | Migration script and rehearsal | ☐ | | |
| P10 | Production migration | ☐ | | |
| P11 | Calendar cut-over | ☐ | | |
| P12 | Configuration | ☐ | | |
| P13 | Retire the old stack | ☐ | | |
