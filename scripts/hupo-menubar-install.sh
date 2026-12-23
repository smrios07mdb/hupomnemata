#!/usr/bin/env bash
# Hupomnemata fork only (not upstream). Builds the menu bar app and installs it over the one
# that is in use, and stops at the first surprise.
#
#   scripts/hupo-menubar-install.sh            check, build, replace the app and start it
#   scripts/hupo-menubar-install.sh --dry-run  every check and the build; replaces nothing
#   scripts/hupo-menubar-install.sh --back     the app from before the last install again
#
# It runs with macOS's own bash 3.2. Tests: node --test scripts/hupo-menubar-install.test.mjs
set -euo pipefail

usage() { sed -n '5,7s/^# *//p' "$0"; }
say() { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }

IDENTITY='Hupomnemata Local Signing'
EXE=hupomnemata-menubar
APPS=${HUPO_APPLICATIONS_DIR:-/Applications} # the tests set it
LOGIN=$HOME/Library/LaunchAgents/net.mdblabs.hupomnemata.menubar.plist
KEEP=$HOME/hupo-menubar-previous
PREVIOUS=$KEEP/Hupomnemata.previous # no .app, so that macOS does not list a second app
ASIDE=$KEEP/aside                   # the installed app, while another one takes its place
INCOMING=$KEEP/incoming             # the new build, copied before anything is touched

app=''     # the path of the installed app
done_to='' # aside: the app is moved away. new or back: another app is in its place.
quit=''    # set once the running app was told to quit

stop() {
  trap '' INT
  printf '\nSTOPPED: %s\n' "$*" >&2
  if [ "$done_to" = aside ] && [ ! -e "$app" ]; then
    if mv "$ASIDE" "$app"; then
      done_to=''
    else
      say "The app is not at $app. It is at $ASIDE: move it back by hand." >&2
      exit 1
    fi
  fi
  case $done_to in
    new)
      say "The app was replaced." >&2
      [ ! -e "$PREVIOUS" ] || say "To go back: scripts/hupo-menubar-install.sh --back" >&2
      ;;
    back) say "The app from before is in place again." >&2 ;;
    *)
      say "Nothing was replaced." >&2
      [ -z "$quit" ] || say "The app may be closed. To open it: open '$app'" >&2
      ;;
  esac
  exit 1
}

check_tools() {
  step "Tools"
  local tool version
  local path_fix='Run: export PATH="/opt/homebrew/opt/node@24/bin:$HOME/.cargo/bin:$PATH"'
  command -v node > /dev/null || stop "node is not on PATH. $path_fix"
  version=$(node -v) || stop "node did not run. $path_fix"
  [[ $version == v24.* ]] || stop "node is $version, not Node 24. $path_fix"
  command -v npm > /dev/null || stop "npm is not on PATH. $path_fix"
  command -v cargo > /dev/null || stop "cargo is not on PATH. $path_fix (without Rust, install it from https://rustup.rs)"
  for tool in git codesign security; do
    command -v "$tool" > /dev/null || stop "$tool is not installed. Run: xcode-select --install"
  done
  say "Node $version, cargo"
}

check_identity() {
  step "Signing identity"
  local found
  found=$(security find-identity -v -p codesigning) || stop "the keychain could not be read. Unlock the login keychain."
  [[ $found == *"\"$IDENTITY\""* ]] ||
    stop "the keychain has no valid '$IDENTITY' identity. Run: bash menubar/scripts/make-signing-cert.sh"
  say "$IDENTITY"
}

check_clone() {
  step "Clone"
  local branch changes
  branch=$(git symbolic-ref --quiet --short HEAD) || branch='no branch'
  [ "$branch" = hupo ] || stop "the clone is on $branch, not hupo. Run: git switch hupo && git pull"
  changes=$(git status --porcelain) || stop "git could not read the clone."
  [ -z "$changes" ] || stop "the clone is not clean. Commit or remove these, then run again:
$changes"
  say "hupo at $(git log -1 --format='%h, %cs')"
}

# Sets app: the path that open at login names, else the one in /Applications.
find_app() {
  step "Installed app"
  if [ -f "$LOGIN" ]; then
    app=$(sed -n 's:.*<string>\(/.*\.app\)</string>.*:\1:p' "$LOGIN" |
      sed -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&quot;/"/g' -e "s/&apos;/'/g" -e 's/&amp;/\&/g')
    [[ $app == /*.app && $app != *$'\n'* ]] ||
      stop "$LOGIN does not name one app. Turn open at login off and on in the app's Settings."
  else
    app=$APPS/Hupomnemata.app
    if [ ! -e "$app" ] && [ -e "$HOME/Applications/Hupomnemata.app" ]; then
      stop "the app is in ~/Applications, but open at login is off. Turn it on in the app's Settings, then run again."
    fi
  fi
  case $app in
    */src-tauri/target/*) stop "open at login names a test build, $app. Turn it on again from the app you use." ;;
  esac
  if [ -e "$app" ]; then
    [ -f "$app/Contents/MacOS/$EXE" ] || stop "$app is not the menu bar app."
    say "$app"
  elif [ -f "$LOGIN" ]; then
    stop "open at login names $app, which is not there. If an install was cut off, run with --back."
  else
    say "$app (nothing is there yet)"
  fi
}

# The process ids of the app at app. A copy that runs from anywhere else stops the run.
running_pids() {
  local list pid path
  list=$(ps -axww -o pid=,comm=) || stop "the running programs could not be read."
  pids=''
  while read -r pid path; do
    case $path in
      "$app/Contents/MacOS/$EXE") pids="$pids $pid" ;;
      "$EXE" | */"$EXE") stop "another copy of the app is running, from $path. Quit it, then run again." ;;
    esac
  done <<< "$list"
}

build() {
  step "Build"
  local built=$PWD/menubar/src-tauri/target/release/bundle/macos/Hupomnemata.app
  unset CARGO_TARGET_DIR
  # Without this, a build that writes somewhere else would leave an older bundle to install.
  rm -rf "$built"
  say "If it sits at 'Signing with identity', macOS is showing a dialog: choose Always Allow."
  (cd menubar && npm ci --no-audit --no-fund && npm run build) || stop "the build failed."
  [ -d "$built" ] || stop "the build made no app at $built."
  codesign --verify --deep --strict "$built" || stop "the new app's signature is not good."
  say "Built and verified"
  BUILT=$built
}

# Quits the app if it runs, waits, and makes sure it is gone.
quit_app() {
  step "Quit"
  local pid
  running_pids
  if [ -z "$pids" ]; then
    say "it is not running"
    return
  fi
  quit=1
  for pid in $pids; do
    env kill "$pid" || stop "the app could not be told to quit."
  done
  # The wait also lets the web view finish writing what the app keeps.
  sleep 5
  running_pids
  [ -z "$pids" ] || stop "the app is still running. Quit it from its menu, then run again."
  say "quit"
}

start_app() {
  step "Start"
  local tries=0
  open "$app" || stop "the app did not open."
  while :; do
    sleep 1
    running_pids
    [ -z "$pids" ] || break
    tries=$((tries + 1))
    [ "$tries" -lt 10 ] || stop "the app did not start."
  done
  say "running"
}

install_app() {
  check_tools
  check_identity
  check_clone
  find_app
  running_pids # before the build, which takes minutes
  build
  if [ -n "$dry" ]; then
    printf '\nDry run: it would replace %s. Nothing was replaced.\n' "$app"
    return
  fi

  { mkdir -p "$KEEP" "$(dirname "$app")" && rm -rf "$INCOMING" "$ASIDE" && cp -Rp "$BUILT" "$INCOMING"; } ||
    stop "the new app could not be copied."
  quit_app

  step "Replace"
  local had=''
  trap '' INT # two renames: an interrupt between them would leave the outcome unclear
  if [ -e "$app" ]; then
    had=1
    done_to=aside
    mv "$app" "$ASIDE" || stop "the installed app could not be moved aside."
  fi
  mv "$INCOMING" "$app" || stop "the new app could not be put in place."
  done_to=new
  if [ -n "$had" ]; then
    # Only now, with the new app in place, does the older way back go.
    { rm -rf "$PREVIOUS" && mv "$ASIDE" "$PREVIOUS" && printf '%s\n' "$app" > "$KEEP/path"; } ||
      stop "the old app could not be kept. It may be at $ASIDE."
    say "$app (the old one is kept in $KEEP)"
  else
    say "$app (there was no app before)"
  fi
  trap 'stop "interrupted."' INT
  start_app
  printf '\nInstalled. If the new app misbehaves: scripts/hupo-menubar-install.sh --back\n'
}

# Needs no build tools and no clean clone: it has to work when something is wrong.
back() {
  step "Way back"
  [ -d "$PREVIOUS" ] || stop "no earlier app is kept in $KEEP."
  app=$(cat "$KEEP/path" 2> /dev/null) || stop "$KEEP/path is missing."
  [[ $app == /*.app ]] || stop "$KEEP/path is not as expected."
  codesign --verify --deep --strict "$PREVIOUS" || stop "the kept app's signature is not good."
  say "$app"
  quit_app

  step "Replace"
  trap '' INT
  rm -rf "$ASIDE" || stop "$ASIDE could not be removed."
  if [ -e "$app" ]; then
    done_to=aside
    mv "$app" "$ASIDE" || stop "the installed app could not be moved aside."
  fi
  mv "$PREVIOUS" "$app" || stop "the kept app could not be put back."
  done_to=back
  rm -rf "$ASIDE" || stop "$ASIDE could not be removed."
  say "the app from before the last install"
  trap 'stop "interrupted."' INT
  start_app
}

main() {
  dry=''
  local mode=install_app
  case ${1-} in
    '') ;;
    --dry-run) dry=1 ;;
    --back) mode=back ;;
    -h | --help) usage && return ;;
    *) usage >&2 && exit 2 ;;
  esac
  [ $# -le 1 ] || { usage >&2 && exit 2; }
  cd "$(dirname "$0")/.."
  trap 'stop "interrupted."' INT
  "$mode"
}

# On one line with exit, so that a pull that replaces this file cannot change this run.
main "$@"; exit
