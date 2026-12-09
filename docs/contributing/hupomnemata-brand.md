---
title: Hupomnemata brand layer
summary: Where the Hupomnemata fork's fonts live, which type steps they change, and what to check after an upstream merge.
audience: developer
section: Contributing
specs: [hupo-brand]
screens: []
order: 90
---
# Hupomnemata brand layer

This page exists only in the Hupomnemata fork (`HUPOMNEMATA.md`). Its brand layer is in `web/src/brand/`, and `web/src/main.tsx` imports it with one line after `index.css`.

| Text | Typeface | Hook |
| --- | --- | --- |
| `text-display`, `text-h1`, `text-h2` | Newsreader, unless a theme sets a font | `fonts.css` rule on those classes |
| `font-mono` (code, key badges, issue chips) | IBM Plex Mono | `--font-mono` at `:root` |
| Everything else | Inter (unchanged) | `--font-sans` in `index.css` |

Both fonts are Latin-only woff2 files served from the app's own origin, under the SIL Open Font License (`OFL-*.txt` in the same folder).

After merging upstream, check that `text-display`, `text-h1` and `text-h2` still exist. If they are renamed, headings fall back to Inter without an error.
