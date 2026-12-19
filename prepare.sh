#!/usr/bin/env bash
# Downloads unkernel and its system images, and checks them against the hashes of their GitHub release.
set -euo pipefail
cd "$(dirname "$0")"
work=${PROBE_WORK:-work} release=https://github.com/pithings/unkernel/releases/download/v0.3.0-261211-8c60aa6
mkdir -p "$work/unkernel" "$work/images"
for f in alpine.erofs debian.erofs unkernel.tgz; do curl -fsSL --retry 3 -o "$work/images/$f" "$release/$f"; done
(cd "$work/images" && shasum -a 256 -c <<'S'
562fe5903b78ff621cb06ba89c16a07a62eb951fbbad3a2873975a09541c28bc  alpine.erofs
15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78  debian.erofs
8171889657a74a951d824f1bc9ab8b0347b3f124aa313a3cf4f6acd64ec75a74  unkernel.tgz
S
)
tar xzf "$work/images/unkernel.tgz" -C "$work/unkernel"
