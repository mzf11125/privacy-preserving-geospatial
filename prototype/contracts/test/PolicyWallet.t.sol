// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PolicyWallet, PackedUserOperation} from "../src/PolicyWallet.sol";
import {EUDRVerdictVerifier} from "../src/EUDRVerdictVerifier.sol";
import {Escrow} from "../src/Escrow.sol";
import {MockEntryPoint} from "../src/mocks/MockEntryPoint.sol";

contract PolicyWalletTest is Test {
    uint256 oracleKey = 0xA11CE;
    uint256 ownerKey = 0xB0B;
    address oracle;
    address owner;
    address mill = address(0xBEEF);
    address attacker = address(0xBAD);
    bytes32 constant ESCROW = keccak256("escrow-1");
    bytes32 constant EVIDENCE = keccak256("evidence-bundle-1");
    bytes32 constant RULESET = keccak256("EUDR-ID-HONESTY-1.0.0");
    uint64 constant EPOCH = 1;

    PolicyWallet wallet;
    Escrow escrow;
    MockEntryPoint ep;

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        oracle = vm.addr(oracleKey);
        owner = vm.addr(ownerKey);
        ep = new MockEntryPoint();
        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = EPOCH;
        wallet = new PolicyWallet(address(ep), owner, oracle, payees, epochs);
        escrow = wallet.escrow();
        escrow.fund{value: 10 ether}(ESCROW);
    }

    function _settlement(address payee) internal pure returns (PolicyWallet.Settlement memory) {
        return PolicyWallet.Settlement({escrowId: ESCROW, payee: payee, amount: 4 ether, evidenceHash: EVIDENCE});
    }

    function _verdict(PolicyWallet.Settlement memory s, EUDRVerdictVerifier.Verdict vd, uint64 epoch, uint64 expiry)
        internal
        view
        returns (EUDRVerdictVerifier.EUDRComplianceVerdict memory)
    {
        return EUDRVerdictVerifier.EUDRComplianceVerdict({
            payloadHash: wallet.payloadHashOf(s.evidenceHash, s.escrowId, s.payee, s.amount),
            verdict: vd,
            rulesetVersion: RULESET,
            datasetEpoch: epoch,
            expiry: expiry
        });
    }

    function _sign(EUDRVerdictVerifier.EUDRComplianceVerdict memory v, uint256 key) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 ss) = vm.sign(key, wallet.verdictDigest(v));
        return abi.encodePacked(r, ss, vv);
    }

    function _good() internal view returns (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) {
        s = _settlement(mill);
        v = _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, uint64(block.timestamp + 1 hours));
        sig = _sign(v, oracleKey);
    }

    function test_settlesDirectly() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.prank(owner);
        wallet.settle(s, v, sig);
        assertEq(mill.balance, 4 ether);
        assertEq(escrow.balanceOf(ESCROW), 6 ether);
        assertTrue(wallet.consumed(v.payloadHash));
    }

    function test_revert_stale() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.warp(v.expiry + 1);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.StaleAttestation.selector, v.expiry, block.timestamp));
        wallet.settle(s, v, sig);
    }

    function test_expiryBoundaryIsInclusive() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.warp(v.expiry);
        vm.prank(owner);
        wallet.settle(s, v, sig);
    }

    function test_revert_wrongEpoch() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v =
            _verdict(s, EUDRVerdictVerifier.Verdict.Pass, 2, uint64(block.timestamp + 1 hours));
        bytes memory sig = _sign(v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, uint64(2)));
        wallet.settle(s, v, sig);
    }

    function test_revert_epochSupersededAfterSigning() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.prank(owner);
        wallet.setEpochValid(EPOCH, false);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, EPOCH));
        wallet.settle(s, v, sig);
    }

    function test_revert_wrongPayee_evenWithValidSignatureForThatPayee() public {
        PolicyWallet.Settlement memory s = _settlement(attacker);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v =
            _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, uint64(block.timestamp + 1 hours));
        bytes memory sig = _sign(v, oracleKey); // oracle fooled into signing: whitelist still holds
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnauthorizedPayee.selector, attacker));
        wallet.settle(s, v, sig);
    }

    function test_revert_payloadRewrittenAfterSigning() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        s.amount = 9 ether;
        bytes32 expected = wallet.payloadHashOf(s.evidenceHash, s.escrowId, s.payee, s.amount);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.PayloadHashMismatch.selector, expected, v.payloadHash));
        wallet.settle(s, v, sig);
    }

    function test_revert_replay() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.startPrank(owner);
        wallet.settle(s, v, sig);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.AttestationReplay.selector, v.payloadHash));
        wallet.settle(s, v, sig);
        vm.stopPrank();
    }

    function test_revert_badSignature_wrongKey() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v,) = _good();
        bytes memory sig = _sign(v, 0xDEAD);
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, sig);
    }

    function test_revert_badSignature_missing() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v,) = _good();
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, "");
    }

    function test_revert_badSignature_fieldTamperedAfterSigning() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        v.expiry += 1 days; // extending expiry invalidates the signature
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, sig);
    }

    function test_revert_wrongChainId() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.chainId(1); // signature was made for chain 11155111; the domain separator differs on chain 1
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, sig);
    }

    function test_revert_signatureForOtherWallet() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = EPOCH;
        PolicyWallet other = new PolicyWallet(address(ep), owner, oracle, payees, epochs);
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        other.settle(s, v, sig);
    }

    function test_revert_verdictNotPass() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v =
            _verdict(s, EUDRVerdictVerifier.Verdict.Fail, EPOCH, uint64(block.timestamp + 1 hours));
        bytes memory sig = _sign(v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.VerdictNotPass.selector, uint8(2)));
        wallet.settle(s, v, sig);
    }

    function test_revert_unauthorizedCaller() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwnerOrEntryPoint.selector, attacker));
        wallet.settle(s, v, sig);
    }

    function test_revert_setEpochNotOwner() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwnerOrEntryPoint.selector, attacker));
        wallet.setEpochValid(5, true);
    }

    function test_escrowOnlySettler() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Escrow.NotSettler.selector, attacker));
        escrow.release(ESCROW, attacker, 1 ether);
    }

    // ---- ERC-4337 path ----

    function _op(PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig, uint256 key)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        op.sender = address(wallet);
        op.callData = abi.encodeCall(PolicyWallet.settle, (s, v, sig));
        bytes32 h = ep.getUserOpHash(op);
        (uint8 vv, bytes32 r, bytes32 ss) = vm.sign(key, keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h)));
        op.signature = abi.encodePacked(r, ss, vv);
    }

    function test_userOp_settles() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        ep.handleOp(_op(s, v, sig, ownerKey));
        assertEq(mill.balance, 4 ether);
    }

    function test_userOp_policyFailsInValidation() public {
        PolicyWallet.Settlement memory s = _settlement(attacker);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v =
            _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, uint64(block.timestamp + 1 hours));
        PackedUserOperation memory op = _op(s, v, _sign(v, oracleKey), ownerKey);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnauthorizedPayee.selector, attacker));
        ep.handleOp(op);
        assertEq(attacker.balance, 0);
    }

    function test_userOp_badOwnerSignature() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        PackedUserOperation memory op = _op(s, v, sig, 0xDEAD);
        vm.expectRevert(PolicyWallet.InvalidOwnerSignature.selector);
        ep.handleOp(op);
    }

    function test_userOp_notFromEntryPoint() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        PackedUserOperation memory op = _op(s, v, sig, ownerKey);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotEntryPoint.selector, attacker));
        wallet.validateUserOp(op, bytes32(0), 0);
    }

    function test_userOp_unsupportedCall() public {
        PackedUserOperation memory op;
        op.sender = address(wallet);
        op.callData = abi.encodeCall(PolicyWallet.setEpochValid, (9, true));
        vm.prank(address(ep));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnsupportedCall.selector, PolicyWallet.setEpochValid.selector));
        wallet.validateUserOp(op, bytes32(0), 0);
    }

    function test_userOp_replayAfterSettlement() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        PackedUserOperation memory op = _op(s, v, sig, ownerKey);
        ep.handleOp(op);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.AttestationReplay.selector, v.payloadHash));
        ep.handleOp(op);
    }

    // ---- gas snapshots (printed with -vv) ----
    function test_gas_settleDirect() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.prank(owner);
        uint256 g = gasleft();
        wallet.settle(s, v, sig);
        emit log_named_uint("gas settle direct", g - gasleft());
    }
}
