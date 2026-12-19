#!/usr/bin/env bash
# Builds what go-suite.mjs serves: Go's own compiler and linker for WebAssembly, and the packages programs may import.
set -euo pipefail
cd "$(dirname "$0")"
out=$PWD/${PROBE_WORK:-work}/goc
mkdir -p "$out/pkg"
export GOOS=js GOARCH=wasm GOFLAGS="-p=${JOBS:-4} -trimpath"
go build -ldflags="-s -w" -o "$out/compile.wasm" cmd/compile
go build -ldflags="-s -w" -o "$out/link.wasm" cmd/link
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$out/"
roots="bufio bytes cmp container/heap container/list container/ring context encoding/base64 encoding/binary encoding/csv
  encoding/hex encoding/json errors fmt hash/fnv io iter log maps math math/big math/bits math/cmplx math/rand math/rand/v2
  os reflect regexp runtime slices sort strconv strings sync sync/atomic text/tabwriter text/template time unicode
  unicode/utf16 unicode/utf8 unsafe"
# shellcheck disable=SC2086
go list -export -deps -f '{{if .Export}}{{.ImportPath}} {{.Export}}{{end}}' $roots | while read -r name file; do
  mkdir -p "$out/pkg/$(dirname "$name")"
  cp "$file" "$out/pkg/$name.a"
  echo "$name"
done >"$out/list.txt"
go version
wc -l <"$out/list.txt"
for f in compile.wasm link.wasm; do echo "$f $(wc -c <"$out/$f") gzip $(gzip -9c "$out/$f" | wc -c)"; done
echo "packages $(cat "$out"/pkg/*.a | wc -c) at the top level; all, as tar: $(tar cf - -C "$out" pkg | wc -c) gzip $(tar cf - -C "$out" pkg | gzip -9 | wc -c)"
