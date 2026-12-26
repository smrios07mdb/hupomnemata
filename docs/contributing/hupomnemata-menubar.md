---
title: Hupomnemata menu bar
summary: Where the Hupomnemata fork's macOS menu bar app lives, how it reaches the server, and where its build and test notes are.
audience: developer
section: Contributing
specs: [hupo-menubar]
screens: []
order: 91
---
# Hupomnemata menu bar

This page exists only in the Hupomnemata fork (`HUPOMNEMATA.md`). The macOS menu bar app is in `menubar/`, a self-contained package with its own `package.json`. It imports nothing from `web/src`; the one shared file is the Today vector in `web/src/lib/hupo/`.

It signs in with a server URL and a full API token kept in the Keychain, and uses the REST API through Tauri's HTTP plugin.

## Meditation

The breathing length is one value per Mac, 1 to 60 whole minutes, in `localStorage['hup:mb:meditation']`. The stepper in `menubar/src/BreatheLength.tsx` edits it in the reminder panel, in the `Breathe` row under the focus header and in Settings › Meditation. Each step saves through `savePrefs`, which sends the length to the shell; a running session keeps its end.

The full-screen overlay (`menubar/src/BreatheOverlay.tsx`) draws a bloom, two layers of eight petals around a core with a glow behind, and every one of its animations shares the 10 s cycle and `--bo-delay`, so all displays breathe together.

## Stretch

The videos are in `localStorage['hup:mb:stretch']`, an id, a name and an optional length each (`menubar/src/stretch.ts`, which also holds the six a Mac starts with). `StretchRow.tsx` lists them under the `Breathe` row; Settings › Stretch edits them. A click sends the id to `stretch_open` (`src-tauri/src/stretch.rs`), which builds the `youtube.com/watch` address, opens it in the default browser and pauses Spotify.

## Build and test

Build, test, signing and native-run notes: `menubar/README.md`.
