#!/usr/bin/env bash
# does via-IR still fail to compile the verifier? (CHAIN-REPORT claim)
HERE="$(cd "$(dirname "$0")" && pwd)"; W=$HERE/work/c4; rm -rf "$W"; mkdir -p "$W"; P=$HERE/../..
cp -r $P/contracts/src $W/src; cp $P/contracts/foundry.toml $P/contracts/remappings.txt $W/; ln -s $P/contracts/lib $W/lib
cd $W && FOUNDRY_VIA_IR=true timeout 900 forge build --contracts src/zk/HonkVerifier.sol 2>&1 | grep -E "Error|too deep|Compiler run" | head -3
