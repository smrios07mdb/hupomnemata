# Tasks

## 1. Fonts and licences

- [x] 1.1 `npm pack @fontsource-variable/newsreader @fontsource/ibm-plex-mono` in a temp dir, and copy the Newsreader variable Latin normal woff2 and the IBM Plex Mono 400 Latin woff2 into `web/src/brand/`. Verify: both files exist, `file` reports woff2 (Web Open Font Format 2), and `git diff --stat web/package.json web/package-lock.json` is empty.
- [x] 1.2 Copy each package's OFL text to `web/src/brand/OFL-Newsreader.txt` and `web/src/brand/OFL-IBMPlexMono.txt`. Verify: both start with the copyright line and contain "SIL OPEN FONT LICENSE Version 1.1".
- [x] 1.3 Write `web/src/brand/README.md`: what the folder is, that it is Hupomnemata-only, and the package versions. Verify: the file exists.

## 2. Style sheet and import

- [x] 2.1 Write `web/src/brand/fonts.css`: two `@font-face` rules (Latin `unicode-range`, `font-display: swap`), the `:root` `--font-mono` override, and the heading rule on `.text-display, .text-h1, .text-h2` (`:not(.font-sans, .font-mono, .font-serif)`), as in design D1 and D2. Verify: `npm run build` in `web/` passes and the built CSS contains both families.
- [x] 2.2 Add `import './brand/fonts.css'` after `import './index.css'` in `web/src/main.tsx`. Verify: `git diff --stat fa7b6b9 -- ':!web/src/brand' ':!openspec' ':!changelog.d' ':!HUPOMNEMATA.md'` shows one file, one insertion.
- [x] 2.3 In the running app (`make dev`), read the computed `font-family` of a `text-h1` heading, a body element and a `font-mono` element. Verify: they resolve to Newsreader, OpenTodo Inter and IBM Plex Mono, and the network panel shows both woff2 files from the app's own origin.

## 3. Records and checks

- [x] 3.1 Add `changelog.d/Changed/hupo-brand-fonts.md`. Verify: `make repo-check` passes.
- [x] 3.2 In `HUPOMNEMATA.md`, add the Changes row with the paths and the class-rename risk, and mark P2 ☑. Verify: the file shows both.
- [x] 3.3 Run `make web`, `make bundle-budget`, and the 15 `make check` targets one at a time (each `test` suite on its own). Verify: nothing fails outside the known Mac baseline list in `HUPOMNEMATA.md`.
- [x] 3.4 Take before (`fa7b6b9`) and after screenshots of the same screen at 1280 and 390 px, light and dark. Verify: 8 PNGs in `~/Documents/Claude/Projects/To-Do App/port-shots/p2/`.
