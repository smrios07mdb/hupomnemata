# Proposal

## Why

The P8b run found that a blocked tab in a browser that has opened the web app before shows the app, not the blocked page. The web app's service worker answers every navigation it does not list with the app shell, and `/hupo/blocked.html` is in none of its lists. The P8c run reproduced it on production (`dev+80b9b55`): with the worker installed, `/hupo/blocked.html#schedule` came back from the worker with the app's title and root element and without the blocked heading. A browser that never opened the app gets the real page.

## What Changes

- The worker answers a navigation under `/hupo/` the way it answers the server's sign-in page: the server's document from the network, sandboxed once refusal is on. The page runs no script, so the sandbox changes nothing it does.
- The path list lives in a fork-only module, `web/src/lib/hupo/swPaths.ts`; `web/src/sw.ts` gains an import and one line that adds the list to its server pages.
- The page's mark is already in the signed file list, so sub-resources need nothing.

Out of scope: the blocked page itself (same path, same reason hashes, still static), the server, the menu bar, every other path the worker handles.

ROADMAP.md: none. This is a Hupomnemata-only change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `hupo-site-block-groups`: the blocked page is shown in a browser that has the web app installed.
