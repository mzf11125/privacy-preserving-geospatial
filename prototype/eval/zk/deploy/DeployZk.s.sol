// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import {Script, console} from "forge-std/Script.sol";
import {PolicyWallet} from "../src/PolicyWallet.sol";
import {MockEntryPoint} from "../src/mocks/MockEntryPoint.sol";
import {HonkVerifier} from "../src/zk/HonkVerifier.sol";

/// ZK-EVAL deployment script: HonkVerifier (library auto linked), wallet, root, plot, funded escrow.
contract DeployZk is Script {
    function run() external {
        bytes memory raw = vm.envBytes("PI_HEX");
        bytes32[4] memory pi;
        for (uint256 i; i < 4; i++) { bytes32 w; assembly { w := mload(add(add(raw, 32), mul(i, 32))) } pi[i] = w; }
        address[] memory payees = new address[](1); payees[0] = address(0xBEEF);
        uint64[] memory epochs = new uint64[](1); epochs[0] = uint64(uint256(pi[2]));
        vm.startBroadcast();
        HonkVerifier v = new HonkVerifier();
        PolicyWallet w = new PolicyWallet(address(new MockEntryPoint()), msg.sender, address(0x0AC1E), payees, epochs,
            PolicyWallet.Params({rulesetVersion: keccak256("EUDR-ID-HONESTY-1.0.0"), maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days}));
        w.setZkVerifier(address(v));
        w.setEpochRoot(uint64(uint256(pi[2])), pi[1]);
        w.registerPlot(pi[0], uint32(uint256(pi[3])));
        w.escrow().fund{value: 1 ether}(keccak256("escrow-1"));
        vm.stopBroadcast();
        console.log("VERIFIER", address(v));
        console.log("WALLET", address(w));
    }
}
