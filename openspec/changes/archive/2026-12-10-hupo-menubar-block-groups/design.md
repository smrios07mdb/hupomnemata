# Design

## Context

The server has `block_group` and `/api/v1/block-groups` (change `hupo-site-block-groups`, deployed before any menu bar write). The menu bar's `blocker.ts`, `blockSchedule.ts` and `BlockGroup` keep JS days (0 = Sunday), as the old dashboard did.

## Decisions

- **One boundary for days.** `src/ot/blockGroups.ts` maps ISO 1–7 to JS 0–6 (7 ↔ 0) on every read and write; nothing else changes shape. `userId` is `/me`'s id.
- **The blocker reads.** `createBlockerSync`'s `listGroups` is the groups store's `read`, so every existing sync point (sign-in, launch, show, pomodoro event, refresher tick) reads too; a 5-minute interval and every write add a sync. A read in flight is shared.
- **Cache with owner.** `hup:mb:block-groups` holds `{readAt, owner, groups}`. A failed read (network, 5xx) answers the cached list; offline at launch, before `/me` answers, the cached list too (sign-out cleared any other account's). A cache of another owner is removed before the first read for the new one.
- **Patch only what changed.** An edit sends the fields that differ from the group it opened, so per-field LWW keeps a concurrent change to another field.
- **Editor in Settings.** Inline, in the menu bar's `mb-*` style, with an accessible name on every control; no `window.confirm`.
