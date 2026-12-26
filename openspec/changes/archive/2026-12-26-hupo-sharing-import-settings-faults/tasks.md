## 1. Fixes, each with a test that failed before it

- [x] 1.1 The blocker takes the largest set the server stores (`blocker.rs` "validate_accepts_the_largest_set_the_server_stores")
- [x] 1.2 Site groups survive an import into an encrypted account (`blockGroupImport.test.ts`)
- [x] 1.3 "Keep open subtasks" is read with each list (`loadToday.test.ts`)
- [x] 1.4 Save with nothing changed sends nothing (`SettingsView.test.tsx`)
- [x] 1.5 An import holds site groups to the limits of the routes (`hupo_blockgroup_test.go`)

## 2. Records and checks

- [x] 2.1 Changelog fragment. The upstream lines are in the pull request, since `HUPOMNEMATA.md` is open in another one.
- [x] 2.2 Tests and type checks of `web/` and `menubar/`, `cargo test`, `go test ./...`.
