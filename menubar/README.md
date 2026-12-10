# Hupomnemata menu bar

The macOS menu bar app: the Today list with check-off, a scratchpad that sends
one task per line, a pomodoro, Spotify, meditation reminders and site blocking.
A Tauri 2 shell (`src-tauri/`) around a small React app (`src/`). It talks to an
OpenTodo server over the REST API (`docs/api.md`) with a full-scope API token
kept in the macOS Keychain. Requests leave from Rust through Tauri's HTTP
plugin (`src/ot/http.ts`), because the server's CORS list accepts only http
and https origins and the popover's is `tauri://localhost`. The popover's
capability lets it reach only `https://hupomnemata.fly.dev` and
`http://127.0.0.1` / `http://localhost` on any port; `normalizeServer` refuses
anything else before a request. What it reads and writes:
`openspec/specs/hupo-menubar/spec.md` and `OPENTODO-CONTRACT.md`.

This package is self-contained. It has its own `package.json` and lockfile and
imports nothing from `web/src` at runtime. The one shared file is the Today
vector, `web/src/lib/hupo/today.vectors.json`. Both `src/ot/today.test.ts` here
and `web/src/lib/hupo/today.vectors.test.ts` run it, so the two Today rules
cannot drift apart.

## Build and test

Node 24 and a Rust toolchain:

```sh
export PATH="/opt/homebrew/opt/node@24/bin:$HOME/.cargo/bin:$PATH"
cd menubar
npm ci
npm run typecheck
for z in America/New_York UTC Asia/Tokyo; do TZ=$z npm test; done
(cd src-tauri && cargo test)
npm run build        # signed .app in src-tauri/target/release/bundle/macos/
```

`npm run app` runs the shell against the Vite dev server on port 1421.

### Signing identity

`npm run build` signs with the `Hupomnemata Local Signing` identity, so the
build fails on a Mac whose login keychain does not hold it. Run
`bash scripts/make-signing-cert.sh` once per Mac first. It opens a macOS
password dialog, which the operator answers.

The first build after that may stop at "codesign wants to sign using key…"
until the operator clicks **Always Allow**. A build that sits at
`Signing with identity` is waiting on that dialog, not hung.

Each Mac's certificate is its own, so compare two builds from the same Mac.
Check a build with `codesign -dv --verbose=2 <app>` and
`codesign --verify --deep --strict <app>`.

## Where it keeps things

- **Token:** in the Keychain as a generic password with service
  `net.mdblabs.hupomnemata.menubar` and account `api-token`. It is written only
  by the shell's `keychain_*` commands, which answer the popover window alone.
  Check it with
  `security find-generic-password -s net.mdblabs.hupomnemata.menubar -a api-token >/dev/null && echo stored`.
- **Server URL, preferences, Today cache, scratchpad and its keys:** in the web
  view's `localStorage`, under the `hup:mb:` keys. The file is
  `~/Library/WebKit/net.mdblabs.hupomnemata.menubar/WebsiteData/Default/<hash>/<hash>/LocalStorage/localstorage.sqlite3`
  (table `ItemTable`, values stored as UTF-16LE blobs). The scratchpad's
  per-line `Idempotency-Key`s are in `hup:mb:scratch-keys`. They outlive a quit,
  so a resend never makes a second task.
- **Shell state:** `~/Library/Application Support/net.mdblabs.hupomnemata.menubar/`:
  - `sessions-ledger.tsv`: finished focus and breathing sessions, one per line
    (tab-separated: `seq`, kind, `startedAt`, `endedAt`, `plannedMs`,
    `activeMs`, outcome, task id, task title). Nothing reads or clears it until
    P7, so it only grows.
  - `usage.tsv`: allowance minutes per group.
- **Open at login:** `~/Library/LaunchAgents/net.mdblabs.hupomnemata.menubar.plist`.
  A branch build writes its own bundle path there. Switch it off before
  quitting a test build.

## Driving it natively

These notes come from the old repository's gate notes. The commands below are
for the operator's Terminal.

- **Permissions.** Terminal.app needs Accessibility and Screen Recording, both
  under System Settings → Privacy & Security. Restart Terminal after granting
  them. `get name of every process` proves nothing. Check access with a UI read
  instead, such as `tell process "SystemUIServer" to get count of menu bars`.
- **The tray.** It is `menu bar item 1 of menu bar 2` of process
  `hupomnemata-menubar` (System Events names it after the executable, not
  `Hupomnemata`). Its `title` is the open Today count, or the focus countdown
  while one runs.
- **Full-screen apps.** With a full-screen app in front on the main display
  the menu bar is hidden and the popover cannot show. Before a run, read
  `get frontmost of every process whose visible is true`, and if a full-screen
  app is in front, `set frontmost of process "Finder" to true`. Never click by
  screen coordinates: drive everything through the AX tree and `key code`.
- **The popover.**
  - Open it with ⌥H (`key code 4 using {option down}`). An AX click on the tray
    item does not open it, and ⌥H toggles it, so read `exists window
    "Hupomnemata"` first.
  - Address it as `window "Hupomnemata"` of process `hupomnemata-menubar`,
    not `window 1`. CSS uppercases the labels, so AX names them that way
    (`API TOKEN`, `SERVER`).
  - Find controls by walking `UI elements` down from `UI element 1 of UI
    element 1 of group 1` of that window, keeping `AXButton`, `AXCheckBox`,
    `AXRadioButton` and `AXTextField`, and comparing `name`. Read a button's
    name before clicking it: the element can be gone afterwards.
  - The popover hides whenever another app takes the focus.
- **Sign-in.** Focus the `API TOKEN` text field. To paste the
  token:
  1. Put it on the clipboard with `pbcopy` in the same command that reads it
     from the Keychain.
  2. Paste with ⌘V.
  3. Clear the clipboard with `pbcopy < /dev/null`.
  4. Press Return (`key code 36`) in the field. An AX press on `Sign in`
     right after the paste did not submit.

  Never print the token. The field's AX value is bullets, three bytes each.
- **localStorage timing.** The SQLite file can lag the app by about a second.
  A row written straight after a quit can be missed by the next launch, so wait
  5 s after quitting before reading, writing or restoring it.
- **Parking the daily app.** Before a test build runs, park the daily app:
  1. Quit it and wait 5 s.
  2. Take a `chmod 600` `sqlite3 .dump` of its `localstorage.sqlite3`.
  3. Record the `ls` of the Application Support folder and the line count of
     `sessions-ledger.tsv`.

  Afterwards, restore it:
  1. Quit the test build and wait 5 s.
  2. Remove `.sqlite3`, `-wal` and `-shm`.
  3. Load the dump.
  4. Relaunch the daily app by its path.
  5. Delete the dump.
