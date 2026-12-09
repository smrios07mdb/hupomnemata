# Proposal

## Why

Hupomnemata, the fork of OpenTodo deployed from the `hupo` branch, needs its own typographic identity: a serif for headings and a matching monospace for code. Body text stays Inter. The change has to stay a thin layer that survives upstream merges.

## What Changes

- Display and page headings (the `text-display`, `text-h1` and `text-h2` steps) render in Newsreader. A theme that sets its own font still wins.
- Monospace text (code, key badges, issue chips, the notes source view) renders in IBM Plex Mono.
- Body, list and control text, the `text-h3` and `text-title` steps, bare `h1`/`h2` elements, and the focus and display-mode titles (`.focus-title`, `.display-title`) stay in Inter.
- Non-Latin heading text falls back to Inter, as it does today.
- Both fonts are bundled with the app as Latin-only woff2 files, with `font-display: swap`. No request goes to another host.
- Everything lives in `web/src/brand/`: the fonts, their SIL Open Font License texts and one style sheet. The only edit to an upstream file is one import line. No new npm dependency.
- Risk: the heading rule targets the `text-display`, `text-h1` and `text-h2` utility class names. If upstream renames them, headings fall back to Inter without an error.

Out of scope: the instance name and logo (runtime Branding settings, a later port chunk); `text-h3`, `text-title` and bare `h1`/`h2` elements; non-Latin subsets; the native apps in `mobile/`; the docs site.

ROADMAP.md: none. This is a Hupomnemata-only change and advances no upstream roadmap item. No new environment variable, no op log change.

## Capabilities

### New Capabilities
- `hupo-brand`: Hupomnemata's brand layer on top of OpenTodo, starting with its heading and monospace typefaces.

### Modified Capabilities

None. The `design-system` requirement "Bundled typeface without network access" still holds. The new fonts are bundled the same way, and the interface typeface (Inter) is unchanged. A new capability keeps upstream's spec files untouched, so upstream merges don't conflict.

## Impact

- New: `web/src/brand/` (`fonts.css`, two woff2 files, `OFL-Newsreader.txt`, `OFL-IBMPlexMono.txt`, `README.md`).
- Changed: one import line in the web app's entry module.
- Bundle: about 100 KB of font files, fetched only when a heading or monospace text is on screen. The first-load JS budget is unchanged.
- No server, API, sync or data model impact.
