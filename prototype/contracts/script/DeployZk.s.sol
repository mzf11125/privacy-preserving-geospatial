// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {PolicyWallet} from "../src/PolicyWallet.sol";
import {MockEntryPoint} from "../src/mocks/MockEntryPoint.sol";
import {HonkVerifier} from "../src/zk/HonkVerifier.sol";

/// Deploys HonkVerifier (with ZKTranscriptLib linked via foundry.toml runs=1 profile),
/// PolicyWallet, epoch root, registered plot commitment, and funded escrow.
contract DeployZk is Script {
    function run() external {
        bytes memory raw = vm.envBytes("PI_HEX");
        require(raw.length == 5 * 32, "PI_HEX must be 5*32 bytes");
        bytes32[5] memory pi;
        for (uint256 i; i < 5; i++) {
            bytes32 w;
            assembly {
                w := mload(add(add(raw, 32), mul(i, 32)))
            }
            pi[i] = w;
        }
        address[] memory payees = new address[](1);
        payees[0] = address(0xBEEF);
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = uint64(uint256(pi[2]));
        vm.startBroadcast();
        HonkVerifier v = new HonkVerifier();
        PolicyWallet w = new PolicyWallet(
            address(new MockEntryPoint()),
            msg.sender,
            address(0x0AC1E),
            payees,
            epochs,
            PolicyWallet.Params({
                rulesetVersion: keccak256("EUDR-ID-HONESTY-1.0.0"),
                maxValidity: 1 days,
                rotationDelay: 2 days,
                refundDelay: 30 days
            })
        );
        w.setZkVerifier(address(v));
        w.setEpochRoot(uint64(uint256(pi[2])), pi[1]);
        uint256 areaClassRaw = uint256(pi[3]);
        require(areaClassRaw <= 3, "PI_HEX[3] areaClass > 3");
        w.registerPlot(pi[0], uint8(areaClassRaw));
        // Testnet budgets: override with ZK_ESCROW_WEI (wei). Local default stays 1 ether.
        w.escrow().fund{value: vm.envOr("ZK_ESCROW_WEI", uint256(1 ether))}(keccak256("escrow-1"));
        vm.stopBroadcast();
        console.log("VERIFIER", address(v));
        console.log("WALLET", address(w));
    }
}
