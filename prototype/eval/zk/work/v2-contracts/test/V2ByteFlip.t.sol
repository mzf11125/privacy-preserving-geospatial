// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {HonkVerifier} from "../src/zk/HonkVerifier.sol";

contract V2ByteFlipTest is Test {
    HonkVerifier verifier;
    bytes proof;
    bytes32[] pi;

    function setUp() public {
        verifier = new HonkVerifier();
        proof = vm.parseBytes(string.concat("0x", vm.readFile("fixtures/proof.hex")));
        bytes memory raw = vm.parseBytes(string.concat("0x", vm.readFile("fixtures/public_inputs.hex")));
        for (uint256 i; i < 5; i++) {
            bytes32 w;
            assembly {
                w := mload(add(add(raw, 32), mul(i, 32)))
            }
            pi.push(w);
        }
    }

    function _copy(bytes memory b) internal pure returns (bytes memory out) {
        out = new bytes(b.length);
        for (uint256 i; i < b.length; i++) out[i] = b[i];
    }

    function test_tailByteFlips() public view {
        uint256 n = proof.length;
        uint256 accepted;
        uint256 tried;
        uint256 burn;
        uint256 firstBurn = type(uint256).max;
        uint256 lastBurn;
        for (uint256 pos; pos < n; pos++) {
            if (!(pos < 64 || pos >= n - 160 || pos % 61 == 0)) continue;
            bytes memory bad = _copy(proof);
            bad[pos] = bytes1(uint8(bad[pos]) ^ 0x01);
            uint256 g0 = gasleft();
            bool ok = false;
            try verifier.verify{gas: 5_000_000}(bad, pi) returns (bool v) {
                ok = v;
            } catch {}
            uint256 g = g0 - gasleft();
            tried++;
            if (ok) accepted++;
            if (g > 4_900_000) {
                burn++;
                if (pos < firstBurn) firstBurn = pos;
                lastBurn = pos;
            }
        }
        console2.log("proofBytes:", n);
        console2.log("tried:", tried);
        console2.log("accepted:", accepted);
        console2.log("burnOver4_9M:", burn);
        console2.log("firstBurn:", firstBurn);
        console2.log("lastBurn:", lastBurn);
    }
}
