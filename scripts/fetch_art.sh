#!/usr/bin/env bash
# usage: echo "name url" lines | scripts/fetch_art.sh   — downloads into art/raw and logs job ids
cd "$(dirname "$0")/../art/raw"
while read -r name url; do
  [ -z "$name" ] && continue
  curl -s -o "$name.png" "$url" && job=$(basename "$url" .png | sed 's/^hf_[0-9]*_[0-9]*_//') && echo -e "$name\t$job" >> ../jobs.tsv && echo "ok $name"
done
