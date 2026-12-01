// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

import {Test, console2} from "forge-std/Test.sol";
import {EntryPoint} from "@aa/core/EntryPoint.sol";
import {PackedUserOperation as AAOp} from "@aa/interfaces/PackedUserOperation.sol";
import {PolicyWallet} from "@gt/PolicyWallet.sol";
import {EUDRVerdictVerifier} from "@gt/EUDRVerdictVerifier.sol";

/// Measures PolicyWallet.settle through the REAL eth-infinitism v0.7.0 EntryPoint (vendored read-only in eval/vendor/aa),
/// compared with the MockEntryPoint figure and a direct owner call. Local EVM (cancun), not a live network.
contract RealEntryPointTest is Test {
    uint256 oracleKey = 0xA11CE;
    uint256 ownerKey = 0xB0B;
    address owner;
    address oracle;
    address mill = address(0xBEEF);
    address bundler = address(0xB00D);
    bytes32 constant ESCROW = keccak256("escrow-1");
    bytes32 constant EVIDENCE = keccak256("evidence");
    EntryPoint ep;
    PolicyWallet wallet;

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        vm.txGasPrice(1 gwei);
        owner = vm.addr(ownerKey);
        oracle = vm.addr(oracleKey);
        ep = new EntryPoint();
        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = 1;
        wallet = new PolicyWallet(address(ep), owner, oracle, payees, epochs, PolicyWallet.Params({rulesetVersion: keccak256("EUDR-ID-HONESTY-1.0.0"), maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days}));
        wallet.escrow().fund{value: 10 ether}(ESCROW);
        vm.deal(bundler, 10 ether);
    }

    function _mk(uint256 amount) internal view returns (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) {
        s = PolicyWallet.Settlement({escrowId: ESCROW, payee: mill, amount: amount, evidenceHash: EVIDENCE});
        v = EUDRVerdictVerifier.EUDRComplianceVerdict({
            payloadHash: wallet.payloadHashOf(EVIDENCE, ESCROW, mill, amount),
            verdict: EUDRVerdictVerifier.Verdict.Pass,
            rulesetVersion: keccak256("EUDR-ID-HONESTY-1.0.0"),
            datasetEpoch: 1,
            expiry: uint64(block.timestamp + 1 hours)
        });
        (uint8 vv, bytes32 r, bytes32 ss) = vm.sign(oracleKey, wallet.verdictDigest(v));
        sig = abi.encodePacked(r, ss, vv);
    }

    function _op(bytes memory callData) internal view returns (AAOp memory op) {
        op.sender = address(wallet);
        op.nonce = ep.getNonce(address(wallet), 0);
        op.callData = callData;
        op.accountGasLimits = bytes32((uint256(300_000) << 128) | uint256(300_000)); // verification | call
        op.preVerificationGas = 60_000;
        op.gasFees = bytes32((uint256(1 gwei) << 128) | uint256(1 gwei));
        bytes32 h = ep.getUserOpHash(op);
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(ownerKey, keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h)));
        op.signature = abi.encodePacked(r, s, vv);
    }

    function _calldataGas(bytes memory data) internal pure returns (uint256 g) {
        for (uint256 i; i < data.length; i++) g += data[i] == 0 ? 4 : 16;
    }

    function _run(bool prefundByDeposit) internal returns (uint256 inner, uint256 txTotalEstimate, uint256 calldataLen) {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _mk(2 ether);
        if (prefundByDeposit) ep.depositTo{value: 1 ether}(address(wallet));
        else vm.deal(address(wallet), 1 ether); // wallet pays missingAccountFunds from its balance in validateUserOp
        AAOp[] memory ops = new AAOp[](1);
        ops[0] = _op(abi.encodeCall(PolicyWallet.settle, (s, v, sig)));
        bytes memory cd = abi.encodeCall(ep.handleOps, (ops, payable(bundler)));
        vm.prank(bundler);
        uint256 g0 = gasleft();
        ep.handleOps(ops, payable(bundler));
        inner = g0 - gasleft();
        assertEq(mill.balance, 2 ether, "payment moved through the real EntryPoint");
        calldataLen = cd.length;
        txTotalEstimate = 21_000 + _calldataGas(cd) + inner;
    }

    function test_realEntryPoint_deposit() public {
        (uint256 inner, uint256 tx_, uint256 len) = _run(true);
        console2.log("REAL_EP deposit-prefunded handleOps inner gas :", inner);
        console2.log("REAL_EP estimated tx gas (21000+calldata+inner):", tx_);
        console2.log("REAL_EP calldata bytes                         :", len);
    }

    function test_realEntryPoint_prefundFromWallet() public {
        (uint256 inner, uint256 tx_, uint256 len) = _run(false);
        console2.log("REAL_EP wallet-prefunded handleOps inner gas   :", inner);
        console2.log("REAL_EP estimated tx gas (21000+calldata+inner):", tx_);
        console2.log("REAL_EP calldata bytes                         :", len);
    }

    /// FIX-B F2: with expiry carried in validationData, the REAL EntryPoint rejects an expired verdict (AA22),
    /// and validateUserOp itself read no clock.
    function test_realEntryPoint_expiredIsRejectedByEntryPoint() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _mk(2 ether);
        ep.depositTo{value: 1 ether}(address(wallet));
        AAOp[] memory ops = new AAOp[](1);
        ops[0] = _op(abi.encodeCall(PolicyWallet.settle, (s, v, sig)));
        vm.warp(uint256(v.expiry) + 1);
        vm.prank(bundler);
        vm.expectRevert(abi.encodeWithSignature("FailedOp(uint256,string)", 0, "AA22 expired or not due"));
        ep.handleOps(ops, payable(bundler));
        assertEq(mill.balance, 0);
    }

    function test_realEntryPoint_validWithinWindow() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _mk(2 ether);
        ep.depositTo{value: 1 ether}(address(wallet));
        AAOp[] memory ops = new AAOp[](1);
        ops[0] = _op(abi.encodeCall(PolicyWallet.settle, (s, v, sig)));
        vm.warp(uint256(v.expiry)); // boundary: validUntil is inclusive
        vm.prank(bundler);
        ep.handleOps(ops, payable(bundler));
        assertEq(mill.balance, 2 ether);
    }

    function test_directOwnerSettle() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _mk(2 ether);
        bytes memory cd = abi.encodeCall(PolicyWallet.settle, (s, v, sig));
        vm.prank(owner);
        uint256 g0 = gasleft();
        wallet.settle(s, v, sig);
        uint256 inner = g0 - gasleft();
        console2.log("DIRECT settle inner gas                        :", inner);
        console2.log("DIRECT estimated tx gas                        :", 21_000 + _calldataGas(cd) + inner);
    }

    function test_deploymentCost() public {
        uint256 g0 = gasleft();
        EntryPoint e2 = new EntryPoint();
        console2.log("EntryPoint v0.7 deploy (execution gas)         :", g0 - gasleft());
        console2.log("EntryPoint v0.7 runtime bytes                  :", address(e2).code.length);
    }
}
