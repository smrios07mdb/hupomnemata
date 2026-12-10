// Hupomnemata P8c (OpenSpec change hupo-blocked-page-sw): addresses the service
// worker leaves to the server. The blocked page (/hupo/blocked.html, served from
// web/public/hupo/, no script) is the server's document, never the app: answered
// with the app shell, a blocked tab showed the app in every browser that had opened
// the web app before (P8b finding). web/src/sw.ts spreads this list into its
// SERVER_PAGES, so a /hupo/ navigation is fetched from the network and sandboxed
// once refusal is on. The page's mark is in the signed file list and needs nothing.
export const HUPO_SERVER_PAGES: RegExp[] = [/^\/hupo\//]
