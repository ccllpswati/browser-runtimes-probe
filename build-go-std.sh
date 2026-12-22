#!/usr/bin/env bash
# Builds the whole standard library for the browser, for go-packages.mjs, with each package's size and what it needs.
set -euo pipefail
cd "$(dirname "$0")"
out=$PWD/${PROBE_WORK:-work}/gostd
mkdir -p "$out/pkg"
export GOOS=js GOARCH=wasm GOFLAGS="-p=${JOBS:-4} -trimpath"
list=$(go list -export -f '{{if .Export}}{{.ImportPath}}|{{.Export}}|{{join .Deps " "}}{{end}}' std)
while IFS='|' read -r name file deps; do
  mkdir -p "$out/pkg/$(dirname "$name")"
  cp "$file" "$out/pkg/$name.a"
  echo "$name|$(wc -c <"$file" | tr -d " ")|$(gzip -9c "$file" | wc -c)|$deps"
done <<<"$list" >"$out/sizes.txt"
wc -l <"$out/sizes.txt"
