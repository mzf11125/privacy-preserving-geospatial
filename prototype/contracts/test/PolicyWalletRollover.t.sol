// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PolicyWallet} from "../src/PolicyWallet.sol";
import {MockEntryPoint} from "../src/mocks/MockEntryPoint.sol";
import {HonkVerifier} from "../src/zk/HonkVerifier.sol";

/// Dataset epoch rollover on one wallet: epoch 2024 (GFC-2024-v1.12 tile root, old fixture in zk/fixtures/rollover-2024)
/// to epoch 2025 (GFC-2025-v1.13 tile root, current fixture in zk/fixtures). Both proofs are real UltraHonk proofs
/// made for a wallet at the address that the second create of the default test contract gives, so the wallet is
/// deployed second (after the entry point), like in PolicyWalletZk.t.sol.
contract PolicyWalletRolloverTest is Test {
    uint64 constant OLD_EPOCH = 2024;
    uint64 constant NEW_EPOCH = 2025;
    bytes32 constant ESCROW = keccak256("escrow-1");
    bytes32 constant RULESET = keccak256("EUDR-ID-HONESTY-1.0.0");
    address constant MILL = address(0xBEEF);
    address owner;
    PolicyWallet wallet;
    bytes oldProof;
    bytes newProof;
    bytes32[] oldPi;
    bytes32[] newPi;

    function _pi(string memory path) internal view returns (bytes32[] memory x) {
        bytes memory raw = vm.parseBytes(string.concat("0x", vm.readFile(path)));
        x = new bytes32[](5);
        for (uint256 i; i < 5; i++) {
            bytes32 w;
            assembly {
                w := mload(add(add(raw, 32), mul(i, 32)))
            }
            x[i] = w;
        }
    }

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        owner = vm.addr(0xB0B);
        oldPi = _pi("../zk/fixtures/rollover-2024/public_inputs.hex");
        newPi = _pi("../zk/fixtures/public_inputs.hex");
        oldProof = vm.parseBytes(string.concat("0x", vm.readFile("../zk/fixtures/rollover-2024/proof.hex")));
        newProof = vm.parseBytes(string.concat("0x", vm.readFile("../zk/fixtures/proof.hex")));
        require(uint256(oldPi[2]) == OLD_EPOCH && uint256(newPi[2]) == NEW_EPOCH, "fixture epochs");
        address[] memory payees = new address[](1);
        payees[0] = MILL;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = OLD_EPOCH;
        wallet = new PolicyWallet(
            address(new MockEntryPoint()), owner, address(0x0AC1E), payees, epochs,
            PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days})
        );
        HonkVerifier verifier = new HonkVerifier();
        vm.startPrank(owner);
        wallet.setZkVerifier(address(verifier));
        wallet.setEpochRoot(OLD_EPOCH, oldPi[1]);
        wallet.registerPlot(oldPi[0], uint8(uint256(oldPi[3])));
        vm.stopPrank();
        wallet.escrow().fund{value: 10 ether}(ESCROW);
    }

    function _settle(bytes memory proof, bytes32[] memory x) internal {
        PolicyWallet.Settlement memory s = PolicyWallet.Settlement({escrowId: ESCROW, payee: MILL, amount: 4 ether, evidenceHash: bytes32(0)});
        PolicyWallet.VerdictLite memory v = PolicyWallet.VerdictLite({rulesetVersion: RULESET, expiry: uint64(block.timestamp + 1 hours)});
        vm.prank(owner);
        wallet.settleWithProof(s, v, proof, x);
    }

    function _rollover() internal {
        vm.startPrank(owner);
        wallet.enableEpoch(NEW_EPOCH);
        wallet.setEpochRoot(NEW_EPOCH, newPi[1]);
        wallet.supersedeEpoch(OLD_EPOCH);
        wallet.registerPlot(newPi[0], uint8(uint256(newPi[3])));
        vm.stopPrank();
    }

    function test_beforeRollover_oldProofAccepted() public {
        _settle(oldProof, oldPi);
        assertEq(MILL.balance, 4 ether);
    }

    function test_afterRollover_oldProofRefusedSuperseded() public {
        _rollover();
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, OLD_EPOCH));
        _settle(oldProof, oldPi);
        assertEq(MILL.balance, 0);
    }

    function test_afterRollover_oldRootUnderNewEpochRefusedWrongRoot() public {
        _rollover();
        bytes32[] memory relabelled = new bytes32[](5);
        for (uint256 i; i < 5; i++) relabelled[i] = oldPi[i];
        relabelled[2] = bytes32(uint256(NEW_EPOCH));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongRoot.selector, oldPi[1], newPi[1]));
        _settle(oldProof, relabelled);
    }

    function test_afterRollover_newProofAccepted() public {
        _rollover();
        _settle(newProof, newPi);
        assertEq(MILL.balance, 4 ether);
        assertTrue(wallet.epochValid(NEW_EPOCH));
        assertFalse(wallet.epochValid(OLD_EPOCH));
    }
}
