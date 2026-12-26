# Hupomnemata menu bar

The macOS menu bar app: the Today list with check-off, a scratchpad that sends
one task per line, a pomodoro, Spotify, stretching videos, meditation reminders
and site blocking.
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
vector, `web/src/lib/hupo/today.cases.json`. Both `src/ot/today.test.ts` here
and `web/src/lib/hupo/today.cases.test.ts` run it, so the two Today rules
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

## Install

From the clone, on `hupo` and clean:

```sh
git switch hupo && git pull --ff-only
PATH="/opt/homebrew/opt/node@24/bin:$HOME/.cargo/bin:$PATH" scripts/hupo-menubar-install.sh
```

It checks the tools, the signing identity and the clone, then builds the app
and verifies its signature. Only then does it quit the running app, put the new
one at the same path and start it. The path is the one in the open-at-login
file, else `/Applications`. It stops at the first surprise and says whether
anything was replaced.

Before it quits a running app, it waits for you. Choose Quit in the app's menu,
which ends a running focus or breathing session properly, then press Return. If
you press Return with the app still open, the script ends it: a breathing
session is lost, and a focus is cut off.

- `--dry-run` does every check and the build, and replaces nothing.
- `--back` puts the app from before the last install back. It is kept in
  `~/hupo-menubar-previous/`, and only the newest one: if a new build
  misbehaves, run `--back` before you install again.

## Sessions on the server

Since P7 focus and breathing sessions reach the server as plain time entries
(`src/ot/live.ts`, `src/ot/drain.ts`, `src/ot/hosts.ts`, wired by
`src/sessionSync.ts`).

- **Live focus.** At focus start and each resume the web view starts a time
  entry on the task (`POST /api/v1/time-entries {taskId}`,
  `Idempotency-Key: hupo-tl-<focusStartedAt>-<n>`). A pause or the end closes
  that segment with `PATCH … {endedAt}`, only while `/running` says it is
  still the running one. It never calls `/time-entries/stop`. A start that
  closes a timer started elsewhere shows `Stopped the timer on <task>`.
- **Ledger drain.** At sign-in or launch, on the shell's `sessions` event, on
  each popover show and every 5 minutes, one drain at a time, oldest row
  first. A focus with live segments writes no entry; any other row is one
  closed entry (`startedAt + activeMs`) with
  `Idempotency-Key: hupo-te-<kind>-<startedAt>`. Breathing also logs the habit
  "Breathe" done for the day the session started in, by the account's day
  start. A row is acknowledged
  (`sessions_ack`) only after every write for it answered 2xx, so a quit or a
  kill mid-drain loses nothing and the keys stop a retry from doubling it.
- **Hosts.** A bare focus goes to "Focus (no task)" (`start: "someday"`), a
  breathing session to the daily habit "Breathe". Found by title or created
  with keys `hupo-host-focus` / `hupo-host-breathe`.
- **Accounts.** Sign-out stops the session, drains for at most 5 s, then
  clears the token; Quit waits the same 5 s. A sign-in as another account
  empties the ledger before any write.
- **Pomodoro lengths.** The account's `user_prefs` (Hupomnemata › Settings ›
  Focus), clamped into the shell's ranges; Settings › Focus here shows them
  read-only. Only the compact tray timer is set per Mac.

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
  so a resend never makes a second task. Since P7 also:
  - `hup:mb:live`: the running focus and its segments
    (`{focusStartedAt, plannedEndAt, taskId, segments: [{n, key, id, closeAt, closed}]}`),
    written before each request.
  - `hup:mb:live-done`: the last 50 finished focuses, which the drain matches
    ledger rows against.
  - `hup:mb:hosts`: the ids of "Focus (no task)" and "Breathe".
  - `hup:mb:ledger-owner`: the `/me` user id of the account that last drained.
  - `hup:mb:pomodoro`: only `{compact}`.
  - `hup:mb:stretch`: the stretching videos (`[{id, name, minutes}]`); absent
    until the list is first changed.
- **Shell state:** `~/Library/Application Support/net.mdblabs.hupomnemata.menubar/`:
  - `sessions-ledger.tsv`: finished focus and breathing sessions, one per line
    (tab-separated: `seq`, kind, `startedAt`, `endedAt`, `plannedMs`,
    `activeMs`, outcome, task id, task title; `-` for no task). Rows leave it
    only by `sessions_ack` after their writes, or by `sessions_clear` when
    another account signs in. The file is gone when the ledger is empty.
  - `usage.tsv`: allowance minutes per group.
- **Open at login:** `~/Library/LaunchAgents/net.mdblabs.hupomnemata.menubar.plist`.
  A branch build writes its own bundle path there. Switch it off before
  quitting a test build.

## Driving it natively

These notes come from the old repository's gate notes. The commands below are
for the operator's Terminal.

- **Permissions.** The terminal app (Terminal.app, Ghostty, …) needs
  Accessibility and Screen Recording, both under System Settings → Privacy &
  Security. Restart it after granting them. `get name of every process` proves
  nothing. Check access with `tell application "System Events" to get UI
  elements enabled` (true). Do not use SystemUIServer's menu bar count: on
  the Mac P7 ran on it reported 0 even with access granted.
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
- **Keys go to the front app.** `key code` and `keystroke` go to whatever is
  frontmost, and the menu bar app never is (it is an accessory app; `activate`
  and `AXRaise` do not change that). ⌥H and ⌥⇧M are global shortcuts and work.
  A ⌘V paste only lands in the popover while it is open, so check `exists
  window "Hupomnemata"` in the same command; if it has closed, the paste goes
  to the terminal. Setting the token field's AX value does not reach React.
  The breathing overlay never gets key focus, so Esc cannot be sent: let a
  session complete instead. Toasts are not in the AX tree.
- **Sessions (P7).**
  - Park the ledger with the daily app: if `sessions-ledger.tsv` exists, copy
    it with `cp -p`, record `wc -l` and `shasum -a 256`, remove it, and after
    the run put it back and `cmp` it.
  - Hand-written ledger rows: one line each, nine tab-separated fields in the
    order above, kind `focus` or `meditation`, outcome `completed`,
    `stopped` or `ended`, `-` for no task (both task fields). Write the file
    with the app quit; the next launch drains it.
  - A 1-minute focus for a run: push `focus_work_minutes = 1` through
    `POST /api/v1/sync` (`features: ["push_only","invalid_ops"]`, entity
    `user_prefs`, id `me`, a device id of your own) and write the recorded
    value back the same way afterwards (0 when the account had none).
  - Logging the Breathe habit done makes a completed occurrence copy titled
    "Breathe"; delete it with the hosts.
