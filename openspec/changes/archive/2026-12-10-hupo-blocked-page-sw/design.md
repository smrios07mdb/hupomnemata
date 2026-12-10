# Design

## Context

`web/src/sw.ts` sends a GET navigation to `serverDocument` when its path matches `DATA_PATHS` or `SERVER_PAGES`, to the task page for `TASK_PAGES`, and to the app shell (`index.html`) otherwise. `/hupo/blocked.html` matched none of them.

## Decisions

- **Route.** A navigation whose path starts with `/hupo/` is a server page: `serverDocument(event)`, the network's answer, sandboxed (`sandbox allow-forms allow-same-origin`) once refusal is on.
- **Fork-only list.** `HUPO_SERVER_PAGES = [/^\/hupo\//]` in `web/src/lib/hupo/swPaths.ts`. The upstream edit in `sw.ts` is additive: one import line, one comment line and `SERVER_PAGES.push(...HUPO_SERVER_PAGES)` after the upstream declaration, so the upstream line itself is unchanged and the monthly merge keeps it with no conflict.
- **Sub-resources.** `hupo/hupomnemata-mark.svg` (and the page) are in the signed file list (`scripts/app-manifest.mjs` lists all of `dist`), so the worker serves the mark checked from its cache. No `/hupo/` script, worker or stylesheet request is let through.

## Data model

None.

## Size

No dependency; the worker grows by one regular expression.
