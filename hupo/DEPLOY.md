# Deploy Hupomnemata

Run this on the Mac, from a clone of this repo, in one `zsh` window.

Rehearsed on 2026-12-22 on a copy of that day's backup, going from `45f8e3d` (OpenTodo 1.17.2)
to `a24a973` (OpenTodo 1.25.2). Both servers ran on the Mac with all outgoing connections
blocked. **Not rehearsed** marks what needs Fly, the live server or a screen.

## Before

1. Check you are signed in: `fly auth whoami` and `gh auth status`.
2. Set up the window. The helpers go into a file, so a new window can load them again.

   ```sh
   git switch hupo && git pull
   R=$(git remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#\.git$##')
   mkdir -p ~/hupo-predeploy && chmod 700 ~/hupo-predeploy
   cat > ~/hupo-predeploy/setup.sh <<'EOF'
   B=https://hupomnemata.fly.dev
   api() {
     printf 'Authorization: Bearer %s\n' "$(security find-generic-password -s net.mdblabs.hupomnemata.menubar -a api-token -w)" |
       curl -sS --fail-with-body -H @- "$@"
   }
   counts() {
     api $B/api/v1/export |
       jq -r 'to_entries[] | select(.value | type == "array") | "\(.key) \(.value | length)"' | sort
   }
   # One line of ids per item. No titles or text.
   items() {
     api $B/api/v1/export |
       jq -c 'if .format != "opentodo-export" then error("no export") else . end |
         [to_entries[] | select(.value | type == "array") | .key as $kind | .value[] |
         {kind: $kind, id, deleted_at, project_id, parent_id, task_id, note_id, series_id}]'
   }
   # Saved items that are gone now, leaving out what Trash cleanup removes.
   lost() {
     items > ~/hupo-predeploy/items-now.json || return
     jq -rn --slurpfile old ~/hupo-predeploy/items-before.json --slurpfile new ~/hupo-predeploy/items-now.json '
       ($old[0] // error("no saved list")) as $old | ($new[0] // error("no current list")) as $new |
       ((now - 30 * 86400) * 1000) as $cut |
       def has($set; $id): $set[$id // ""] // false;
       def ids: map({(.id): true}) | add // {};
       def grow: . as $g | ($g + ([$old[] | select(
           has($g; .task_id) or has($g; .note_id)
           or ((.kind | IN("tasks", "sections", "fields", "notes", "rules", "forms")) and has($g; .project_id))
           or (.kind == "tasks" and .deleted_at != null and has($g; .parent_id))
           or (.kind == "habit_tallies" and has($g; .series_id))
         )] | ids)) as $n | if ($n | length) == ($g | length) then $g else $n | grow end;
       ([$old[] | select((.kind | IN("tasks", "projects", "notes", "attachments"))
           and .deleted_at != null and .deleted_at < $cut)] | ids | grow) as $cleaned |
       ($new | map({(.kind + " " + .id): true}) | add // {}) as $have |
       [$old[] | select((has($have; .kind + " " + .id) or has($cleaned; .id)) | not)] |
       "lost: \(length)", (group_by(.kind)[] | "  \(.[0].kind) \(length)")'
   }
   EOF
   . ~/hupo-predeploy/setup.sh
   ```

3. Name the two images. `OLD` runs now. `NEW` is the newest commit with a green image.

   ```sh
   OLD=$(git rev-parse "$(api $B/healthz | jq -r .version | cut -d+ -f2)")
   NEW=$(gh run list -R $R --workflow hupo-image.yml --branch hupo --status success -L 1 --json headSha -q '.[0].headSha')
   gh run list -R $R --workflow hupo-image.yml --commit "$OLD" --json conclusion -q '.[].conclusion'
   echo "OLD=$OLD; NEW=$NEW" | tee ~/hupo-predeploy/images.sh
   ```

   The third command must print `success`. Stop if `OLD` and `NEW` are the same. A commit that
   only changes documents builds no image, so `NEW` can be older than the tip of `hupo`.
4. **From here until Check passes, add nothing to the app.** Quit the menu bar app too: it writes
   focus and breathing sessions. Then take a backup.

   ```sh
   api -X POST $B/api/v1/backups/run; echo
   sleep 20
   api $B/api/v1/backups | jq '{running, lastRun: (.lastRun | {kind, status, error})}'
   ```

   Wait for `manual` and `succeeded`. While `running` is not `null`, repeat the last line. Stop
   on `failed`. **Not rehearsed** against the real backup store.
5. Keep a copy on the Mac. The server keeps 7 backups, so this one is deleted after about a week.

   ```sh
   (
     cd ~/hupo-predeploy || exit
     k() { security find-generic-password -a hupomnemata -s "$1" -w; }
     EP=$(k hupo-b2-endpoint); EP=${EP#https://}; EP=${EP%/}
     ROOT="https://$EP/$(k hupo-b2-bucket)"
     s3() {
       printf 'user = "%s:%s"\n' "$(k hupo-b2-key-id)" "$(k hupo-b2-app-key)" |
         curl -sS --fail -K - --aws-sigv4 "aws:amz:$(echo "$EP" | cut -d. -f2):s3" "$@"
     }
     KEY=$(s3 "$ROOT?list-type=2&prefix=hupomnemata%2F" | grep -o '<Key>[^<]*' | sed 's/<Key>//' | sort | tail -1)
     s3 -o "${KEY##*/}" "$ROOT/$KEY" && ls -l "${KEY##*/}"
   )
   ```

   The date and time in the file name (UTC) must be the backup you just took.
6. Save the counts and the list of ids.

   ```sh
   counts > ~/hupo-predeploy/counts-before.txt
   items > ~/hupo-predeploy/items-before.json
   cat ~/hupo-predeploy/counts-before.txt
   lost
   ```

   `lost` must print `lost: 0` here.

## Deploy

**Not rehearsed** on Fly.

```sh
fly deploy -c hupo/fly.toml --image registry.fly.io/hupomnemata:$NEW --ha=false
```

The new server upgrades the database when it starts. In the rehearsal no item was lost or changed.

## Check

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
3. **Not rehearsed.** In the browser:
   - Today and one project look right.
   - Settings → Server → Backups → **Back up now** succeeds.
   - Calendar sync still shows as connected.
   - With the web app installed, `https://hupomnemata.fly.dev/hupo/blocked.html` shows the
     blocked page, not the app.
4. When you accept the deploy, delete the older backup copies. This keeps the newest one.

   ```sh
   (cd ~/hupo-predeploy && ls opentodo-* | sed '$d' | xargs rm -f --)
   ```

## Way back

Use it if Check fails or the new server does not start.

**Everything added after the backup is lost**: tasks, notes, time entries, ticked boxes. A
phone or browser that still holds a change may send it back when it next syncs. Do not count on it.

The order is: old image first, then restore in the app.

1. Put the old image back. **Not rehearsed** on Fly. Run this from the clone. The first two lines
   load the helpers and image names, also in a new window.

   ```sh
   . ~/hupo-predeploy/setup.sh
   . ~/hupo-predeploy/images.sh
   fly deploy -c hupo/fly.toml --image registry.fly.io/hupomnemata:$OLD --ha=false
   ```

   The old server starts on the upgraded data. Do not stop here: OpenTodo
   [does not support downgrades](../docs/stability.md#upgrades).
2. Sign in as the owner. Open Settings → Server → Backups → **Restore from a backup** →
   **Upload a file**. In `~/hupo-predeploy`, choose the newest `opentodo-` file: the one from
   Before step 5. The names sort by date. If it asks for a passphrase, copy it with:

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

Keep in mind:

- Restore only onto the same Fly volume. Passwords for calendar sync, backups and email are in
  `/data/secrets`, which backups leave out. A new volume would lose them.
- The restore keeps the replaced database on the server, listed under **Safety copies**. Delete
  it only when you need nothing from it.
- The old server cannot restore a backup that the new server made. Use the one from Before.
- **Not rehearsed**: what phones and browsers do after the way back.
