# Design

## Context

`web/src/index.css` has one font token, `--font-sans` (line 72): `var(--ot-font, "OpenTodo Inter", …)`. A theme sets `--ot-font` through `themeCss()` (`web/src/lib/theme/apply.ts:60`), and `ThemePreview.tsx:25` does the same for its preview. None of the 16 built-in themes in `web/src/lib/theme/builtin/` sets a font, and Branding has no font setting. Monospace uses Tailwind's default `--font-mono`, which the repo never overrides.

Headings have no font token. `--text-display`, `--text-h1` and `--text-h2` (`index.css:150-152`) are Tailwind 4.3.5 type-scale tokens, which carry size, line-height, letter-spacing and weight but never a family. Components apply them as the utilities `text-display`, `text-h1` and `text-h2`. No element combines one of them with `font-sans`, `font-mono` or `font-serif` (grep: 0).

## Goals / Non-Goals

**Goals:**
- Newsreader for the three largest type steps and IBM Plex Mono for `font-mono`, without editing components.
- Keep the fork's footprint in upstream files to one line.

**Non-Goals:**
- `text-h3`, `text-title`, bare `h1`/`h2` elements, and the focus and display-mode titles `.focus-title` and `.display-title`, which copy a step's size with `@apply` and stay Inter.
- Italic, extra weights of IBM Plex Mono, and non-Latin subsets.

## Decisions

**D1 Headings: an unlayered rule on the utility classes.** `web/src/brand/fonts.css` sets `.text-display, .text-h1, .text-h2` (each `:not(.font-sans, .font-mono, .font-serif)`) to `font-family: var(--ot-font, "Newsreader", "OpenTodo Inter", ui-sans-serif, system-ui, sans-serif)`. Inter after Newsreader means that non-Latin heading text renders as it does today. Tailwind emits utilities in `@layer utilities`, so an unlayered rule wins without `!important`. Through `var(--ot-font, …)`, a theme's font still wins. Rejected alternatives: editing the heading components (many files, conflicts on every upstream merge); a `--text-*--font-family` token (Tailwind doesn't support one); targeting `h1`/`h2` elements (they carry many sizes, and the decision excludes them).

**D2 Mono: override `--font-mono` at `:root`.** `.font-mono` reads `var(--font-mono)`, which Tailwind declares in `@layer theme`, so an unlayered `:root` declaration wins. Value: `"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace`. Themes can't set mono, so there is no interaction with them.

**D3 Vendored woff2 from `@fontsource`, not npm dependencies.** The files are taken from `npm pack` of `@fontsource-variable/newsreader` (variable, Latin, normal style) and `@fontsource/ibm-plex-mono` (400, Latin). They are copied into `web/src/brand/` with each package's OFL text, and the package versions are recorded in `web/src/brand/README.md`. The `@font-face` rules copy fontsource's Latin `unicode-range` and use `font-display: swap`. Vite hashes the files and the service worker precaches them, like Inter.

**D4 One import line.** `web/src/main.tsx` gets `import './brand/fonts.css'` immediately after `import './index.css'`, so the brand sheet comes after the base tokens in the built CSS.

**D5 A new capability, `hupo-brand`.** The brand rules go in a capability of their own instead of a delta to `design-system`, so archiving doesn't touch upstream spec files.

Data model: none. Image size: the two woff2 files, about 100 KB in total, already compressed. Runtime memory: negligible. Interface budget (docs/interface-guide.md): unchanged. No chrome, properties, destinations, scroll regions or shortcuts are added.

## Risks / Trade-offs

- [Upstream renames or drops `text-display`, `text-h1` or `text-h2`] → headings fall back to Inter without an error. Mitigation: the line in `HUPOMNEMATA.md`'s Changes row; check the brand shots after each upstream merge.
- [A user has a different Newsreader or IBM Plex Mono installed locally] → the browser may use it. Accepted: same family, same look.
- [A heading that mixes Latin and other scripts shows Newsreader for the Latin and Inter or the system sans for the rest] → accepted: other scripts render as they do upstream.
- [Newsreader's metrics differ from Inter's] → heading line boxes keep the token line-heights; any wrapping change shows in the before/after shots.
