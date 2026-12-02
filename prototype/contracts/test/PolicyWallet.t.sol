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

    uint64 constant MAX_VALIDITY = 1 days;
    uint64 constant ROTATION_DELAY = 2 days;
    uint64 constant REFUND_DELAY = 30 days;

    PolicyWallet wallet;
    Escrow escrow;

    function _params() internal pure returns (PolicyWallet.Params memory) {
        return PolicyWallet.Params({
            rulesetVersion: RULESET,
            maxValidity: MAX_VALIDITY,
            rotationDelay: ROTATION_DELAY,
            refundDelay: REFUND_DELAY
        });
    }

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
        wallet = new PolicyWallet(address(ep), owner, oracle, payees, epochs, _params());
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

    // ---- F4: epochs are one way ----

    function test_epoch_supersededNeverReturns() public {
        vm.startPrank(owner);
        wallet.supersedeEpoch(EPOCH);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.EpochNotNewer.selector, EPOCH, EPOCH));
        wallet.enableEpoch(EPOCH);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.EpochNotNewer.selector, uint64(0), EPOCH));
        wallet.enableEpoch(0);
        vm.stopPrank();
        assertFalse(wallet.epochValid(EPOCH));
    }

    function test_epoch_newerCanBeEnabledAndOlderStaysDead() public {
        vm.startPrank(owner);
        wallet.supersedeEpoch(EPOCH);
        wallet.enableEpoch(2);
        vm.stopPrank();
        assertTrue(wallet.epochValid(2));
        assertEq(wallet.highestEpoch(), 2);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.EpochNotNewer.selector, EPOCH, uint64(2)));
        wallet.enableEpoch(EPOCH);
    }

    function test_epoch_cannotEnableAnAlreadySupersededNewerEpoch() public {
        vm.startPrank(owner);
        wallet.enableEpoch(5);
        wallet.supersedeEpoch(5);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.EpochNotNewer.selector, uint64(5), uint64(5)));
        wallet.enableEpoch(5);
        vm.stopPrank();
    }

    function test_revert_epochSupersededAfterSigning() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.prank(owner);
        wallet.supersedeEpoch(EPOCH);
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

    /// Production limb gate (Foundry side). The oracle refuses to sign a claim over the production cap
    /// (packages/oracle/test/production.test.js), so the settler has no attestation. The wallet must not
    /// settle without one. The cap itself is oracle side only and the contracts are unchanged.
    function test_revert_overCapClaimHasNoAttestation() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v,) = _good();
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, "");
    }

    function test_revert_badSignature_fieldTamperedAfterSigning() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        v.expiry += 1 hours; // extending expiry invalidates the signature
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
        PolicyWallet other = new PolicyWallet(address(ep), owner, oracle, payees, epochs, _params());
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
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwner.selector, attacker));
        wallet.enableEpoch(5);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwner.selector, attacker));
        wallet.supersedeEpoch(EPOCH);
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
        op.callData = abi.encodeCall(PolicyWallet.enableEpoch, (9));
        vm.prank(address(ep));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnsupportedCall.selector, PolicyWallet.enableEpoch.selector));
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

    // ---- F2: expiry goes into validationData, validateUserOp reads no clock ----

    function test_userOp_returnsExpiryAsValidUntil() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        PackedUserOperation memory op = _op(s, v, sig, ownerKey);
        bytes32 uoh = ep.getUserOpHash(op);
        vm.prank(address(ep));
        uint256 vd = wallet.validateUserOp(op, uoh, 0);
        assertEq(address(uint160(vd)), address(0), "sigFailed must be 0");
        assertEq(uint48(vd >> 160), uint48(v.expiry), "validUntil == expiry");
        assertEq(uint48(vd >> 208), 0, "validAfter == 0");
    }

    function test_userOp_validationIgnoresTheClock() public {
        // Validation does not compare expiry with block.timestamp; the EntryPoint does, using validUntil.
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        PackedUserOperation memory op = _op(s, v, sig, ownerKey);
        vm.warp(uint256(v.expiry) + 10 days);
        bytes32 uoh = ep.getUserOpHash(op);
        vm.prank(address(ep));
        uint256 vd = wallet.validateUserOp(op, uoh, 0); // no revert although expired
        assertEq(uint48(vd >> 160), uint48(v.expiry));
    }

    function test_userOp_expiredIsRejectedByEntryPointViaValidUntil() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        PackedUserOperation memory op = _op(s, v, sig, ownerKey);
        vm.warp(uint256(v.expiry) + 1);
        vm.expectRevert(abi.encodeWithSelector(MockEntryPoint.ValidationExpired.selector, uint48(v.expiry), block.timestamp));
        ep.handleOp(op);
        assertEq(mill.balance, 0);
    }

    function test_userOp_zeroExpiryNeverBecomesUnlimitedValidUntil() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, 0);
        PackedUserOperation memory op = _op(s, v, _sign(v, oracleKey), ownerKey);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.StaleAttestation.selector, uint64(0), uint256(0)));
        ep.handleOp(op);
    }

    function test_userOp_expiryAboveUint48Refused() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        uint64 big = uint64(type(uint48).max) + 1;
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, big);
        PackedUserOperation memory op = _op(s, v, _sign(v, oracleKey), ownerKey);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.StaleAttestation.selector, big, uint256(0)));
        ep.handleOp(op);
    }

    function test_userOp_shortCallDataIsACleanRevert() public {
        PackedUserOperation memory op;
        op.sender = address(wallet);
        op.callData = hex"aabb";
        vm.prank(address(ep));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnsupportedCall.selector, bytes4(0)));
        wallet.validateUserOp(op, bytes32(0), 0);
    }

    // ---- F3: validity window, pinned ruleset, timelocked rotation, refund ----

    function test_revert_validityWindowTooLong() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        uint64 far = uint64(block.timestamp + MAX_VALIDITY + 1);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, far);
        bytes memory sig = _sign(v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.ValidityWindowTooLong.selector, far, block.timestamp + MAX_VALIDITY));
        wallet.settle(s, v, sig);
    }

    function test_validityWindowBoundaryIsInclusive() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v =
            _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, uint64(block.timestamp + MAX_VALIDITY));
        bytes memory sig = _sign(v, oracleKey);
        vm.prank(owner);
        wallet.settle(s, v, sig);
        assertEq(mill.balance, 4 ether);
    }

    function test_revert_immortalExpiry() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, type(uint64).max);
        bytes memory sig = _sign(v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.ValidityWindowTooLong.selector, type(uint64).max, block.timestamp + MAX_VALIDITY));
        wallet.settle(s, v, sig);
    }

    function test_revert_wrongRuleset() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v =
            _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, uint64(block.timestamp + 1 hours));
        v.rulesetVersion = keccak256("EUDR-OLD-0.1");
        bytes memory sig = _sign(v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongRuleset.selector, v.rulesetVersion, RULESET));
        wallet.settle(s, v, sig);
    }

    function test_userOp_wrongRulesetFailsInValidation() public {
        PolicyWallet.Settlement memory s = _settlement(mill);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v =
            _verdict(s, EUDRVerdictVerifier.Verdict.Pass, EPOCH, uint64(block.timestamp + 1 hours));
        v.rulesetVersion = keccak256("EUDR-OLD-0.1");
        PackedUserOperation memory op = _op(s, v, _sign(v, oracleKey), ownerKey);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongRuleset.selector, v.rulesetVersion, RULESET));
        ep.handleOp(op);
    }

    function test_rotation_timelocked() public {
        address newOracle = vm.addr(0xC0DE);
        bytes32 newRuleset = keccak256("EUDR-ID-HONESTY-1.1.0");
        vm.prank(owner);
        wallet.proposeRotation(newOracle, newRuleset);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.RotationNotReady.selector, uint64(block.timestamp) + ROTATION_DELAY, block.timestamp));
        wallet.activateRotation();
        // the old key still works during the delay
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.prank(owner);
        wallet.settle(s, v, sig);
        vm.warp(block.timestamp + ROTATION_DELAY);
        vm.prank(owner);
        wallet.activateRotation();
        assertEq(wallet.oracle(), newOracle);
        assertEq(wallet.rulesetVersion(), newRuleset);
        (,, uint64 eta) = wallet.pendingRotation();
        assertEq(eta, 0);
    }

    function test_rotation_oldKeyDeadAfterActivation() public {
        address newOracle = vm.addr(0xC0DE);
        vm.prank(owner);
        wallet.proposeRotation(newOracle, RULESET);
        vm.warp(block.timestamp + ROTATION_DELAY);
        vm.prank(owner);
        wallet.activateRotation();
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(); // old key
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, sig);
        // new key works
        bytes memory sig2 = _sign(v, 0xC0DE);
        vm.prank(owner);
        wallet.settle(s, v, sig2);
        assertEq(mill.balance, 4 ether);
    }

    function test_rotation_cancel() public {
        vm.startPrank(owner);
        wallet.proposeRotation(vm.addr(0xC0DE), RULESET);
        wallet.cancelRotation();
        vm.warp(block.timestamp + ROTATION_DELAY);
        vm.expectRevert(PolicyWallet.NoRotationPending.selector);
        wallet.activateRotation();
        vm.stopPrank();
        assertEq(wallet.oracle(), oracle);
    }

    function test_rotation_revertPaths() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwner.selector, attacker));
        wallet.proposeRotation(attacker, RULESET);
        vm.startPrank(owner);
        vm.expectRevert(PolicyWallet.ZeroAddress.selector);
        wallet.proposeRotation(address(0), RULESET);
        vm.expectRevert(PolicyWallet.NoRotationPending.selector);
        wallet.activateRotation();
        vm.expectRevert(PolicyWallet.NoRotationPending.selector);
        wallet.cancelRotation();
        vm.stopPrank();
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwner.selector, attacker));
        wallet.activateRotation();
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwner.selector, attacker));
        wallet.cancelRotation();
    }

    function test_constructor_zeroAddressRefused() public {
        address[] memory payees = new address[](0);
        uint64[] memory epochs = new uint64[](0);
        vm.expectRevert(PolicyWallet.ZeroAddress.selector);
        new PolicyWallet(address(ep), address(0), oracle, payees, epochs, _params());
    }

    function test_refund_afterDeadline() public {
        uint256 before = address(this).balance;
        vm.warp(block.timestamp + REFUND_DELAY);
        escrow.refund(ESCROW);
        assertEq(address(this).balance, before + 10 ether);
        assertEq(escrow.balanceOf(ESCROW), 0);
    }

    function test_refund_returnsOnlyWhatIsLeftAfterPartialSettlement() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good();
        vm.prank(owner);
        wallet.settle(s, v, sig);
        uint256 before = address(this).balance;
        vm.warp(block.timestamp + REFUND_DELAY);
        escrow.refund(ESCROW);
        assertEq(address(this).balance, before + 6 ether);
    }

    function test_revert_refundTooEarly() public {
        uint64 t = escrow.refundAfter(ESCROW);
        vm.warp(t - 1);
        vm.expectRevert(abi.encodeWithSelector(Escrow.RefundNotYetAvailable.selector, t, block.timestamp));
        escrow.refund(ESCROW);
    }

    function test_revert_refundByNonPayer() public {
        vm.warp(block.timestamp + REFUND_DELAY);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Escrow.NotPayer.selector, attacker, address(this)));
        escrow.refund(ESCROW);
    }

    function test_revert_refundTwice() public {
        vm.warp(block.timestamp + REFUND_DELAY);
        escrow.refund(ESCROW);
        vm.expectRevert(abi.encodeWithSelector(Escrow.NothingToRefund.selector, ESCROW));
        escrow.refund(ESCROW);
    }

    function test_revert_otherPartyCannotFundSomeoneElsesEscrow() public {
        vm.deal(attacker, 1 ether);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Escrow.NotPayer.selector, attacker, address(this)));
        escrow.fund{value: 1 ether}(ESCROW);
    }

    receive() external payable {}
}
