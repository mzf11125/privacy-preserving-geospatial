#!/usr/bin/env bash
# Deploy with forge script to a fresh anvil (no size override) and send real transactions: good proof, bad proof at several gas limits.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; O=$HERE/out; R=${RPC:-http://127.0.0.1:8549}
KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
cd "$HERE/work/c1"
PI_HEX=0x$(cat $O/chain/C00.pi) forge script script/DeployZk.s.sol --rpc-url $R --broadcast --private-key $KEY 2>&1 | grep -E "VERIFIER|WALLET" > $O/deploy.txt
cat $O/deploy.txt
V=$(grep VERIFIER $O/deploy.txt | awk '{print $2}'); W=$(grep WALLET $O/deploy.txt | awk '{print $2}')
echo "verifier runtime bytes $(( ($(cast code $V --rpc-url $R | wc -c) - 3) / 2 )) wallet runtime bytes $(( ($(cast code $W --rpc-url $R | wc -c) - 3) / 2 ))"
PROOF=0x$(cat $O/chain/C00.proof)
PI="[$(python3 -c "h=open('$O/chain/C00.pi').read(); print(','.join('0x'+h[i*64:(i+1)*64] for i in range(4)))")]"
EXP=$(( $(date +%s) + 3000 ))
SIG='settleWithProof((bytes32,address,uint256,bytes32),(bytes32,uint64),bytes,bytes32[])'
ST="($(cast keccak escrow-1),0x000000000000000000000000000000000000bEEF,400000000000000000,0x0000000000000000000000000000000000000000000000000000000000000000)"
VL="($(cast keccak EUDR-ID-HONESTY-1.0.0),$EXP)"
LAST=${PROOF: -2}; BAD=${PROOF:0:$((${#PROOF}-2))}$(printf %02x $(( 0x$LAST ^ 1 )))
snd(){ cast send $W "$SIG" "$ST" "$VL" $1 "$PI" --gas-limit $2 --private-key $KEY --rpc-url $R --json 2>&1 | python3 -c "
import sys,json
t=sys.stdin.read()
try:
    j=json.loads(t); print('$3 | tx gas limit $2 | status',j['status'],'| gasUsed',int(j['gasUsed'],16))
except Exception: print('$3 | tx gas limit $2 | ERR', t[:200])"; }
echo "eth_estimateGas (good proof): $(cast estimate $W "$SIG" "$ST" "$VL" $PROOF "$PI" --from 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 --rpc-url $R)"
for GL in 3000000 5000000 16777216 30000000; do snd $BAD $GL bad-last-byte; done
snd $PROOF 4000000 good-proof
