# Deploy Hupomnemata

Run this on the Mac, from a clone of this repo.

**On the day, restore this morning's backup on the Mac with the Keychain passphrase, start the
commit you will deploy on it, and go on only when `lost` prints `lost: 0`.** The script does not do
this: see [Before](#before), step 1. Then:

```sh
git switch hupo && git pull
scripts/hupo-deploy.sh --dry-run
scripts/hupo-deploy.sh
```

1. `--dry-run` does every check up to the deploy and changes nothing. It takes no backup: it
   downloads the newest one to a temporary folder, to prove the backup store answers, then
   deletes it.
2. The second command first checks the Keychain: the menu bar app token, the backup passphrase,
   the owner password and the four backup store items. It names what is missing and how to add it.
   `--dry-run` checks this too.
3. It asks you to quit the menu bar app. **Close the app on the phone and every browser tab too,
   and open none until Check passes** (the script's `Version` and `Counts`). It then takes and
   downloads a backup, and shows a summary.
4. Take a Fly snapshot of the volume with `fly volumes snapshots create` and wait until it is
   listed; it is the second way back and holds the stored passwords. The script shows the commands.
   It deploys only after you type `SNAPSHOT`, then `DEPLOY`.
5. It then checks the version and the counts, pushes the tag `deployed-<date>-<commit>` and lists
   what is left to check in the browser.

It stops at the first surprise and says whether anything was deployed. To go back:

```sh
scripts/hupo-deploy.sh --back
```

That puts the old image back and prints the restore steps. **Do the restore too**:
[Way back](#way-back) says why. If the old server does not start, you cannot sign in, or the
restore screen fails, step 1 there says what to do.

`git ls-remote --tags origin 'deployed-*'` lists what was deployed.

**Not rehearsed**: the script itself against Fly and the live server. Its tests use fake commands.

## By hand

The same steps, for when the script cannot be used. Use one `zsh` window.

Rehearsed on 2026-12-22 on a copy of that day's backup, going from `45f8e3d` (OpenTodo 1.17.2)
to `a24a973` (OpenTodo 1.25.2). Both servers ran on the Mac with all outgoing connections
blocked. **Not rehearsed** marks what needs Fly, the live server or a screen.

### Before

1. **On the day, restore this morning's backup on the Mac with the Keychain passphrase, start the
   commit you will deploy on it, and go on only when `lost` prints `lost: 0`.** That commit is
   `NEW` from step 4. Do it as in the rehearsal above:
   - Block all outgoing connections. A restored copy holds real reminders and calendars.
   - Load the helpers (step 3), then point `B` at the server on the Mac. They point it at the
     live one.
   - `lost` compares with a saved list of ids. Save it first, with the live commit running on the
     same copy: `items > ~/hupo-predeploy/items-before.json`.

   `scripts/hupo-restore-test.sh` also opens the newest backup, but it does not run `lost`.
2. Check you are signed in: `fly auth whoami` and `gh auth status`.
3. Set up the window. The [helpers](../scripts/hupo-deploy-helpers.sh) are the ones the script uses.

   ```sh
   git switch hupo && git pull
   mkdir -p ~/hupo-predeploy && chmod 700 ~/hupo-predeploy
   . scripts/hupo-deploy-helpers.sh
   ```

4. Name the two images. `OLD` runs now. `NEW` is the newest commit with a green image.

   ```sh
   OLD=$(git rev-parse "$(live_version | cut -d+ -f2)")
   NEW=$(gh run list -R $R --workflow hupo-image.yml --branch hupo --status success -L 1 --json headSha -q '.[0].headSha')
   gh run list -R $R --workflow hupo-image.yml --commit "$OLD" --json conclusion -q '.[].conclusion'
   echo "OLD=$OLD; NEW=$NEW" | tee ~/hupo-predeploy/images.sh
   ```

   The third command must print `success`. Stop if `OLD` and `NEW` are the same. A commit that
   only changes documents builds no image, so `NEW` can be older than the tip of `hupo`.
5. **From here until Check passes, add nothing to the app.** Quit the menu bar app too: it writes
   focus and breathing sessions. **Close the app on the phone and every browser tab too, and open
   none until Check passes**, which here means its steps 1 and 2. Then take a backup.

   ```sh
   api -X POST $B/api/v1/backups/run; echo
   sleep 20
   api $B/api/v1/backups | jq '{running, lastRun: (.lastRun | {kind, status, error})}'
   ```

   Wait for `manual` and `succeeded`. While `running` is not `null`, repeat the last line. Stop
   on `failed`. **Not rehearsed** against the real backup store.
6. Keep a copy on the Mac. The server keeps 7 backups, so this one is deleted after about a week.

   ```sh
   FILE=$(newest_backup) && get_backup "$FILE" && ls -l ~/hupo-predeploy/"$FILE"
   ```

   The date and time in the file name (UTC) must be the backup you just took.
7. Take a Fly snapshot of the volume with `fly volumes snapshots create` and wait until it is
   listed; it is the second way back and holds the stored passwords. **Not rehearsed** on the live
   volume.

   ```sh
   fly volumes list -a hupomnemata
   fly volumes snapshots create <volume id> -a hupomnemata
   fly volumes snapshots list <volume id> -a hupomnemata
   ```

   The list holds the daily snapshots too: yours is the newest. Repeat the last line until it is
   there. Fly keeps it 5 days. [RECOVER.md](RECOVER.md#3-make-the-volume), step 3, makes a volume
   from it.
8. Save the counts and the list of ids.

   ```sh
   counts > ~/hupo-predeploy/counts-before.txt
   items > ~/hupo-predeploy/items-before.json
   cat ~/hupo-predeploy/counts-before.txt
   lost
   ```

   `lost` must print `lost: 0` here.

### Deploy

**Not rehearsed** on Fly.

```sh
fly deploy -c hupo/fly.toml --image registry.fly.io/hupomnemata:$NEW --ha=false
```

The new server upgrades the database when it starts. In the rehearsal no item was lost or changed.

### Check

1. The version must be `dev+` and the first 7 characters of `NEW`.

   ```sh
   api $B/healthz; echo
   ```

2. Compare the counts.

   ```sh
   counts > ~/hupo-predeploy/counts-after.txt
   diff ~/hupo-predeploy/counts-before.txt ~/hupo-predeploy/counts-after.txt
   ```

   Going to OpenTodo 1.25.2, the only differences are four new, empty kinds:

   ```text
   > goal_links 0
   > goal_metric_entries 0
   > goals 0
   > resurface 0
   ```

   If a number went down, run `lost` before anything else. The server removes for good what has
   been in the Trash for over 30 days, along with its comments, time entries and, for a project,
   its tasks. That lowers the counts after a good upgrade, and `lost` leaves it out.

   ```sh
   lost
   ```

   `lost: 0` means Trash cleanup explains the drop, so stay. Anything else: take the way back.
3. Record what is live. The weekly upstream check reads the newest `deployed-*` tag.

   ```sh
   git push origin "${NEW}:refs/tags/deployed-$(date +%Y%m%d)-${NEW:0:7}"
   ```

4. **Not rehearsed.** In the browser:
   - Today and one project look right.
   - Settings → Server → Backups → **Back up now** succeeds.
   - Calendar sync still shows as connected.
   - With the web app installed, `https://hupomnemata.fly.dev/hupo/blocked.html` shows the
     blocked page, not the app.
5. When you accept the deploy, delete the older backup copies. This keeps the newest one.

   ```sh
   (cd ~/hupo-predeploy && ls opentodo-* | sed '$d' | xargs rm -f --)
   ```

### Way back

Use it if Check fails or the new server does not start.

**Everything added after the backup is lost**: tasks, notes, time entries, ticked boxes. A
phone or browser that still holds a change may send it back when it next syncs. Do not count on it.

The order is: old image first, then restore in the app.

1. Put the old image back. **Not rehearsed** on Fly. Run this from the clone. The first two lines
   load the helpers and image names, also in a new window.

   ```sh
   . scripts/hupo-deploy-helpers.sh
   . ~/hupo-predeploy/images.sh
   fly deploy -c hupo/fly.toml --image registry.fly.io/hupomnemata:$OLD --ha=false
   ```

   The old server starts on the upgraded data. Do not stop here: OpenTodo
   [does not support downgrades](../docs/stability.md#upgrades).

   **If the old server does not start, you cannot sign in, or the restore screen fails, destroy the
   machine but never the volume, then do [RECOVER.md](RECOVER.md#restore) step 4 Restore and steps
   5 to 7.** They take the place of steps 2 and 3 here; then do steps 4 and 5 here. These lines
   destroy the machine and set the names that RECOVER.md uses. **Not rehearsed** on an upgraded
   database.

   ```sh
   . scripts/hupo-deploy-helpers.sh
   . ~/hupo-predeploy/images.sh
   fly machine list -a hupomnemata
   fly machine destroy <machine id> -a hupomnemata --force
   fly volumes list -a hupomnemata
   VOL=<volume id>
   IMAGE=registry.fly.io/hupomnemata:$OLD
   FILE=$(cd ~/hupo-predeploy && ls opentodo-* | tail -1)
   ```

2. Sign in as the owner. Open Settings → Server → Backups → **Restore from a backup** →
   **Upload a file**. In `~/hupo-predeploy`, choose the newest `opentodo-` file: the one from
   Before step 6. The names sort by date. If it asks for a passphrase, copy it with:

   ```sh
   security find-generic-password -a hupomnemata -s hupo-backup-passphrase -w | tr -d '\n' | pbcopy
   ```

3. The preview must say it was made by `dev+` and the first 7 characters of `OLD`. Its totals
   leave out deleted items, so they are lower than your counts. Type `RESTORE`, then choose
   **Restore and restart**.

   Rehearsed with the requests this screen sends. **Not rehearsed**: the screen itself, and
   **From the backup destination**.
4. Check. The version is `dev+` and the first 7 characters of `OLD`, and `diff` prints nothing.

   ```sh
   api $B/healthz; echo
   counts | diff ~/hupo-predeploy/counts-before.txt -
   ```

   If a number is lower, run `lost`. The old server cleans the Trash too, so `lost: 0` means the
   restore is good.
5. Remove the tag of the deploy you took back, if one was pushed:
   `git push origin :refs/tags/deployed-<date>-<commit>`.

Keep in mind:

- Restore only onto the same Fly volume. Passwords for calendar sync, backups and email are in
  `/data/secrets`, which backups leave out. A new empty volume would lose them; only one made from
  a snapshot has them.
- The restore keeps the replaced database on the server, listed under **Safety copies**. Delete
  it only when you need nothing from it.
- The old server cannot restore a backup that the new server made. Use the one from Before.
- **Not rehearsed**: what phones and browsers do after this way back, on the older image. After a
  restore in the [recovery rehearsal](RECOVER.md#what-the-other-apps-do), a phone-size browser sent
  back tasks added after the backup.
