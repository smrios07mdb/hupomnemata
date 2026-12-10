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

Build, test, signing and native-run notes: `menubar/README.md`.
