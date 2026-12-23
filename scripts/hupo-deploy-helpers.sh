# shellcheck shell=bash
# Hupomnemata fork only (not upstream). Loaded, never run, from the clone's top folder: by
# scripts/hupo-deploy.sh (bash) and by the manual steps in hupo/DEPLOY.md (zsh). So it has to
# work in both. Secrets go from the Keychain to curl's standard input, never into arguments.

# shellcheck disable=SC2034 # used by the script and the guide
R=$(git remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#\.git$##')
B=https://hupomnemata.fly.dev
PREDEPLOY=~/hupo-predeploy

api_token() { security find-generic-password -s net.mdblabs.hupomnemata.menubar -a api-token -w; }
backup_key() { security find-generic-password -a hupomnemata -s "$1" -w; }

api() {
  printf 'Authorization: Bearer %s\n' "$(api_token)" | curl -sS --fail-with-body -H @- "$@"
}

# The commit in the live server's version, 7 characters.
live_version() { api "$B/healthz" | jq -r .version; }

counts() {
  api "$B/api/v1/export" |
    jq -r 'if .format != "opentodo-export" then error("no export") else . end |
      to_entries[] | select(.value | type == "array") | "\(.key) \(.value | length)"' | LC_ALL=C sort
}

# One line of ids per item. No titles or text.
items() {
  api "$B/api/v1/export" |
    jq -c 'if .format != "opentodo-export" then error("no export") else . end |
      [to_entries[] | select(.value | type == "array") | .key as $kind | .value[] |
      {kind: $kind, id, deleted_at, project_id, parent_id, task_id, note_id, series_id}]'
}

# Saved items that are gone now, leaving out what Trash cleanup removes.
lost() {
  items > "$PREDEPLOY/items-now.json" || return
  jq -rn --slurpfile old "$PREDEPLOY/items-before.json" --slurpfile new "$PREDEPLOY/items-now.json" '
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

# store_get <path and query> [curl options]: reads from the backup store. The address goes to
# standard input with the key, so the bucket stays out of the arguments too.
store_get() {
  local endpoint what=$1
  shift
  endpoint=$(backup_key hupo-b2-endpoint)
  endpoint=${endpoint#https://}
  endpoint=${endpoint%/}
  printf 'user = "%s:%s"\nurl = "https://%s/%s%s"\n' "$(backup_key hupo-b2-key-id)" \
    "$(backup_key hupo-b2-app-key)" "$endpoint" "$(backup_key hupo-b2-bucket)" "$what" |
    curl -sS --fail -K - --aws-sigv4 "aws:amz:$(echo "$endpoint" | cut -d. -f2):s3" "$@"
}

# The file name of the newest backup in the store. The names sort by date.
newest_backup() {
  store_get '?list-type=2&prefix=hupomnemata%2F' | grep -o '<Key>[^<]*' |
    sed 's/<Key>//; s#.*/##' | grep '^opentodo-' | LC_ALL=C sort | tail -1
}

# get_backup <file name>: saves it in the private folder. A broken download leaves no file
# that looks like a backup.
get_backup() {
  store_get "/hupomnemata/$1" -o "$PREDEPLOY/part-$1" && mv "$PREDEPLOY/part-$1" "$PREDEPLOY/$1"
}
