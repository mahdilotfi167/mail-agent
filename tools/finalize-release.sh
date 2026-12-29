#!/usr/bin/env bash
set -euo pipefail

releases="repos/$GITHUB_REPOSITORY/releases"
repo="repos/$GITHUB_REPOSITORY"
candidate="$releases/$RELEASE_ID"
notes=$(gh api "$candidate")
jq -e --arg sha "$GITHUB_SHA" '.draft and .target_commitish == $sha' <<< "$notes" >/dev/null

gh api --paginate --slurp "$candidate/assets" | jq 'add' > assets.json
prefix="MailAgent_${VERSION}_${GITHUB_SHA:0:12}_"
installers=(
  "${prefix}linux-x86_64.deb"
  "${prefix}linux-x86_64.AppImage"
  "${prefix}windows-x86_64-setup.exe"
  "${prefix}macos-arm64.dmg"
  "${prefix}macos-x86_64.dmg"
)
rm -f SHA256SUMS.txt
for name in "${installers[@]}"; do
  jq -er --arg name "$name" '
    [.[] | select(.name == $name and .state == "uploaded" and .size > 0 and (.digest | test("^sha256:[a-f0-9]{64}$")))]
    | if length == 1 then .[0] | (.digest[7:] + "  " + .name) else error("Missing or invalid installer: " + $name) end
  ' assets.json >> SHA256SUMS.txt
done

upload() {
  local id=$1 path=$2 name="${2##*/}" digest
  digest=$(sha256sum "$path")
  local asset
  asset=$(gh api --paginate "$releases/$id/assets" --jq ".[] | select(.name == \"$name\") | [.id, .digest, .state] | @tsv")
  if [[ -n "$asset" ]]; then
    local old_id old_digest old_state
    IFS=$'\t' read -r old_id old_digest old_state <<< "$asset"
    if [[ "$old_digest" == "sha256:${digest%% *}" && "$old_state" == uploaded ]]; then return; fi
    gh api -X DELETE "$releases/assets/$old_id"
  fi
  curl --fail-with-body --silent --show-error -H "Authorization: Bearer $GH_TOKEN" \
    -H 'Content-Type: application/octet-stream' --data-binary "@$path" \
    "https://uploads.github.com/$releases/$id/assets?name=$name" |
    jq -e --arg digest "sha256:${digest%% *}" '.digest == $digest' >/dev/null
}

upload "$RELEASE_ID" SHA256SUMS.txt
if [[ "$TAGGED" == true || "$PUBLISH" != true ]]; then
  jq -r '"Verified draft: " + .html_url' <<< "$notes" >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

test "$GITHUB_REF" = refs/heads/master
if [[ "$(gh api "$repo/git/ref/heads/master" --jq .object.sha)" != "$GITHUB_SHA" ]]; then
  echo 'Master advanced during the build. Keeping this candidate as a draft.' >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

tag=master-latest
title="Mail Agent $tag (${GITHUB_SHA:0:12})"
rolling=$(gh api --paginate "$releases" --jq '.[] | select(.tag_name == "master-latest") | .id')
{
  printf '**Unstable pre-release** built from `master` on %s.\n\n' "$(date -u +%F)"
  jq -r '.body' <<< "$notes"
} > rolling-notes.md
if [[ -z "$rolling" ]]; then
  gh api -X PATCH "$candidate" -f tag_name="$tag" -f target_commitish="$GITHUB_SHA" \
    -f name="$title" -F body=@rolling-notes.md -F prerelease=true -F draft=false \
    --jq .html_url >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

# Keep the previous download set available until its replacement has been uploaded.
test "$(gh api "$releases/$rolling" --jq '.prerelease and (.draft | not)')" = true
mkdir -p preview-assets
for name in "${installers[@]}"; do
  id=$(jq -er --arg name "$name" '.[] | select(.name == $name) | .id' assets.json)
  gh api -H 'Accept: application/octet-stream' "$releases/assets/$id" > "preview-assets/$name"
done
cp SHA256SUMS.txt preview-assets/
(cd preview-assets && sha256sum --strict -c SHA256SUMS.txt)
for name in "${installers[@]}"; do upload "$rolling" "preview-assets/$name"; done
upload "$rolling" SHA256SUMS.txt
gh api -X PATCH "$repo/git/refs/tags/$tag" -f sha="$GITHUB_SHA" -F force=true --jq .ref >/dev/null
gh api -X PATCH "$releases/$rolling" -f target_commitish="$GITHUB_SHA" \
  -f name="$title" -F body=@rolling-notes.md --jq .html_url >> "$GITHUB_STEP_SUMMARY"

gh api --paginate "$releases/$rolling/assets" --jq '.[] | [.id, .name] | @tsv' |
  while IFS=$'\t' read -r id name; do
    case "$name" in
      "$prefix"*|SHA256SUMS.txt) ;;
      MailAgent_*) gh api -X DELETE "$releases/assets/$id" ;;
    esac
  done
gh api -X DELETE "$candidate"
