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
- To get data back: ["Way back"](DEPLOY.md#way-back) after a bad deploy, otherwise
  [Restore](../docs/backups.md#restore).

## GitHub workflows

| Workflow | When | What it does |
| --- | --- | --- |
| [`hupo-pr.yml`](../.github/workflows/hupo-pr.yml) | A pull request into `hupo` | Tests the web app and server, and the menu bar app if it changed (its Rust tests on a Mac) |
| [`hupo-menubar-cache.yml`](../.github/workflows/hupo-menubar-cache.yml) | A push to `hupo` that changes the menu bar's `Cargo.lock`, or by hand | Saves the cargo cache that pull requests restore |
| [`hupo-image.yml`](../.github/workflows/hupo-image.yml) | A push to `hupo`, or by hand | Tests, builds the server image, pushes it to Fly's registry. Never deploys |
| [`hupo-upstream.yml`](../.github/workflows/hupo-upstream.yml) | Mondays, or by hand | Compares OpenTodo's releases with what is live and says the next step ([when it fails](../HUPOMNEMATA.md#upstream-check)). Also audits the menu bar app's dependencies; fails on a high or critical finding |
| [`hupo-watch.yml`](../.github/workflows/hupo-watch.yml) | Daily after the backup, or by hand | Checks the server answers and the newest backup arrived. See [the watch](#the-watch) |

A push that changes only documents or the menu bar app builds no image. Upstream's workflows are
turned off in the fork.

## The watch

GitHub emails you when the daily run is red. It is red when:

- the server does not answer `/healthz` with status ok, after three tries;
- the newest encrypted backup is 26 hours old or more, or there is none;
- the newest backup is under half the size of the one before it.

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

## The Mac

- Deploys, by hand, an image that GitHub built: [`DEPLOY.md`](DEPLOY.md). It takes a backup first
  and keeps a copy.
- Builds, signs and runs the menu bar app. A new menu bar app needs no server deploy.
- Keeps the passwords, the backup passphrase and the menu bar token in its Keychain.

## Clients

| Client | How it connects |
| --- | --- |
| Web | Any browser. It keeps a copy of the data and works offline |
| Phone | The web app, added to the home screen. The fork publishes no phone app |
| Menu bar | A Mac app using the REST API with a token: Today, adding tasks, focus, breathing, site blocking. See [its guide](../menubar/README.md) |
| CalDAV | Calendar and reminder apps, at `/dav/`, with an app password. Off until the owner turns it on |
| MCP | AI assistants, at `/mcp`, with a token or a sign-in. Off until the owner turns it on |
