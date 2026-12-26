#!/usr/bin/env bash
# Hupomnemata fork only (not upstream). Proves on the Mac that the newest backup opens.
#
#   scripts/hupo-restore-test.sh            restore it into a temporary folder, check it, push a tag
#   scripts/hupo-restore-test.sh --dry-run  every check before that; downloads and changes nothing
#   scripts/hupo-restore-test.sh --install  run the test on the 1st of each month
#
# It never calls the live server, and it only lists and reads the backup store. When it passes
# it pushes restore-ok-<date>; the daily watch is red when the newest is too old
# (hupo/ARCHITECTURE.md, "The restore test"). It says when, pass or fail and how long, nothing
# about the data. macOS's own bash 3.2 runs it. Tests: node --test scripts/hupo-restore-test.test.mjs
set +x # a trace would print the secrets
set -euo pipefail
umask 077

LABEL=net.mdblabs.hupomnemata.restore-test
BLOCK='(version 1)(allow default)(deny network-outbound)'
PROBE='exec 3<>/dev/udp/127.0.0.1/9' # opens a socket and sends nothing

usage() { sed -n '4,6s/^# *//p' "$0"; }
say() { printf '%s\n' "$*"; }
now() { date '+%Y-%m-%d %H:%M'; } # every monthly run goes to one log

WORK=''
server=''
stop() {
  say "$(now) FAILED after $SECONDS seconds: $*" >&2
  exit 1
}

# The folder holds the open backup, so it goes however the run ends.
cleanup() {
  if [ -n "$server" ]; then
    { kill -9 "$server" && wait "$server"; } 2> /dev/null || true
  fi
  [ -z "$WORK" ] || rm -rf "$WORK"
}

# The error a command left in a file, without the folder's path.
why() { grep '^opentodo' "$1" | tail -1 | sed "s#$WORK/*##g"; }

check_tools() {
  local tool item
  for tool in git go jq curl security sandbox-exec sqlite3 tar; do
    command -v "$tool" > /dev/null || stop "$tool is not installed."
  done
  for item in hupo-b2-endpoint hupo-b2-bucket hupo-b2-key-id hupo-b2-app-key hupo-backup-passphrase; do
    [ -n "$(backup_key "$item" 2> /dev/null)" ] || stop "the Keychain item $item is missing or empty."
  done
}

# The restored server holds real accounts, reminders and calendars. It must reach nobody.
check_block() {
  /bin/bash -c "$PROBE" 2> /dev/null || stop "the check for blocked connections does not work on this Mac."
  if sandbox-exec -p "$BLOCK" /bin/bash -c "$PROBE" 2> /dev/null; then
    stop "outgoing connections could not be blocked."
  fi
}

# Sets TIP to the newest commit of hupo. It is never older than the live server, and an older
# server refuses a newer backup. A Mac that has just woken up may not be online yet.
find_tip() {
  local tries=1
  while :; do
    TIP=$(git ls-remote origin refs/heads/hupo 2> /dev/null | cut -f1) || TIP=''
    [[ ! $TIP =~ ^[0-9a-f]{40}$ ]] || return 0
    [ -z "$dry" ] && [ "$tries" -lt 10 ] || stop "GitHub could not be read."
    tries=$((tries + 1))
    sleep 30
  done
}

# Without the right to push, a good test would still end in a red watch.
check_push() {
  git push --quiet --dry-run origin HEAD:refs/tags/restore-ok-check 2> /dev/null ||
    stop "git may not push to GitHub from here."
}

find_backup() {
  ARCHIVE=$(newest_backup 2> /dev/null) || stop "the backup store could not be read, or it is empty."
  [[ $ARCHIVE =~ ^opentodo-[0-9]{8}-[0-9]{6}-[0-9a-f]{8}\.tar(\.gz)?\.enc$ ]] ||
    stop "the newest backup is not encrypted, or has an unexpected file name."
}

build_server() {
  git fetch --quiet --no-tags origin "$TIP" 2> /dev/null || stop "the newest commit could not be fetched."
  mkdir "$WORK/source"
  git archive "$TIP" | tar -x -C "$WORK/source" || stop "the source could not be unpacked."
  # Without the web app's files: only the API is asked.
  (cd "$WORK/source" && CGO_ENABLED=0 go build -trimpath -ldflags="-X main.version=dev+${TIP:0:7}" \
    -o "$WORK/opentodo" ./cmd/opentodo) > /dev/null 2>&1 || stop "the server could not be built."
}

# opentodo_here <command> [arguments]: works on the restored data, and reaches nobody. The empty
# environment keeps out any OPENTODO_ setting of this Mac. It replaces the shell that calls it,
# so that the server's process id is the server's own and cleanup stops it.
opentodo_here() {
  exec env -i PATH="$PATH" HOME="$WORK" OPENTODO_DATA_DIR="$WORK/data" OPENTODO_ADDR="${B#http://}" \
    sandbox-exec -p "$BLOCK" "$WORK/opentodo" "$@"
}

restore_backup() {
  local result=0
  get_backup "$ARCHIVE" 2> /dev/null || stop "the backup could not be downloaded."
  backup_key hupo-backup-passphrase | tr -d '\n' > "$WORK/passphrase"
  mkdir "$WORK/data"
  (opentodo_here restore --passphrase-file "$WORK/passphrase" "$WORK/$ARCHIVE") > "$WORK/restore.log" 2>&1 ||
    result=$?
  rm -f "$WORK/passphrase"
  [ "$result" = 0 ] || stop "the backup did not restore. $(why "$WORK/restore.log")"
}

# Makes a way in on the restored copy: a one-time link for its owner, without the second step and
# without the server's rule that asks for one (KeyMFARequired in internal/auth/mfa.go).
# So the test needs no password or token of the live server.
make_link() {
  (opentodo_here reset-owner-password) > "$WORK/link" 2> "$WORK/link.log" ||
    stop "the restored data has no owner. $(why "$WORK/link.log")"
  OWNER=$(sed -n 's/^password reset link for the owner \(.*\) (valid until .*/\1/p' "$WORK/link")
  LINK=$(sed -n 's#^ *http.*/reset/\([^/ ]*\)$#\1#p' "$WORK/link")
  [ -n "$OWNER" ] && [ -n "$LINK" ] || stop "the one-time link could not be read."
  (opentodo_here mfa-reset "$OWNER") > /dev/null 2>&1 || stop "the owner's second step could not be removed."
  sqlite3 "$WORK/data/opentodo.db" "DELETE FROM settings WHERE key = 'mfa.required'" > /dev/null 2>&1 ||
    stop "the rule for a second step could not be removed."
}

# post <path>: sends standard input as JSON. The address holds the link, so it goes in a file.
post() {
  printf 'url = "%s%s"\n' "$B" "$1" > "$WORK/request"
  curl -sS --fail --max-time 60 -K "$WORK/request" -c "$WORK/cookies" \
    -H 'Content-Type: application/json' -d @- > /dev/null 2>&1
}

sign_in() {
  local password
  password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
  { PW=$password jq -n '{password: env.PW}' | post "/api/v1/password-resets/$LINK" &&
    PW=$password OWNER=$OWNER jq -n '{email: env.OWNER, password: env.PW}' | post /api/v1/auth/login; } ||
    stop "the owner could not sign in to the restored server."
}

pick_address() {
  local port
  while :; do
    port=$((20000 + RANDOM % 20000))
    # Nobody may be listening there already.
    (exec 3<> "/dev/tcp/127.0.0.1/$port") 2> /dev/null || break
  done
  B=http://127.0.0.1:$port
  export no_proxy=127.0.0.1 NO_PROXY=127.0.0.1
}

start_server() {
  local tries=0
  opentodo_here > "$WORK/server.log" 2>&1 &
  server=$!
  until curl -s --fail --max-time 5 "$B/healthz" > /dev/null 2>&1; do
    kill -0 "$server" 2> /dev/null || stop "the server did not start on the backup. $(why "$WORK/server.log")"
    tries=$((tries + 1))
    [ "$tries" -lt 120 ] || stop "the server did not answer in 2 minutes."
    sleep 1
  done
}

check_export() {
  local tasks
  [ "$(live_version 2> /dev/null)" = "dev+${TIP:0:7}" ] ||
    stop "the restored server did not say it is the one just built."
  if ! counts > "$WORK/counts" 2> /dev/null; then
    if curl -s --max-time 60 -b "$WORK/cookies" "$B/api/v1/export" | grep -q mfa_enrolment_required; then
      stop "the backup restored, but the server asks its owner for a second step. Fix make_link in this script."
    fi
    stop "the export did not answer."
  fi
  tasks=$(awk '$1 == "tasks" { print $2 }' "$WORK/counts")
  [ "${tasks:-0}" -gt 0 ] || stop "the export holds no tasks."
}

# Twice on one day is one tag.
push_tag() {
  local tag found
  tag="restore-ok-$(date -u +%Y%m%d)"
  found=$(git ls-remote origin "refs/tags/$tag" 2> /dev/null) || stop "the backup is good, but GitHub could not be read."
  [ -n "$found" ] || git push --quiet origin "$TIP:refs/tags/$tag" 2> /dev/null ||
    stop "the backup is good, but the tag was not pushed. Run the test again."
}

restore_test() {
  local temp=${TMPDIR:-/tmp}
  temp=${temp%/}
  # What a power cut left behind. A run that is still going is younger than this.
  find "$temp" -maxdepth 1 -type d -name 'hupo-restore-test.*' -mmin +1440 -exec rm -rf {} +
  trap cleanup EXIT
  trap 'stop "interrupted."' INT TERM HUP
  check_tools
  check_block
  find_tip
  check_push
  find_backup
  if [ -n "$dry" ]; then
    say "Dry run: everything before the download is fine. Nothing was downloaded or changed."
    return
  fi
  WORK=$(mktemp -d "$temp/hupo-restore-test.XXXXXX")
  # shellcheck disable=SC2034 # get_backup saves into it
  PREDEPLOY=$WORK
  build_server
  pick_address
  restore_backup
  make_link
  start_server
  sign_in
  check_export
  push_tag
  say "$(now) PASSED in $SECONDS seconds: the newest backup opens."
}

install_job() {
  local agents=$HOME/Library/LaunchAgents plist domain
  plist=$agents/$LABEL.plist
  domain=gui/$(id -u)
  [ "$(git rev-parse --absolute-git-dir)" = "$PWD/.git" ] ||
    stop "this is a temporary worktree. Run it from the clone that stays."
  [[ "$PWD$HOME" != *[\&\<\>\|\\]* ]] || stop "the clone's path has a character the job file cannot hold."
  mkdir -p "$agents" "$HOME/Library/Logs"
  sed "s|__CLONE__|$PWD|g; s|__HOME__|$HOME|g" hupo/restore-test.plist > "$plist"
  launchctl bootout "$domain/$LABEL" 2> /dev/null || true
  launchctl bootstrap "$domain" "$plist" || stop "launchd did not take the job. Run the command again."
  say "Installed: the 1st of each month at 10:00. The result goes to ~/Library/Logs/hupo-restore-test.log"
}

main() {
  dry=''
  local mode=restore_test
  [ $# -le 1 ] || { usage >&2 && exit 2; }
  case ${1-} in
    '') ;;
    --dry-run) dry=1 ;;
    --install) mode=install_job ;;
    -h | --help) usage && return ;;
    *) usage >&2 && exit 2 ;;
  esac
  cd "$(dirname "$0")/.."
  export GIT_TERMINAL_PROMPT=0
  # shellcheck source=scripts/hupo-deploy-helpers.sh
  . scripts/hupo-deploy-helpers.sh
  # The helpers name the live server and send its token. Nothing here may do either.
  B=http://127.0.0.1:9
  api() { curl -sS --fail --max-time 60 -b "$WORK/cookies" "$@"; }
  "$mode"
}

# On one line with exit, so that a pull that replaces this file cannot change this run.
main "$@"; exit
