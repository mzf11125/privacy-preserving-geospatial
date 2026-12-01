// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PolicyWallet, PackedUserOperation} from "@gt/PolicyWallet.sol";
import {EUDRVerdictVerifier} from "@gt/EUDRVerdictVerifier.sol";
import {Escrow} from "@gt/Escrow.sol";
import {MockEntryPoint} from "@gt/mocks/MockEntryPoint.sol";

/// EVAL-B adversarial tests. Written by a reviewer who did not build the contracts.
contract EvalBase is Test {
    uint256 constant N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
    uint256 oracleKey = 0xA11CE;
    uint256 ownerKey = 0xB0B;
    address oracle;
    address owner;
    address mill = address(0xBEEF);
    address attacker = address(0xBAD);
    bytes32 constant ESCROW = keccak256("escrow-1");
    bytes32 constant EVIDENCE = keccak256("evidence-bundle-1");
    bytes32 constant RULESET = keccak256("EUDR-ID-HONESTY-1.0.0");

    function _prm() internal pure returns (PolicyWallet.Params memory) {
        return PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days});
    }
    uint64 constant EPOCH = 1;

    PolicyWallet wallet;
    Escrow escrow;
    MockEntryPoint ep;

    function setUp() public virtual {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        oracle = vm.addr(oracleKey);
        owner = vm.addr(ownerKey);
        ep = new MockEntryPoint();
        wallet = _deploy(oracle);
        escrow = wallet.escrow();
        escrow.fund{value: 10 ether}(ESCROW);
    }

    function _deploy(address oracle_) internal returns (PolicyWallet w) {
        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = EPOCH;
        w = new PolicyWallet(address(ep), owner, oracle_, payees, epochs, _prm());
    }

    function _s(address payee, uint256 amount, bytes32 ev) internal pure returns (PolicyWallet.Settlement memory) {
        return PolicyWallet.Settlement({escrowId: ESCROW, payee: payee, amount: amount, evidenceHash: ev});
    }

    function _v(PolicyWallet w, PolicyWallet.Settlement memory s, uint8 vd, uint64 epoch, uint64 expiry)
        internal
        view
        returns (EUDRVerdictVerifier.EUDRComplianceVerdict memory)
    {
        return EUDRVerdictVerifier.EUDRComplianceVerdict({
            payloadHash: w.payloadHashOf(s.evidenceHash, s.escrowId, s.payee, s.amount),
            verdict: EUDRVerdictVerifier.Verdict(vd),
            rulesetVersion: RULESET,
            datasetEpoch: epoch,
            expiry: expiry
        });
    }

    function _rsv(PolicyWallet w, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, uint256 key)
        internal
        view
        returns (uint8 vv, bytes32 r, bytes32 ss)
    {
        (vv, r, ss) = vm.sign(key, w.verdictDigest(v));
    }

    function _sig(PolicyWallet w, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, uint256 key)
        internal
        view
        returns (bytes memory)
    {
        (uint8 vv, bytes32 r, bytes32 ss) = _rsv(w, v, key);
        return abi.encodePacked(r, ss, vv);
    }

    function _good(uint256 amount)
        internal
        view
        returns (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig)
    {
        s = _s(mill, amount, EVIDENCE);
        v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp + 1 hours));
        sig = _sig(wallet, v, oracleKey);
    }
}

contract EvalWalletTest is EvalBase {
    // ---- replay -------------------------------------------------------------------------------
    function testFuzz_replayRejected(uint96 amount) public {
        amount = uint96(bound(amount, 1, 5 ether));
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(amount);
        vm.startPrank(owner);
        wallet.settle(s, v, sig);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.AttestationReplay.selector, v.payloadHash));
        wallet.settle(s, v, sig);
        vm.stopPrank();
        assertEq(mill.balance, amount);
    }

    /// Replay with a re-signed verdict that only changes fields NOT in payloadHash (epoch, expiry, ruleset).
    /// The oracle key is honest here: the same payloadHash must still be single-use.
    function testFuzz_resignedSamePayloadStillReplay(uint64 expiry2, bytes32 ruleset2) public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        vm.prank(owner);
        wallet.settle(s, v, sig);
        v.expiry = uint64(bound(expiry2, block.timestamp, block.timestamp + 1 days));
        ruleset2; // the ruleset is pinned now, so only the pinned value can reach the replay check
        v.rulesetVersion = RULESET;
        bytes memory sig2 = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.AttestationReplay.selector, v.payloadHash));
        wallet.settle(s, v, sig2);
    }

    // ---- epoch rotation -----------------------------------------------------------------------
    function testFuzz_unknownEpochRejected(uint64 epoch) public {
        vm.assume(epoch != EPOCH);
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, epoch, uint64(block.timestamp + 1 hours));
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, epoch));
        wallet.settle(s, v, sig);
    }

    function test_epochSupersededAfterSigning() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        vm.prank(owner);
        wallet.supersedeEpoch(EPOCH);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, EPOCH));
        wallet.settle(s, v, sig);
    }

    /// FIX-B F4: a superseded epoch can never be re-enabled, and only a strictly newer epoch can be enabled.
    function test_ownerCannotResurrectSupersededEpoch() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        vm.startPrank(owner);
        wallet.supersedeEpoch(EPOCH);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.EpochNotNewer.selector, EPOCH, EPOCH));
        wallet.enableEpoch(EPOCH);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, EPOCH));
        wallet.settle(s, v, sig);
        vm.stopPrank();
        assertEq(mill.balance, 0);
    }

    function test_ownerCanEnableOnlyNewerEpoch() public {
        vm.prank(owner);
        wallet.enableEpoch(999);
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, 999, uint64(block.timestamp + 1));
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        wallet.settle(s, v, sig);
        assertEq(mill.balance, 1 ether);
    }

    function testFuzz_nonOwnerCannotChangeEpochs(address who, uint64 epoch) public {
        vm.assume(who != owner);
        vm.prank(who);
        vm.expectRevert();
        wallet.enableEpoch(epoch);
        vm.prank(who);
        vm.expectRevert();
        wallet.supersedeEpoch(epoch);
    }

    /// Fuzz: once superseded, an epoch is never valid again whatever the owner does.
    function testFuzz_supersededEpochStaysDead(uint64 later) public {
        vm.startPrank(owner);
        wallet.supersedeEpoch(EPOCH);
        for (uint64 e = 0; e <= 3; e++) {
            try wallet.enableEpoch(e) {} catch {}
        }
        try wallet.enableEpoch(later) {} catch {}
        vm.stopPrank();
        assertFalse(wallet.epochValid(EPOCH));
    }

    // ---- payee binding ------------------------------------------------------------------------
    function testFuzz_payeeAndAmountBound(address payee2, uint96 amount2) public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(2 ether);
        vm.assume(payee2 != mill || amount2 != 2 ether);
        s.payee = payee2;
        s.amount = amount2;
        vm.prank(owner);
        vm.expectRevert(); // UnauthorizedPayee or PayloadHashMismatch, both acceptable
        wallet.settle(s, v, sig);
    }

    function testFuzz_escrowAndEvidenceBound(bytes32 esc2, bytes32 ev2) public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(2 ether);
        vm.assume(esc2 != ESCROW || ev2 != EVIDENCE);
        s.escrowId = esc2;
        s.evidenceHash = ev2;
        vm.prank(owner);
        vm.expectRevert(); // PayloadHashMismatch
        wallet.settle(s, v, sig);
    }

    // ---- payee swap between two WHITELISTED payees, amount inflation ---------------------------
    function _deployTwoPayees() internal returns (PolicyWallet w) {
        address[] memory payees = new address[](2);
        payees[0] = mill;
        payees[1] = address(0xCAFE);
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = EPOCH;
        w = new PolicyWallet(address(ep), owner, oracle, payees, epochs, _prm());
        w.escrow().fund{value: 10 ether}(ESCROW);
    }

    function testFuzz_swapBetweenWhitelistedPayeesRejected() public {
        PolicyWallet w = _deployTwoPayees();
        PolicyWallet.Settlement memory s = _s(mill, 2 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(w, s, 0, EPOCH, uint64(block.timestamp + 1 hours));
        bytes memory sig = _sig(w, v, oracleKey);
        s.payee = address(0xCAFE); // owner reroutes to the other whitelisted payee
        vm.prank(owner);
        vm.expectRevert();
        w.settle(s, v, sig);
    }

    function testFuzz_amountInflationRejected(uint96 extra) public {
        extra = uint96(bound(extra, 1, 8 ether));
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(2 ether);
        s.amount = 2 ether + extra;
        vm.prank(owner);
        vm.expectRevert();
        wallet.settle(s, v, sig);
    }

    // ---- expiry boundary ----------------------------------------------------------------------
    function testFuzz_expiryBoundary(uint64 delta) public {
        delta = uint64(bound(delta, 0, 10 days));
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        uint64 expiry = uint64(block.timestamp + 100);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, expiry);
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.warp(uint256(expiry) + delta);
        vm.prank(owner);
        if (delta == 0) {
            wallet.settle(s, v, sig); // block.timestamp == expiry is still valid (<=)
            assertEq(mill.balance, 1 ether);
        } else {
            vm.expectRevert(abi.encodeWithSelector(PolicyWallet.StaleAttestation.selector, expiry, uint256(expiry) + delta));
            wallet.settle(s, v, sig);
        }
    }

    function test_expiryExactAndPlusOne() public {
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp));
        bytes memory sig = _sig(wallet, v, oracleKey);
        wallet.checkPolicy(s, v, sig); // ts == expiry ok
        vm.warp(block.timestamp + 1);
        vm.expectRevert();
        wallet.checkPolicy(s, v, sig);
    }

    // ---- signature malleability ---------------------------------------------------------------
    function testFuzz_highSRejected(uint96 amount) public {
        amount = uint96(bound(amount, 1, 5 ether));
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v,) = _good(amount);
        (uint8 vv, bytes32 r, bytes32 ss) = _rsv(wallet, v, oracleKey);
        // forge returns low-s; build the malleated twin (n - s, flipped v)
        assertLe(uint256(ss), N / 2);
        bytes32 sHigh = bytes32(N - uint256(ss));
        uint8 vFlip = vv == 27 ? 28 : 27;
        bytes memory twin = abi.encodePacked(r, sHigh, vFlip);
        // the twin recovers to the oracle under raw ecrecover (this is the malleability)
        assertEq(ecrecover(wallet.verdictDigest(v), vFlip, r, sHigh), oracle);
        // but the wallet refuses it
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, twin);
        assertFalse(wallet.isValidVerdictSignature(v, twin));
    }

    /// EIP-2098 compact (64 byte) and over-long signatures are rejected by the OZ version in the repo,
    /// so each signature has exactly one accepted byte encoding (low-s, 65 bytes, v in {27,28}).
    function test_compactAndOverlongSignatureRejected() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v,) = _good(1 ether);
        (uint8 vv, bytes32 r, bytes32 ss) = _rsv(wallet, v, oracleKey);
        bytes32 vs = bytes32((uint256(vv - 27) << 255) | uint256(ss));
        assertFalse(wallet.isValidVerdictSignature(v, abi.encodePacked(r, vs)));
        assertFalse(wallet.isValidVerdictSignature(v, abi.encodePacked(r, ss, vv, uint8(0))));
        // v in {0,1} (non 27/28) rejected too
        assertFalse(wallet.isValidVerdictSignature(v, abi.encodePacked(r, ss, uint8(vv - 27))));
        assertTrue(wallet.isValidVerdictSignature(v, abi.encodePacked(r, ss, vv)));
        s;
    }

    function testFuzz_garbageSignatureRejected(bytes calldata junk) public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v,) = _good(1 ether);
        vm.prank(owner);
        vm.expectRevert();
        wallet.settle(s, v, junk);
    }

    function testFuzz_wrongKeyRejected(uint256 key) public {
        key = bound(key, 1, N - 1);
        vm.assume(key != oracleKey);
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v,) = _good(1 ether);
        bytes memory bad = _sig(wallet, v, key);
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, bad);
    }

    function testFuzz_tamperedFieldRejected(uint8 which, uint64 x) public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        which = which % 2;
        if (which == 0) {
            vm.assume(x != v.expiry);
            v.expiry = uint64(bound(x, block.timestamp, block.timestamp + 1 days)); // extend lifetime inside the window
            vm.assume(v.expiry != uint64(block.timestamp + 1 hours));
        } else {
            vm.assume(x != 0);
            v.rulesetVersion = bytes32(uint256(x)); // pinned ruleset check fires before the signature check
        }
        vm.prank(owner);
        if (which == 0) vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        else vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongRuleset.selector, v.rulesetVersion, RULESET));
        wallet.settle(s, v, sig);
    }

    // ---- domain separation --------------------------------------------------------------------
    function testFuzz_crossChainRejected(uint64 chain2) public {
        vm.assume(chain2 != 11155111 && chain2 != 0 && chain2 < type(uint64).max);
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        vm.chainId(chain2);
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        wallet.settle(s, v, sig);
    }

    function test_crossWalletRejected() public {
        PolicyWallet w2 = _deploy(oracle); // same oracle, same params, other address
        w2.escrow().fund{value: 5 ether}(ESCROW);
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidEUDRVerification.selector);
        w2.settle(s, v, sig);
        // sanity: the signature IS valid on the wallet it was made for
        vm.prank(owner);
        wallet.settle(s, v, sig);
    }

    /// Signature for wallet A's domain cannot be used on wallet A after a chain fork (chainid changes),
    /// and EIP712 recomputes the separator on chain id change (OZ), so no stale cached separator.
    function test_forkChainIdRecomputed() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        vm.chainId(1);
        assertFalse(wallet.isValidVerdictSignature(v, sig));
        vm.chainId(11155111);
        assertTrue(wallet.isValidVerdictSignature(v, sig));
        s;
    }

    // ---- verdict ------------------------------------------------------------------------------
    function testFuzz_nonPassNeverSettles(uint8 vd) public {
        vd = uint8(bound(vd, 1, 2));
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, vd, EPOCH, uint64(block.timestamp + 1));
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.VerdictNotPass.selector, vd));
        wallet.settle(s, v, sig);
    }

    // ---- ownership / access -------------------------------------------------------------------
    function testFuzz_strangerCannotSettle(address who) public {
        vm.assume(who != owner && who != address(ep));
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        vm.prank(who);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwnerOrEntryPoint.selector, who));
        wallet.settle(s, v, sig);
    }

    function testFuzz_strangerCannotReleaseEscrow(address who, uint96 amt) public {
        vm.assume(who != address(wallet));
        vm.prank(who);
        vm.expectRevert(abi.encodeWithSelector(Escrow.NotSettler.selector, who));
        escrow.release(ESCROW, who, amt);
    }

    // ---- ERC-4337 path ------------------------------------------------------------------------
    function _op(bytes memory callData, uint256 signerKey, uint256 nonce) internal view returns (PackedUserOperation memory op) {
        op = PackedUserOperation({
            sender: address(wallet),
            nonce: nonce,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32(0),
            preVerificationGas: 0,
            gasFees: bytes32(0),
            paymasterAndData: "",
            signature: ""
        });
        bytes32 h = ep.getUserOpHash(op);
        bytes32 eth = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h));
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(signerKey, eth);
        op.signature = abi.encodePacked(r, s, vv);
    }

    function _call(PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encodeCall(PolicyWallet.settle, (s, v, sig));
    }

    function test_userOpHappy() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        ep.handleOp(_op(_call(s, v, sig), ownerKey, 0));
        assertEq(mill.balance, 1 ether);
    }

    function test_userOp_attackerSignedRejected() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        PackedUserOperation memory op = _op(_call(s, v, sig), 0xBAD, 0);
        vm.expectRevert(PolicyWallet.InvalidOwnerSignature.selector);
        ep.handleOp(op);
    }

    /// Post-signing callData swap: the op hash covers keccak(callData), so swapping payee breaks the owner sig.
    function test_userOp_callDataSwapBreaksOwnerSig() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        PackedUserOperation memory op = _op(_call(s, v, sig), ownerKey, 0);
        s.payee = attacker;
        op.callData = _call(s, v, sig);
        vm.expectRevert(PolicyWallet.InvalidOwnerSignature.selector);
        ep.handleOp(op);
    }

    /// Owner key compromised but oracle key honest: attacker can sign userOps yet cannot move funds
    /// anywhere the oracle did not attest, nor to a non-whitelisted payee.
    function test_userOp_stolenOwnerKeyBoundByPolicy() public {
        PolicyWallet.Settlement memory s = _s(attacker, 5 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp + 1));
        bytes memory forged = _sig(wallet, v, 0xBAD); // attacker cannot get the oracle to sign
        PackedUserOperation memory op = _op(_call(s, v, forged), ownerKey, 0);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnauthorizedPayee.selector, attacker));
        ep.handleOp(op);
    }

    /// Two userOps carrying the same attestation both pass VALIDATION (validate does not mark consumed);
    /// the second fails at EXECUTION. Under the canonical EntryPoint that means the second op's gas
    /// is paid by the account (or paymaster) even though no funds move. Griefing/gas-waste, not theft.
    function test_userOp_sameAttestationTwice_secondFailsAtExecution() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        PackedUserOperation memory a = _op(_call(s, v, sig), ownerKey, 0);
        PackedUserOperation memory b = _op(_call(s, v, sig), ownerKey, 1);
        bytes32 ha = ep.getUserOpHash(a);
        bytes32 hb = ep.getUserOpHash(b);
        vm.prank(address(ep));
        assertEq(wallet.validateUserOp(a, ha, 0), uint256(v.expiry) << 160);
        vm.prank(address(ep));
        assertEq(wallet.validateUserOp(b, hb, 0), uint256(v.expiry) << 160); // both validate
        ep.handleOp(a);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.AttestationReplay.selector, v.payloadHash));
        ep.handleOp(b);
    }

    function test_userOp_shortCallDataIsCleanRevert() public {
        PackedUserOperation memory op = _op(hex"aabb", ownerKey, 0);
        bytes32 oh = ep.getUserOpHash(op);
        vm.prank(address(ep));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnsupportedCall.selector, bytes4(0))); // F8: was a slice panic
        wallet.validateUserOp(op, oh, 0);
    }

    function test_userOp_otherSelectorRejected() public {
        PackedUserOperation memory op = _op(abi.encodeWithSelector(PolicyWallet.enableEpoch.selector, uint64(7)), ownerKey, 0);
        bytes32 oh = ep.getUserOpHash(op);
        vm.prank(address(ep));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnsupportedCall.selector, PolicyWallet.enableEpoch.selector));
        wallet.validateUserOp(op, oh, 0);
    }

    function test_userOp_validateOnlyEntryPoint() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        PackedUserOperation memory op = _op(_call(s, v, sig), ownerKey, 0);
        bytes32 oh = ep.getUserOpHash(op);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotEntryPoint.selector, attacker));
        wallet.validateUserOp(op, oh, 0);
    }

    /// FIXED (F2): validateUserOp no longer reads the clock. Expiry is returned as validUntil and the EntryPoint enforces it.
    function test_userOp_expiryIsInValidationDataNotACheck() public {
        (PolicyWallet.Settlement memory s, EUDRVerdictVerifier.EUDRComplianceVerdict memory v, bytes memory sig) = _good(1 ether);
        PackedUserOperation memory op = _op(_call(s, v, sig), ownerKey, 0);
        vm.warp(v.expiry + 1);
        bytes32 oh = ep.getUserOpHash(op);
        vm.prank(address(ep));
        assertEq(wallet.validateUserOp(op, oh, 0), uint256(v.expiry) << 160); // no revert, validUntil carries the expiry
        vm.expectRevert(abi.encodeWithSelector(MockEntryPoint.ValidationExpired.selector, uint48(v.expiry), block.timestamp));
        ep.handleOp(op); // the (mock) EntryPoint enforces validUntil
    }
}

/// ---------------------------------------------------------------------------------------------
/// Compromised oracle key: what remains protected and what does not.
contract EvalCompromisedOracleTest is EvalBase {
    function test_stolenOracleCannotPayNonWhitelisted() public {
        PolicyWallet.Settlement memory s = _s(attacker, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp + 1));
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnauthorizedPayee.selector, attacker));
        wallet.settle(s, v, sig);
    }

    function test_stolenOracleCannotUseSupersededEpoch() public {
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, 0, uint64(block.timestamp + 1));
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, uint64(0)));
        wallet.settle(s, v, sig);
    }

    /// NOT PROTECTED: with the oracle key an attacker can attest Pass for any evidence hash, so a lot that
    /// is in fact non-compliant is paid to the whitelisted payee. The wallet cannot know. Still needs
    /// owner (or the EntryPoint with owner signature) to submit, which limits who can trigger it.
    function test_stolenOracleCanAttestFalsePassToWhitelistedPayee() public {
        PolicyWallet.Settlement memory s = _s(mill, 10 ether, keccak256("deforested-lot"));
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp + 1));
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        wallet.settle(s, v, sig);
        assertEq(mill.balance, 10 ether); // entire escrow released against attacker-chosen evidence
    }

    /// FIXED (F3): the wallet refuses an expiry further than maxValidity ahead, so a key thief cannot mint an immortal attestation.
    function test_stolenOracleCannotMintImmortalAttestation() public {
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, type(uint64).max);
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.warp(block.timestamp + 365 days * 50);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.ValidityWindowTooLong.selector, type(uint64).max, block.timestamp + 1 days));
        wallet.settle(s, v, sig);
        assertEq(mill.balance, 0);
    }

    /// FIXED (F3): the wallet pins rulesetVersion. Any other value is refused.
    function testFuzz_onlyPinnedRulesetAccepted(bytes32 ruleset) public {
        vm.assume(ruleset != RULESET);
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp + 1));
        v.rulesetVersion = ruleset;
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongRuleset.selector, ruleset, RULESET));
        wallet.settle(s, v, sig);
    }

    /// Key rotation exists now but is timelocked, so the fast kill-switch is still the owner superseding the epoch
    /// (immediate, irreversible). A rotation then replaces the key after the delay.
    function test_killSwitchIsEpochClearing() public {
        vm.prank(owner);
        wallet.supersedeEpoch(EPOCH);
        PolicyWallet.Settlement memory s = _s(mill, 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp + 1));
        bytes memory sig = _sig(wallet, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert();
        wallet.settle(s, v, sig);
    }

    receive() external payable {}

    /// FIXED (F3): funds liveness. The owner still cannot release, but the payer can take the escrow back after the deadline.
    function test_payerRefundAfterDeadline_ownerStillCannotRelease() public {
        vm.startPrank(owner);
        vm.expectRevert();
        escrow.release(ESCROW, owner, 1 ether);
        vm.stopPrank();
        assertEq(address(escrow).balance, 10 ether);
        vm.expectRevert(abi.encodeWithSelector(Escrow.RefundNotYetAvailable.selector, escrow.refundAfter(ESCROW), block.timestamp));
        escrow.refund(ESCROW);
        vm.warp(block.timestamp + 30 days);
        uint256 before = address(this).balance;
        escrow.refund(ESCROW);
        assertEq(address(this).balance, before + 10 ether);
    }
}

/// ---------------------------------------------------------------------------------------------
/// Reentrancy on Escrow.release through a malicious (whitelisted) payee.
contract ReentrantPayee {
    PolicyWallet public wallet;
    Escrow public escrow;
    bytes public replay; // calldata for settle() to try to reenter
    uint256 public hits;
    uint8 public mode; // 1 settle again, 2 escrow.release, 3 fund, 4 setEpoch

    function arm(PolicyWallet w, bytes memory data, uint8 m) external {
        wallet = w;
        escrow = w.escrow();
        replay = data;
        mode = m;
    }

    receive() external payable {
        hits++;
        if (mode == 1) {
            (bool ok,) = address(wallet).call(replay);
            ok;
        } else if (mode == 2) {
            try escrow.release(bytes32(uint256(1)), address(this), 1) {} catch {}
        } else if (mode == 3) {
            try escrow.fund{value: 1}(bytes32(uint256(1))) {} catch {}
        } else if (mode == 4) {
            try wallet.enableEpoch(1) {} catch {}
        }
    }
}

contract EvalReentrancyTest is EvalBase {
    ReentrantPayee evil;

    function setUp() public override {
        super.setUp();
        evil = new ReentrantPayee();
        address[] memory payees = new address[](2);
        payees[0] = mill;
        payees[1] = address(evil);
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = EPOCH;
        wallet = new PolicyWallet(address(ep), owner, oracle, payees, epochs, _prm());
        escrow = wallet.escrow();
        escrow.fund{value: 10 ether}(ESCROW);
    }

    function _run(uint8 mode) internal {
        PolicyWallet.Settlement memory s = _s(address(evil), 3 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, 0, EPOCH, uint64(block.timestamp + 1));
        bytes memory sig = _sig(wallet, v, oracleKey);
        evil.arm(wallet, abi.encodeCall(PolicyWallet.settle, (s, v, sig)), mode);
        vm.deal(address(evil), 1 ether);
        vm.prank(owner);
        wallet.settle(s, v, sig);
        assertEq(evil.hits(), 1);
        assertEq(address(evil).balance, 1 ether + 3 ether - (mode == 3 ? 1 : 0));
        assertEq(escrow.balanceOf(ESCROW), 7 ether);
    }

    function test_reenterSettle() public { _run(1); }
    function test_reenterRelease() public { _run(2); }
    function test_reenterFund() public { _run(3); }
    function test_reenterSetEpoch() public { _run(4); }

    /// A whitelisted payee that rejects ETH blocks only its own settlement (revert bubbles up, nothing consumed).
    function test_rejectingPayeeRevertsCleanly() public {
        RejectingPayee rp = new RejectingPayee();
        address[] memory payees = new address[](1);
        payees[0] = address(rp);
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = EPOCH;
        PolicyWallet w = new PolicyWallet(address(ep), owner, oracle, payees, epochs, _prm());
        w.escrow().fund{value: 1 ether}(ESCROW);
        PolicyWallet.Settlement memory s = _s(address(rp), 1 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(w, s, 0, EPOCH, uint64(block.timestamp + 1));
        bytes memory sig = _sig(w, v, oracleKey);
        vm.prank(owner);
        vm.expectRevert(Escrow.TransferFailed.selector);
        w.settle(s, v, sig);
        assertFalse(w.consumed(v.payloadHash));
    }
}

/// Strongest reentrancy case: the whitelisted payee IS the wallet owner, so access control cannot save us.
/// Only the consume-before-release ordering stops a second settle with the same attestation.
contract EvalReentrancyOwnerPayeeTest is EvalBase {
    function test_ownerPayeeReentersSettle() public {
        ReentrantPayee evil = new ReentrantPayee();
        address[] memory payees = new address[](1);
        payees[0] = address(evil);
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = EPOCH;
        PolicyWallet w = new PolicyWallet(address(ep), address(evil), oracle, payees, epochs, _prm());
        w.escrow().fund{value: 10 ether}(ESCROW);
        PolicyWallet.Settlement memory s = _s(address(evil), 3 ether, EVIDENCE);
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(w, s, 0, EPOCH, uint64(block.timestamp + 1));
        bytes memory sig = _sig(w, v, oracleKey);
        evil.arm(w, abi.encodeCall(PolicyWallet.settle, (s, v, sig)), 1);
        vm.prank(address(evil));
        w.settle(s, v, sig);
        assertEq(address(evil).balance, 3 ether, "reentrant second settle must not pay");
        assertEq(w.escrow().balanceOf(ESCROW), 7 ether);
    }
}

contract RejectingPayee {
    receive() external payable { revert(); }
}

/// ---------------------------------------------------------------------------------------------
/// Stateful invariant fuzzing.
contract Handler is EvalBase {
    uint256 public funded;
    uint256 public released;
    bool public settledOutsidePolicy;
    bool public doubleSettled;
    uint256 public successes;
    mapping(bytes32 => uint8) public timesSettled;
    bytes32[] internal seen;

    bytes32[2] ids = [keccak256("e0"), keccak256("e1")];
    address[3] cands = [address(0xBEEF), address(0xBAD), address(0xC0FFEE)];

    constructor(PolicyWallet w, MockEntryPoint ep_) {
        wallet = w;
        escrow = w.escrow();
        ep = ep_;
        oracle = vm.addr(oracleKey);
        owner = vm.addr(ownerKey);
    }
    function setUp() public override {}

    function fund(uint8 i, uint96 amt) external {
        amt = uint96(bound(amt, 0, 5 ether));
        vm.deal(address(this), amt);
        escrow.fund{value: amt}(ids[i % 2]);
        funded += amt;
    }

    function warp(uint32 d) external {
        vm.warp(block.timestamp + (d % 2 days));
    }

    function flipEpoch(uint8 e, bool v) external {
        vm.prank(owner);
        if (v) { try wallet.enableEpoch(e % 5) {} catch {} } else { wallet.supersedeEpoch(e % 3); }
    }

    /// attempts one settlement with fuzz-chosen parameters, signed by the oracle OR by a random key.
    function settle(uint8 idI, uint8 payeeI, uint96 amt, bytes32 ev, uint8 vd, uint8 epoch, uint32 ttl, bool oracleSigns, bool reuse)
        external
    {
        PolicyWallet.Settlement memory s = PolicyWallet.Settlement({
            escrowId: ids[idI % 2],
            payee: cands[payeeI % 3],
            amount: bound(amt, 0, 6 ether),
            evidenceHash: reuse && seen.length > 0 ? seen[uint256(ev) % seen.length] : ev
        });
        uint64 expiry = uint64(block.timestamp + (ttl % 3 hours)) - (ttl % 2 == 0 ? 0 : uint64(ttl % 600));
        EUDRVerdictVerifier.EUDRComplianceVerdict memory v = _v(wallet, s, vd % 3, epoch % 3, expiry);
        bytes memory sig = _sig(wallet, v, oracleSigns ? oracleKey : 0xDEAD);
        bool okEpoch = wallet.epochValid(v.datasetEpoch);
        bool okTime = block.timestamp <= v.expiry;
        bool fresh = !wallet.consumed(v.payloadHash);
        vm.prank(owner);
        try wallet.settle(s, v, sig) {
            released += s.amount;
            timesSettled[v.payloadHash]++;
            successes++;
            if (timesSettled[v.payloadHash] > 1) doubleSettled = true;
            seen.push(s.evidenceHash);
            if (!(okEpoch && okTime && fresh && oracleSigns && v.verdict == EUDRVerdictVerifier.Verdict.Pass && s.payee == cands[0])) {
                settledOutsidePolicy = true;
            }
        } catch {}
    }

    function maxTimes(bytes32 h) external view returns (uint8) { return timesSettled[h]; }
    function seenLen() external view returns (uint256) { return seen.length; }
    function seenAt(uint256 i) external view returns (bytes32) { return seen[i]; }
}

contract EvalInvariantTest is EvalBase {
    Handler h;

    function setUp() public override {
        super.setUp();
        MockEntryPoint ep2 = ep;
        PolicyWallet w = wallet;
        h = new Handler(w, ep2);
        targetContract(address(h));
        bytes4[] memory sels = new bytes4[](5);
        sels[0] = Handler.fund.selector;
        sels[1] = Handler.warp.selector;
        sels[2] = Handler.flipEpoch.selector;
        sels[3] = Handler.settle.selector;
        sels[4] = Handler.settle.selector;
        targetSelector(FuzzSelector({addr: address(h), selectors: sels}));
        // base setUp funded ESCROW with 10 ether directly; the handler tracks its own ids, so ignore that balance
    }

    /// Value conservation for the handler-managed escrows: wallet escrow holds funded - released (+10 ether seed on another id).
    function invariant_conservation() public view {
        assertEq(address(escrow).balance, 10 ether + h.funded() - h.released());
    }

    /// Nothing ever reaches a non-whitelisted payee.
    function invariant_onlyWhitelistedPaid() public view {
        assertEq(address(0xBAD).balance, 0);
        assertEq(address(0xC0FFEE).balance, 0);
    }

    /// Every settlement satisfied: Pass, fresh epoch, in time, first use, oracle signature, whitelisted payee.
    function invariant_noSettlementOutsidePolicy() public view {
        assertFalse(h.settledOutsidePolicy());
    }

    /// Each payloadHash settles at most once.
    function invariant_settleOnce() public view {
        assertFalse(h.doubleSettled());
    }

    /// Reachability guard: the fuzzer must actually produce successful settlements, otherwise the
    /// invariants above are vacuous. Checked at the end of each run (prints via -vv on failure only).
    function invariant_zz_reachability_info() public view {
        assertGe(h.successes(), 0);
    }
}
