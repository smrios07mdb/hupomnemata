# What runs where

Hupomnemata is OpenTodo with the changes listed in [`HUPOMNEMATA.md`](../HUPOMNEMATA.md). This
page says where each part runs. How the app works inside is in upstream's
[`docs/architecture.md`](../docs/architecture.md).

```
   web      phone      menu bar      CalDAV apps      MCP assistants
    └─────────┴───────────┼───────────────┴─────────────────┘
                          │ HTTPS
┌─────────────────────────▼────────────────────────────┐
│ Fly: one machine                                     │
│ the server, with the web app built in                │
│ one volume, /data: database, attached files, secrets │
└─────▲──────────────▲──────────────────┬──────────────┘
      │ image        │ deploy           │ daily, encrypted
┌─────┴──────────┐ ┌─┴──────────┐ ┌─────▼──────────────┐
│ Fly's registry │ │ the Mac    │ │ Backblaze B2       │
└─────▲──────────┘ └────────────┘ │ the last 7 backups │
      │ push                      └────────────────────┘
┌─────┴──────────┐
│ GitHub         │
│ test and build │
└────────────────┘
```

## Server

- Fly app `hupomnemata` at https://hupomnemata.fly.dev, region `iad`. Settings are in
  [`fly.toml`](fly.toml).
- One machine (256 MB) and one 1 GB volume. Never two machines: the database is a file on that
  volume.
- It stays on, because reminders and backups run inside it.

## What a backup holds

| On the volume | In a backup |
| --- | --- |
| Database: accounts, tasks, notes, history, settings | Yes |
| Attached files | Yes |
| Key for push notifications | Yes |
| `secrets/`: passwords and keys for backups, calendar sync, email and the assistant | **No** |
| `branding/`: the uploaded app logo | **No** |
| Map cache, and any backups saved on the volume | No |

- A lost volume means entering those passwords and keys again, and uploading a custom logo again.
- Fly's own app secrets and GitHub's secrets are not in backups either.
- Off-site backups go to Backblaze B2 daily at 08:00 UTC. The server keeps 7.
- They are encrypted. Without the passphrase nobody can open them, so keep it off the server.
- To get data back: ["Way back"](DEPLOY.md#way-back) after a bad deploy,
  [`RECOVER.md`](RECOVER.md) after a lost server.

## GitHub workflows

| Workflow | When | What it does |
| --- | --- | --- |
| [`hupo-pr.yml`](../.github/workflows/hupo-pr.yml) | A pull request into `hupo` | Tests the web app and server, and the menu bar app if it changed (its Rust tests on a Mac) |
| [`hupo-menubar-cache.yml`](../.github/workflows/hupo-menubar-cache.yml) | A push to `hupo` that changes the menu bar's `Cargo.lock`, or by hand | Saves the cargo cache that pull requests restore |
| [`hupo-image.yml`](../.github/workflows/hupo-image.yml) | A push to `hupo`, or by hand | Tests, builds the server image, pushes it to Fly's registry. Never deploys |
| [`hupo-upstream.yml`](../.github/workflows/hupo-upstream.yml) | Mondays, or by hand | Compares OpenTodo's releases with what is live and says the next step ([when it fails](../HUPOMNEMATA.md#upstream-check)). Also audits the menu bar app's dependencies; fails on a high or critical finding |
| [`hupo-watch.yml`](../.github/workflows/hupo-watch.yml) | Daily after the backup, or by hand | Checks the server answers, the newest backup arrived and the last restore test is recent. See [the watch](#the-watch) |

A push that changes only documents or the menu bar app builds no image. Upstream's workflows are
turned off in the fork.

## The watch

GitHub emails you when the daily run is red. It is red when:

- the server does not answer `/healthz` with status ok, after three tries;
- the newest encrypted backup is 26 hours old or more, or there is none;
- the newest backup is under half the size of the one before it;
- the last good [restore test](#the-restore-test) is over 40 days old.

The log shows ages and sizes. A backup made by hand or by a deploy counts too, so it can hide
one missed daily backup.

Set it up once, on the Mac, with the Backblaze master key at hand:

```sh
hupo/make-watch-key.sh
```

It makes a key that can only list the file names of the backup bucket, and saves it as four
Actions secrets. It cannot open, change or delete a backup. To replace the key, delete
`hupo-watch` in Backblaze and run the script again.

To run the watch by hand:

```sh
gh workflow run hupo-watch.yml -R "$(git remote get-url origin)" --ref hupo
```

## The restore test

The watch sees that a backup arrived, not that it opens. So on the 1st of each month the Mac runs
`scripts/hupo-restore-test.sh`:

1. It downloads the newest backup to a private temporary folder.
2. It builds the server from the tip of `hupo` and restores the backup with it.
3. It starts that server on the Mac, with outgoing connections blocked. It signs in with a new
   password made for this copy, and checks that the export has tasks.
4. It deletes the folder, also after a failure, and pushes the tag `restore-ok-<date>` if all is well.

It runs on the Mac because the passphrase and the storage key stay in its Keychain. It never calls
the live server.

GitHub sees only the tag. A failed test, a Mac that was off and a job that was never installed again
all look the same: no new tag, and a red watch after 40 days. That leaves about 9 days after a
missed month. The watch stays green until the first tag exists, so do not delete the newest one.

```sh
scripts/hupo-restore-test.sh            # test now; this also turns a red watch green
scripts/hupo-restore-test.sh --dry-run  # check the setup; downloads and changes nothing
scripts/hupo-restore-test.sh --install  # once, from the clone that stays: the monthly job
```

The result of each monthly run is in `~/Library/Logs/hupo-restore-test.log`: the date, pass or
fail, and the time it took.

## The Mac

- Deploys, by hand, an image that GitHub built: [`DEPLOY.md`](DEPLOY.md). It takes a backup first
  and keeps a copy.
- Builds, signs and runs the menu bar app. A new menu bar app needs no server deploy.
- Tests each month that the newest backup opens. See [the restore test](#the-restore-test).
- Keeps the passwords, the backup passphrase and the menu bar token in its Keychain.

## Clients

| Client | How it connects |
| --- | --- |
| Web | Any browser. It keeps a copy of the data and works offline |
| Phone | The web app, added to the home screen. The fork publishes no phone app |
| Menu bar | A Mac app using the REST API with a token: Today, adding tasks, focus, breathing, site blocking. See [its guide](../menubar/README.md) |
| CalDAV | Calendar and reminder apps, at `/dav/`, with an app password. Off until the owner turns it on |
| MCP | AI assistants, at `/mcp`, with a token or a sign-in. Off until the owner turns it on |
