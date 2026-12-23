# Recover from a lost server

Use this when the Fly machine, its volume or the whole app is gone. For a bad deploy on a volume
that is still there, use [Way back](DEPLOY.md#way-back).

Rehearsed on 2026-12-23 at the deployed commit, `45f8e3d` (OpenTodo 1.17.2):

- **On the Mac**, with outgoing connections blocked: an empty folder, that day's real backup and
  the Keychain. Every item id in the backup was served again, and `lost` printed `lost: 0`.
- **On a throwaway Fly app**, deleted afterwards: every Fly step below, with made-up data.

**Not rehearsed** marks the rest.

## Until it is back

- Do not sign out on any phone or browser, and do not clear its data. Each one holds a copy and
  sends back what the backup misses.
- Do not put an empty server at the real address. The menu bar app forgets its token when a server
  refuses it. The steps below restore before anything is public.

## 1. See what is left

```sh
fly machine list -a hupomnemata
fly volumes list --all -a hupomnemata
fly volumes snapshots list <volume id> -a hupomnemata
```

`--all` also shows a volume destroyed a short while ago. Its snapshots can still be used. A `*`
marks a volume whose host does not answer: wait for Fly, or treat it as gone.

| What you see | Do |
| --- | --- |
| The volume is there and healthy, the machine is not | Steps 2, 5 and 6. Nothing is lost |
| The volume is gone, a snapshot is listed | Steps 2 to 7, with the snapshot. The stored passwords come back too |
| No snapshot | Steps 2 to 7, without one. Then type the passwords in again |
| No app `hupomnemata` | [Make the app](#if-the-whole-app-is-gone) first |

Fly takes a snapshot daily and keeps it 5 days. Backups run daily at 08:00 UTC, and the newest 7
are kept. How long a destroyed volume stays listed was **not rehearsed**.

## 2. Set up the window

On the Mac, from a clone of this repo, in one `zsh` window.

```sh
fly auth whoami
git switch hupo && git pull
mkdir -p ~/hupo-predeploy && chmod 700 ~/hupo-predeploy
. scripts/hupo-deploy-helpers.sh
fly releases -a hupomnemata --image
```

The last line lists the images, newest first. Copy the full commit from the end of the top one
that worked:

```sh
IMAGE=registry.fly.io/hupomnemata:<full commit>
```

If that fails or is empty, `git ls-remote --tags origin 'deployed-*'` names deployed commits, and
[Deploy](../HUPOMNEMATA.md#deploy) the last one written down. Never use one older than the server that made the backup: it refuses a newer database.

Then get the newest backup and its passphrase:

```sh
FILE=$(newest_backup); get_backup "$FILE" && ls -l ~/hupo-predeploy/"$FILE"
(umask 077; backup_key hupo-backup-passphrase | tr -d '\n' > ~/hupo-predeploy/passphrase)
```

The file name holds the date and time in UTC. Changes made after it come back only from a
snapshot, a phone or a browser.

## 3. Make the volume

If `fly machine list` still shows a broken machine, remove it first. This also stops a half-dead
server from answering: `fly machine destroy <machine id> -a hupomnemata --force`.

**With a snapshot**, use the newest one that was taken before the trouble:

```sh
fly volumes create opentodo_data -a hupomnemata -r iad -s 1 --snapshot-id <snapshot id> --yes
```

**Without one**:

```sh
fly volumes create opentodo_data -a hupomnemata -r iad -s 1 --yes
```

The name, region and size match [`fly.toml`](fly.toml). Copy the new `vol_` id:

```sh
VOL=<volume id>
```

## 4. Restore the backup onto it

If the snapshot is newer than the backup, only run `rm ~/hupo-predeploy/passphrase` and go on to
step 5. Otherwise restore onto a snapshot too: it replaces the database and leaves the stored
passwords alone.

The image has no shell, and a restore needs the server stopped. So start a helper machine whose
server uses a temporary folder. That leaves `/data` free. It has no public address.

```sh
fly machine run $IMAGE -a hupomnemata -r iad -n restore -v $VOL:/data --restart no \
  --vm-size shared-cpu-1x --vm-memory 256 -e OPENTODO_DATA_DIR=/tmp/idle --detach
```

Copy the two files in, then restore:

```sh
fly ssh sftp put ~/hupo-predeploy/"$FILE" /tmp/archive -a hupomnemata
fly ssh sftp put ~/hupo-predeploy/passphrase /tmp/passphrase -a hupomnemata
fly ssh console -a hupomnemata -u nonroot --pty=false \
  -C "/opentodo restore --data-dir /data --passphrase-file /tmp/passphrase /tmp/archive"
```

- It must print `restored archive into /data`. It checks the whole archive before it changes
  anything.
- Keep `-u nonroot`. The server runs as that user and must own the files.
- `created … by opentodo dev+…` names the commit that made the backup.

Remove the helper. The copied files go with it, and the volume stays.

```sh
fly machine destroy <helper machine id> -a hupomnemata --force
rm ~/hupo-predeploy/passphrase
```

## 5. Start the server

```sh
fly volumes list -a hupomnemata
```

It must show one volume, the one you want. With two of the same name the deploy could take the
wrong one. Once the new one is ready, remove the old: `fly volumes destroy <old volume id> -a
hupomnemata`. This can't be undone. In the rehearsal its snapshots were still there afterwards.

```sh
fly deploy -c hupo/fly.toml --image $IMAGE --ha=false
```

The deploy makes a new machine and attaches the volume to it.

## 6. Check

```sh
api $B/healthz; echo
counts
```

- The version is `dev+` and the first 7 characters of the image's commit.
- The menu bar token works again, so `counts` prints a number per kind. In the rehearsal it was
  the token from before the loss.
- If `~/hupo-predeploy/items-before.json` is left from the last deploy, `lost` lists what was
  there then and is gone now. You may have deleted some of it yourself since.
- **Not rehearsed**: the checks in the browser, listed in [Check](DEPLOY.md#check), step 3.

## 7. Type in again

With a snapshot, only what changed since it was taken. Without one, everything here that you use.
Settings such as addresses, user names and schedules are in the backup. Only the passwords and
keys are missing.

| What | Where | Without it |
| --- | --- | --- |
| **Backups, first**: the secret key (Keychain `hupo-b2-app-key`) and the passphrase (`hupo-backup-passphrase`) | Settings → Server → Backups | Every backup fails with `s3SecretKey: required`, and the daily watch turns red |
| **Calendar sync**: each calendar's app password, or a new Google or Microsoft sign-in | Settings → Integrations → Calendars → Sync → **Reconnect** | Sync stops. Events already copied stay but go stale |
| **Google or Microsoft client secret** | The same page, before reconnecting | Those calendars cannot reconnect |
| **Assistant**: the AI provider's key | Settings → AI → Assistant | The assistant does not answer |
| **Outgoing email**: the mail server's password | Settings → Server → Outgoing email | Password resets, invitations and digests are not sent |
| **Custom logo**: upload the picture | Settings → Server → Branding | The name stays, the logo is missing |

**Enter the backup key and the passphrase in the same save.** With the key alone, backups succeed
but are not encrypted. Only the daily watch notices, a day later: it counts encrypted ones only.

Less common ones are in [the full list](#every-secrets-file).

To copy a value without showing it, here the backup passphrase:

```sh
backup_key hupo-backup-passphrase | tr -d '\n' | pbcopy
```

Entering the backup key and passphrase was rehearsed with the request the screen sends, using a
made-up key. After it, choose **Back up now** and wait for it to succeed. That run, the screens
and the other rows are **not rehearsed**.

These need nothing:

- **Your password, passkeys and two-factor codes**: in the database. Passkeys are tied to the
  address, so they need the same one.
- **CalDAV app passwords**: in the database, as hashes. If one was made after the backup, or you
  no longer have it, make a new one in Settings → Integrations → Calendars.
- **Push notifications**: the key and the subscribed devices are in the backup.
- **Menu bar and AI app tokens**: in the database. One made after the backup must be made again.
- **The setup token**: only an empty server asks for it. A restored one has its owner already.

## What the other apps do

- **While the server is down**, phones and browsers keep working on their own copy.
- **Phones and browsers** notice the restore at their next sync and send back all they hold. The
  newer edit wins and nothing is doubled. Rehearsed with a phone-size browser: a task added after
  the backup came back.
- **A device that signed in after the backup** must sign in again. In the rehearsal it kept its
  list meanwhile and sent its late task after the sign-in. Others stay signed in.
- **Something deleted after the backup** stays deleted if a device that saw the deletion syncs.
- **The menu bar app** needs nothing. It keeps finished focus sessions until the server answers.
  If it asks for a token, copy it with `backup_key hupo-menubar-token | tr -d '\n' | pbcopy`.
- **CalDAV and AI apps** reconnect by themselves. What they wrote after the backup is gone, unless
  a phone or browser had already synced it.

**Not rehearsed**: real phones, notifications arriving, the menu bar app itself, and CalDAV or AI
apps. A CalDAV request with an app password worked on the restored server.

## If the whole app is gone

```sh
fly apps create hupomnemata
```

Then do steps 2 to 7. After step 5, give the app its public addresses. The deploy did not do it in
the rehearsal:

```sh
fly ips allocate-v4 --shared -a hupomnemata
fly ips allocate-v6 -a hupomnemata
```

If the name does not resolve on the Mac for a few minutes, it remembers the failed lookup. Wait.

**Not rehearsed**:

- Taking the name `hupomnemata` again. With another name, change `app` and `OPENTODO_BASE_URL` in
  `fly.toml` and `B` in `scripts/hupo-deploy-helpers.sh`. Passkeys, the installed phone app and
  the menu bar app stay tied to the old address.
- Whether the images outlive the app. If `$IMAGE` is not found, make a new Fly deploy token, save
  it as the Actions secret `FLY_API_TOKEN`, and build again:

  ```sh
  fly tokens create deploy -a hupomnemata -n hupo-image -x 8760h | gh secret set FLY_API_TOKEN -R $R
  gh workflow run hupo-image.yml -R $R --ref hupo
  ```

  That builds the newest commit, which may be newer than the lost server. It upgrades the
  database when it starts.

## How long it took

| Part | Time |
| --- | --- |
| Download the newest backup (0.8 MB) | 2 seconds |
| Restore it on the Mac and start the server | 1 second |
| Fly, empty volume: from no app to a running server | 73 seconds |
| Fly, from a snapshot: new volume and deploy | 23 seconds |
| Fly, restore a backup onto a snapshot volume | 35 seconds |

These are the commands alone, run by a script. Reading, copying ids and typing passwords come on
top and were **not timed**.

## Every secrets file

The server keeps these in `/data/secrets`, one JSON file each. A missing file is not an error: the
server starts, and only the feature in question stops.

| File | Holds | Without it |
| --- | --- | --- |
| `backup.json` | S3 secret key, WebDAV password, passphrase | Backups to S3 fail. A lost passphrase alone would leave new backups **unencrypted** |
| `calendar-sync.json` | Calendar passwords and sign-ins, Google and Microsoft client secrets | Sync stops until you reconnect |
| `smtp.json` | Mail server password | No mail, if the server wants a password |
| `assistant.json` | AI provider keys, the owner's and each member's | The assistant does not answer |
| `stt.json` | Speech service key | Dictation fails, if the service wants a key |
| `oidc.json` | Single sign-on client secret | Single sign-on fails. Passwords still work, unless only single sign-on is allowed |
| `issues.json` | GitHub, GitLab and similar tokens | Imported issues stop updating |
| `notification-channels.json` | Tokens for ntfy, Gotify, Pushover and similar | Those messages are not delivered |
| `dav-push.json` | A random key that names calendars to CalDAV apps | The server makes a new one. Apps get no instant updates until they subscribe again |
| `a2a.json`, from OpenTodo 1.25.2 | Tokens of outside agents | Tasks cannot be handed to them |
| `maps.json`, from OpenTodo 1.25.2 | Address search key | Search falls back to the default service |

Found in the code by listing every caller of `NewSecretsFile` in `internal/settings/secrets.go`.
Run this again after an upstream merge:

```sh
git grep -nE 'NewSecretsFile\(|SecretsName +=' -- 'internal/*.go' ':!*_test.go'
```
