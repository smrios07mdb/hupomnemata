#!/usr/bin/env bash
# Hupomnemata fork only (not upstream). Run once, on the Mac, from the clone:
#
#   hupo/make-watch-key.sh
#
# Makes the storage key for .github/workflows/hupo-watch.yml and saves it, with the
# endpoint and bucket, as four Actions secrets. The key sees one bucket and can only list
# file names (capability listFiles): it cannot download, write or delete.
#
# No value is printed, written to a file or put in a command's arguments: each one goes to
# curl and gh on standard input. So no `<<<` or heredocs here, which bash writes to disk.
set +x
set -euo pipefail

say() { printf '%s\n' "$*"; }
stop() {
  say "Stopped: $*" >&2
  exit 1
}

for tool in curl jq gh security git; do
  command -v "$tool" >/dev/null || stop "$tool is not installed."
done

cd "$(dirname "$0")/.."
repo=$(git remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#\.git$##')
# Fails before a key is made, not after.
gh secret list -R "$repo" >/dev/null || stop 'gh cannot read this repo'\''s secrets. Run: gh auth login'

# The bucket the backups go to, from the Keychain (HUPOMNEMATA.md, "Deploy").
bucket=$(security find-generic-password -a hupomnemata -s hupo-b2-bucket -w) || bucket=
[ -n "$bucket" ] || stop 'the Keychain item hupo-b2-bucket is missing or empty.'

say 'Backblaze → Application Keys → Master Application Key. Nothing you paste is shown.'
printf 'Master keyID: '
IFS=$' \t' read -rs master_id || master_id=
say
printf 'Master applicationKey: '
IFS=$' \t' read -rs master_key || master_key=
say
[ -n "$master_id" ] && [ -n "$master_key" ] || stop 'both are needed.'

# answer <what> <curl's reply with the status code on the last line>: the JSON, or stops
# with the status and Backblaze's error code.
answer() {
  local status=${2##*$'\n'} body=${2%$'\n'*} code
  if [ "$status" != 200 ]; then
    code=$(printf '%s' "$body" | jq -r '.code // empty' 2>/dev/null) || code=
    stop "Backblaze refused to $1: HTTP $status $code"
  fi
  printf '%s' "$body"
}

reply=$(printf 'user = "%s:%s"\n' "$master_id" "$master_key" |
  curl -sS -K - -w '\n%{http_code}' https://api.backblazeb2.com/b2api/v4/b2_authorize_account) ||
  stop 'Backblaze could not be reached.'
auth=$(answer 'sign in' "$reply")
unset master_key master_id

token=$(printf '%s' "$auth" | jq -er .authorizationToken)
account=$(printf '%s' "$auth" | jq -er .accountId)
api=$(printf '%s' "$auth" | jq -er .apiInfo.storageApi.apiUrl)
endpoint=$(printf '%s' "$auth" | jq -er .apiInfo.storageApi.s3ApiUrl)

# b2 <operation> <what>, with the request's JSON on standard input.
b2() {
  local reply
  reply=$(curl -sS -w '\n%{http_code}' -H @<(printf 'Authorization: %s\n' "$token") \
    --data-binary @- "$api/b2api/v4/$1") || stop 'Backblaze could not be reached.'
  answer "$2" "$reply"
}

found=$(printf '%s\n%s\n' "$account" "$bucket" |
  jq -Rn '{accountId: input, bucketName: input}' | b2 b2_list_buckets 'find the bucket')
bucket_id=$(printf '%s' "$found" | jq -er '.buckets[0].bucketId') ||
  stop 'this account has no bucket with the name in the Keychain.'

made=$(printf '%s\n%s\n' "$account" "$bucket_id" |
  jq -Rn '{accountId: input, bucketIds: [input], keyName: "hupo-watch", capabilities: ["listFiles"]}' |
  b2 b2_create_key 'make the key')
key_id=$(printf '%s' "$made" | jq -er .applicationKeyId)
key=$(printf '%s' "$made" | jq -er .applicationKey)

save() {
  printf '%s' "$2" | gh secret set "$1" -R "$repo" >/dev/null ||
    stop "could not save $1. Delete the key hupo-watch in Backblaze, then run this again."
  say "Saved $1."
}
save HUPO_WATCH_S3_ENDPOINT "$endpoint"
save HUPO_WATCH_S3_BUCKET "$bucket"
save HUPO_WATCH_S3_KEY_ID "$key_id"
save HUPO_WATCH_S3_KEY "$key"

say
say 'Done. Now try it once:'
say "  gh workflow run hupo-watch.yml -R $repo --ref hupo"
say "  gh run list -R $repo --workflow hupo-watch.yml -L 1"
