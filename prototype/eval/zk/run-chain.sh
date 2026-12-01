#!/usr/bin/env bash
# Build a copy of the real contracts (foundry.toml verbatim apart from fs_permissions) and run the ZK-EVAL forge tests.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; PROTO="$HERE/../.."
W="$HERE/work/c2"; rm -rf "$W"; mkdir -p "$W/test"
cp -r "$PROTO/contracts/src" "$W/src"; cp "$PROTO/contracts/remappings.txt" "$W/"; ln -s "$PROTO/contracts/lib" "$W/lib"
sed 's#^fs_permissions.*#fs_permissions = [{ access = "read-write", path = "../../out" }, { access = "read", path = "../../../../zk/fixtures" }]#' "$PROTO/contracts/foundry.toml" > "$W/foundry.toml"
cp "$HERE"/forge/*.t.sol "$W/test/"
rm -f "$HERE/out/proof-attacks.jsonl"; touch "$HERE/out/proof-attacks.jsonl"
cd "$W" && forge test "$@"
