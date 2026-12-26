# Hupomnemata fork rules

This is a public fork of OpenTodo. `CLAUDE.md` and `AGENTS.md` are upstream's; where they differ from
this file, this file wins. Write nothing private in the repo or on GitHub: no personal details,
secrets or real data. Never deploy, change anything on Fly or call the live server: the owner does.

## Git
- Pull requests go to `hupo` on the fork, never to OpenTodoApp. `gh` may pick upstream, so name both:
  `gh pr create -R smrios07mdb/hupomnemata --base hupo`.
- `main` mirrors upstream: commit nothing to it.
- Merge an upstream release with a merge commit, never squash or rebase.

## Code
- New behaviour goes in fork-only files with `hupo` in the name (`hupo_x.go`, `web/src/lib/hupo/`).
- List every edited upstream line in `HUPOMNEMATA.md`, "Merging upstream".

## Shared notes
- A task's pull request never edits shared notes: `hupo/logs/`, or any status, handoff, decision,
  build or history log, including those sections of `HUPOMNEMATA.md`. Put the notes in the
  description under "Notes for the tidy pass". Only a tidy pass folds them in.
- Still edit `HUPOMNEMATA.md` to list the upstream lines you changed.

## Commands on the Mac
```sh
export PATH="/opt/homebrew/opt/node@24/bin:$HOME/.cargo/bin:$PATH"  # Node 24, not a newer default
(cd web && npm ci && npm run typecheck && npm test)
make docs-check repo-check                                          # needs web/node_modules
make deploy-check; node scripts/deploy/mirror.mjs --check && node scripts/deploy-check.mjs  # make stops early
(cd web && npm ci) && ./scripts/ci-web-build.sh && rm -rf web/node_modules && go test ./...
(cd menubar && npm ci && npm run typecheck && npm test && cd src-tauri && cargo test)
```

## Known test failures (`HUPOMNEMATA.md`, "Known test failures on a Mac")
- Mac only: three theme tests in `link.test.ts`, and the `theme-kit/` test in `deploy-check`.
- Anywhere: `TestTaskPageLiveRead` is flaky; run it again.

## Guides
- What the fork changes: `HUPOMNEMATA.md`. What runs where: `hupo/ARCHITECTURE.md`.
- Deploy: `scripts/hupo-deploy.sh` (`--dry-run` first), explained in `hupo/DEPLOY.md`.
- Bad deploy: its "Way back". Lost server: `hupo/RECOVER.md`. Menu bar app: `menubar/README.md`.
