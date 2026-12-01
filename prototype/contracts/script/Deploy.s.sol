// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {PlotRegistry} from "../src/PlotRegistry.sol";
import {AttestationLedger} from "../src/AttestationLedger.sol";

/// Local / anvil use. On Sepolia `forge script --broadcast` runs out of gas (see DEPLOYMENTS.md);
/// deploy with `cast send --gas-limit 14000000 ... --create` instead (see README).
/// ATTESTOR env var overrides the default attestor address.
contract Deploy is Script {
    address constant DEFAULT_ATTESTOR = 0xfEd3bf3Dca2D30047F6d8FADBD6b0F80918553dF;

    function run() external {
        address attestor = vm.envOr("ATTESTOR", DEFAULT_ATTESTOR);

        vm.startBroadcast();
        PlotRegistry registry = new PlotRegistry(attestor);
        AttestationLedger ledger = new AttestationLedger(address(registry));
        vm.stopBroadcast();

        console.log("Attestor:", attestor);
        console.log("PlotRegistry deployed at:", address(registry));
        console.log("AttestationLedger deployed at:", address(ledger));
    }
}
