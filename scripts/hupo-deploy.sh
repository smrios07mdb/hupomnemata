#!/usr/bin/env bash
# Hupomnemata fork only (not upstream). Deploys the newest green image from the Mac, in the
# order of hupo/DEPLOY.md, and stops at the first surprise.
#
#   scripts/hupo-deploy.sh            deploy, after you type DEPLOY
#   scripts/hupo-deploy.sh --dry-run  every check up to the deploy; changes nothing
#   scripts/hupo-deploy.sh --back     the old image again, then the restore steps
#
# It runs with macOS's own bash 3.2. Tests: node --test scripts/hupo-deploy.test.mjs
set +x # a trace would print the secrets
set -euo pipefail
umask 077

usage() { sed -n '5,7s/^# *//p' "$0"; }
say() { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }

deploying='' # new or old: the image that Fly may have started
stop() {
  printf '\nSTOPPED: %s\n' "$*" >&2
  case $deploying in
    new) say "The new image may be live. To go back: scripts/hupo-deploy.sh --back" >&2 ;;
    old)
      say "The old image may be live, on the upgraded data. Do not leave it like that:" >&2
      say "run scripts/hupo-deploy.sh --back again, then restore the backup as it says." >&2
      say 'If the old server does not start: "Way back", step 1, in hupo/DEPLOY.md.' >&2
      say 'By hand: "Way back" in hupo/DEPLOY.md.' >&2
      ;;
    *) say "Nothing was deployed." >&2 ;;
  esac
  exit 1
}

# ask <question>: waits for a line, and sets answer.
ask() {
  printf '\n%s ' "$1"
  IFS= read -r answer || stop "there was no answer."
}

# confirm <word> <question>: anything but the word stops.
confirm() {
  local answer=''
  ask "$2"
  [ "$answer" = "$1" ] || stop "you did not type $1."
}

is_commit() { [[ $1 =~ ^[0-9a-f]{40}$ ]]; }

check_sign_in() {
  step "Sign-in"
  local tool
  for tool in fly gh jq curl security git; do
    command -v "$tool" > /dev/null || stop "$tool is not installed."
  done
  fly auth whoami > /dev/null 2>&1 || stop "you are not signed in to Fly. Run: fly auth login"
  [ "$1" = fly ] || gh auth status > /dev/null 2>&1 || stop "you are not signed in to GitHub. Run: gh auth login"
  say "ok"
}

# Names every missing item, each with how to add it. The values are only tested, never printed.
# The deploy needs no passphrase or owner password itself: the way back does.
check_keychain() {
  step "Keychain"
  local item missing=''
  if [ -z "$(api_token 2> /dev/null)" ]; then
    say "Missing: the menu bar app token. Sign in to the menu bar app."
    missing=1
  fi
  for item in hupo-backup-passphrase hupo-owner-password hupo-b2-endpoint hupo-b2-bucket hupo-b2-key-id hupo-b2-app-key; do
    [ -z "$(backup_key "$item" 2> /dev/null)" ] || continue
    # With -w last, security asks for the value, so it stays out of the shell history.
    say "Missing or empty: $item. Add it: security add-generic-password -U -a hupomnemata -s $item -w"
    missing=1
  done
  [ -z "$missing" ] || stop "the Keychain lacks what is listed above."
  say "ok"
}

CLOSE_APPS="Close the app on the phone and every browser tab too, and open none until Check passes."

# The snapshot is the second way back: it holds the stored passwords, which backups leave out.
ask_snapshot() {
  step "Snapshot"
  cat << END
Take a Fly snapshot of the volume. It is the second way back and holds the stored passwords.
In another window:
  fly volumes list -a hupomnemata
  fly volumes snapshots create <volume id> -a hupomnemata
  fly volumes snapshots list <volume id> -a hupomnemata
Wait until the new one is listed. The daily snapshots are listed too.
END
  confirm SNAPSHOT "Type SNAPSHOT when it is listed:"
}

# The clone must be the hupo branch on GitHub: hupo/fly.toml comes from it.
check_clone() {
  step "Clone"
  local before tip
  if [ -z "$dry" ]; then
    before=$(git rev-parse HEAD)
    { git switch --quiet hupo && git pull --quiet --ff-only; } || stop "the clone could not be updated."
    # The pull may have changed this script.
    [ "$(git rev-parse HEAD)" = "$before" ] || exec scripts/hupo-deploy.sh
  fi
  tip=$(git ls-remote origin refs/heads/hupo | cut -f1) || stop "GitHub could not be read."
  [ "$(git rev-parse HEAD)" = "$tip" ] || stop "the clone is not at the tip of hupo. Run: git switch hupo && git pull"
  git diff --quiet HEAD -- hupo scripts || stop "hupo/ or scripts/ has changes that are not committed."
  say "hupo at ${tip:0:7}"
}

find_images() {
  step "Images"
  local version results
  version=$(live_version) || stop "the live server did not answer."
  [[ $version =~ ^dev\+([0-9a-f]{7,40})$ ]] ||
    stop "the live server gave no usable version. An empty one means the menu bar app's token was refused."
  OLD=$(git rev-parse --verify --quiet "${BASH_REMATCH[1]}^{commit}") || stop "the live commit is not in this clone."
  NEW=$(gh run list -R "$R" --workflow hupo-image.yml --branch hupo --status success -L 1 --json headSha -q '.[0].headSha') ||
    stop "the image builds could not be read."
  is_commit "$NEW" || stop "no green image was found."
  say "Live: ${OLD:0:7}. Newest green image: ${NEW:0:7}."
  [ "$OLD" != "$NEW" ] || stop "the newest image is already live."
  results=$(gh run list -R "$R" --workflow hupo-image.yml --commit "$OLD" --json conclusion -q '.[].conclusion') ||
    stop "the live commit's image build could not be read."
  grep -qx success <<< "$results" || stop "the live commit has no green image, so there would be no way back."
  git merge-base --is-ancestor "$OLD" "$NEW" 2> /dev/null ||
    stop "the newest image does not contain the live commit. OpenTodo does not support downgrades."
}

backup_status() { api "$B/api/v1/backups"; }

# Sets ARCHIVE to the file name of a manual backup that this run started and that succeeded.
take_backup() {
  step "Backup"
  local before status run tries=0
  status=$(backup_status) || stop "the backup status could not be read."
  before=$(jq -r '.lastRun.id // ""' <<< "$status") || stop "the backup status could not be read."
  api -X POST "$B/api/v1/backups/run" > /dev/null || stop "the backup did not start."
  while :; do
    sleep 5
    status=$(backup_status) || stop "the backup status could not be read."
    run=$(jq -r --arg before "$before" 'select(.running == null) | .lastRun // empty |
      select(.id != $before and .kind == "manual") | .status' <<< "$status") || stop "the backup status could not be read."
    case $run in
      succeeded) break ;;
      '') ;;
      *) stop "the backup $run: $(jq -r '.lastRun.error' <<< "$status")" ;;
    esac
    tries=$((tries + 1))
    [ "$tries" -lt 120 ] || stop "the backup did not finish in 10 minutes."
  done
  ARCHIVE=$(jq -r '.lastRun.archiveName' <<< "$status")
  say "succeeded"
}

download_backup() {
  local newest
  newest=$(newest_backup) || stop "the backup store could not be read."
  if [ -n "$dry" ]; then
    ARCHIVE=$newest
  fi
  [[ $ARCHIVE =~ ^opentodo-[0-9]{8}-[0-9]{6}-[0-9a-f]{8}\.tar(\.gz)?(\.enc)?$ ]] || stop "the backup has an unexpected file name."
  [ "$newest" = "$ARCHIVE" ] || stop "the newest file in the backup store is not the backup just taken."
  get_backup "$ARCHIVE" || stop "the backup could not be downloaded."
  [ -s "$PREDEPLOY/$ARCHIVE" ] || stop "the downloaded backup is empty."
  say "Downloaded $ARCHIVE"
}

# save_state: counts and ids, and the proof that the check for lost items works.
save_state() {
  step "Counts"
  local result
  counts > "$PREDEPLOY/counts-before.txt" || stop "the counts could not be read."
  [ -s "$PREDEPLOY/counts-before.txt" ] || stop "the counts are empty."
  items > "$PREDEPLOY/items-before.json" || stop "the list of ids could not be read."
  result=$(lost) || stop "the check for lost items did not run."
  [ "$result" = "lost: 0" ] || stop "items went missing before the deploy: $result"
  printf 'OLD=%s; NEW=%s\n' "$OLD" "$NEW" > "$PREDEPLOY/images.sh"
  say "saved"
}

count_of() { awk -v kind="$1" '$1 == kind { n = $2 } END { print n + 0 }' "$PREDEPLOY/counts-before.txt"; }

summary() {
  step "Summary"
  say "Live now:  ${OLD:0:7}  $(git log -1 --format=%cs "$OLD")"
  say "Deploying: ${NEW:0:7}  $(git log -1 --format=%cs "$NEW"), $(git rev-list --count "$OLD..$NEW") commits newer"
  say "Changes:   https://github.com/$R/compare/${OLD:0:7}...${NEW:0:7}"
  say "Backup:    $ARCHIVE, $(($(wc -c < "$PREDEPLOY/$ARCHIVE") / 1024)) KB"
  say "Items:     $(awk '{ n += $2 } END { print n + 0 }' "$PREDEPLOY/counts-before.txt") in total;" \
    "$(count_of tasks) tasks, $(count_of projects) projects, $(count_of notes) notes, with Trash"
  say "The new server upgrades the database when it starts."
  say "$CLOSE_APPS"
}

# The set of files the way back needs changes all at once, just before the deploy. A run that
# stops earlier leaves the previous set as it was.
keep_files() {
  {
    mkdir -p "$HOME/hupo-predeploy" && chmod 700 "$HOME/hupo-predeploy" &&
      mv "$PREDEPLOY/$ARCHIVE" "$PREDEPLOY/counts-before.txt" "$PREDEPLOY/items-before.json" \
        "$PREDEPLOY/images.sh" "$HOME/hupo-predeploy/"
  } || stop "the files for the way back could not be saved."
  PREDEPLOY=$HOME/hupo-predeploy
}

put_image() { fly deploy -c hupo/fly.toml --image "registry.fly.io/hupomnemata:$1" --ha=false; }

check_version() {
  step "Version"
  local version='' tries=0
  while :; do
    version=$(live_version 2> /dev/null) || version=''
    [ "$version" != "dev+${NEW:0:7}" ] || break
    tries=$((tries + 1))
    [ "$tries" -lt 12 ] || stop "the live version is '${version:-unknown}', not dev+${NEW:0:7}."
    sleep 5
  done
  say "$version"
}

check_counts() {
  step "Counts"
  local dropped result
  counts > "$PREDEPLOY/counts-after.txt" || stop "the counts could not be read."
  [ -s "$PREDEPLOY/counts-after.txt" ] || stop "the counts are empty."
  diff "$PREDEPLOY/counts-before.txt" "$PREDEPLOY/counts-after.txt" && say "no difference"
  # A kind that is not listed any more counts as 0.
  dropped=$(awk 'NR == FNR { now[$1] = $2; next } now[$1] + 0 < $2 { print $1 }' \
    "$PREDEPLOY/counts-after.txt" "$PREDEPLOY/counts-before.txt") || stop "the counts could not be compared."
  [ -n "$dropped" ] || return 0
  result=$(lost) || stop "a count went down and the check for lost items did not run."
  say "$result"
  [ "$(head -1 <<< "$result")" = "lost: 0" ] || stop "items are missing after the deploy."
  say "Trash cleanup explains the drop."
}

browser_checks() {
  step "Left to do in the browser"
  cat << END
1. Today and one project look right.
2. Settings > Server > Backups > Back up now succeeds.
3. Calendar sync still shows as connected.
4. With the web app installed, $B/hupo/blocked.html shows the blocked page, not the app.
5. Open the menu bar app again.

If one fails: scripts/hupo-deploy.sh --back
When you accept the deploy, delete the older backup copies:
  (cd ~/hupo-predeploy && ls opentodo-* | sed '\$d' | xargs rm -f --)
END
}

push_tag() {
  local tag
  tag="deployed-$(date +%Y%m%d)-${NEW:0:7}"
  step "Tag"
  if git push --quiet origin "$NEW:refs/tags/$tag"; then
    say "$tag"
  else
    say "The deploy is good, but the tag was not pushed. Run:" >&2
    say "  git push origin $NEW:refs/tags/$tag" >&2
    return 1
  fi
}

deploy() {
  local tagged=0
  check_keychain
  check_sign_in all
  check_clone
  PREDEPLOY=$(mktemp -d "${TMPDIR:-/tmp}/hupo-deploy.XXXXXX")
  # shellcheck disable=SC2064 # this folder, not what PREDEPLOY names later
  trap "rm -rf '$PREDEPLOY'" EXIT
  find_images
  if [ -n "$dry" ]; then
    step "Backup"
    say "Dry run: no new backup. Checking the newest one instead."
  else
    step "Menu bar app"
    say "Quit it now, and add nothing to the app until this is done."
    say "What you add after the backup is lost if you go back."
    say "$CLOSE_APPS"
    ask "Press Return when they are closed."
    take_backup
  fi
  download_backup
  save_state
  summary
  if [ -n "$dry" ]; then
    printf '\nDry run: everything up to the deploy is fine. Nothing was changed.\n'
    return
  fi
  ask_snapshot
  confirm DEPLOY "Type DEPLOY to go on:"

  keep_files
  step "Deploy"
  deploying=new
  put_image "$NEW" || stop "fly deploy failed."
  check_version
  check_counts
  push_tag || tagged=1
  browser_checks
  return "$tagged"
}

back() {
  local images archive tag
  check_sign_in fly
  images=$(cat "$PREDEPLOY/images.sh" 2> /dev/null) || stop "no earlier deploy is saved in ~/hupo-predeploy."
  [[ $images =~ ^OLD=([0-9a-f]{40})\;\ NEW=([0-9a-f]{40})$ ]] || stop "images.sh in ~/hupo-predeploy is not as expected."
  OLD=${BASH_REMATCH[1]}
  NEW=${BASH_REMATCH[2]}
  archive=$(cd "$PREDEPLOY" && find . -name 'opentodo-*' | sed 's#^\./##' | LC_ALL=C sort | tail -1)
  [ -n "$archive" ] || stop "there is no backup to restore in ~/hupo-predeploy."

  step "Way back"
  say "Old image: ${OLD:0:7}, in place of ${NEW:0:7}."
  say "Backup:    $archive"
  say "Everything added after that backup is lost when you restore it."
  confirm BACK "Type BACK to put the old image back:"
  deploying=old
  put_image "$OLD" || stop "fly deploy failed."

  step "Do not stop here: restore the backup"
  cat << END
The old server now runs on the upgraded data, which OpenTodo does not support.

1. Sign in as the owner at $B. Open Settings > Server > Backups >
   Restore from a backup > Upload a file. Choose this file in ~/hupo-predeploy:
     $archive
   If it asks for a passphrase, copy it with:
     security find-generic-password -a hupomnemata -s hupo-backup-passphrase -w | tr -d '\\n' | pbcopy
2. The preview must say it was made by dev+${OLD:0:7}.
   Type RESTORE, then choose Restore and restart.
3. Check, from this clone. The version is dev+${OLD:0:7} and diff prints nothing:
     . scripts/hupo-deploy-helpers.sh
     live_version
     counts | diff ~/hupo-predeploy/counts-before.txt -
   If a number is lower, run: lost
   "lost: 0" means the restore is good.

If the old server does not start, you cannot sign in, or the restore screen fails:
"Way back", step 1, in hupo/DEPLOY.md.
END
  tag=$(git ls-remote origin "refs/tags/deployed-*-${NEW:0:7}" 2> /dev/null | cut -f2 | tail -1) || tag=''
  if [ -n "$tag" ]; then
    say "4. ${NEW:0:7} is not live any more. Remove its tag:"
    say "     git push origin :$tag"
  fi
}

main() {
  dry=''
  local mode=deploy
  case ${1-} in
    '') ;;
    --dry-run) dry=1 ;;
    --back) mode=back ;;
    -h | --help) usage && return ;;
    *) usage >&2 && exit 2 ;;
  esac
  [ $# -le 1 ] || { usage >&2 && exit 2; }
  cd "$(dirname "$0")/.."
  # shellcheck source=scripts/hupo-deploy-helpers.sh
  . scripts/hupo-deploy-helpers.sh
  trap 'stop "interrupted."' INT
  "$mode"
}

# On one line with exit, so that a pull that replaces this file cannot change this run.
main "$@"; exit
