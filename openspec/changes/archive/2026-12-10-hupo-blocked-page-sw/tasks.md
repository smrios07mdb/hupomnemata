# Tasks

## 1. Worker

- [x] 1.1 `web/src/lib/hupo/swPaths.ts` and the `sw.ts` lines. Verify: `src/lib/hupo/swPaths.test.ts` (the blocked page matches; `/`, `/hupo`, `/t/x`, `/api/v1/tasks`, `/hupomnemata` do not), each case shown red first.

## 2. Gates

- [x] 2.1 `npx tsc --noEmit`; `npx vitest run` in New York, UTC and Tokyo; `npm run build`; `make openspec-validate`; after the deploy, a headless Chromium with the worker installed opens `/hupo/blocked.html#schedule` and gets the blocked page from the network, and `/` still gets the app.
