#!/usr/bin/env bash
# Negative control: same project but without the per-file profile. The verifier should be over EIP-170 and fail to deploy on a fresh anvil.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; O=$HERE/out; R=http://127.0.0.1:8549
KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
W=$HERE/work/c3; rm -rf "$W"; mkdir -p "$W/script"; P=$HERE/../..
cp -r $P/contracts/src $W/src; cp $P/contracts/remappings.txt $W/; ln -s $P/contracts/lib $W/lib
grep -v -E "additional_compiler_profiles|compilation_restrictions" $P/contracts/foundry.toml > $W/foundry.toml
cp $HERE/deploy/DeployZk.s.sol $W/script/
cd $W && forge build --sizes 2>&1 | grep -E "^\| HonkVerifier"
PI_HEX=0x$(cat $O/chain/C00.pi) forge script script/DeployZk.s.sol --rpc-url $R --broadcast --private-key $KEY 2>&1 | grep -iE "size|exceed|halt|fail|error:|VERIFIER" | head -5
