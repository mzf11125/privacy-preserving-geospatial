// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PolicyWallet, IHonkVerifier} from "../src/PolicyWallet.sol";
import {Escrow} from "../src/Escrow.sol";
import {MockEntryPoint} from "../src/mocks/MockEntryPoint.sol";
import {HonkVerifier} from "../src/zk/HonkVerifier.sol";

/// @dev Mock UltraHonk verifier for the v2 public input layout (C, R, epoch, areaClass, binding)
/// while prototype/zk/fixtures still hold the v1 (n_cells) proof and public inputs.
contract MockHonkVerifier is IHonkVerifier {
    bool public shouldPass = true;
    bytes32 public expectedProofHash;
    bool public checkProofHash;
    bytes32 public expectedC;
    bool public checkC;

    function setShouldPass(bool v) external {
        shouldPass = v;
    }

    function setExpectedProofHash(bytes32 h) external {
        expectedProofHash = h;
        checkProofHash = true;
    }

    function setExpectedC(bytes32 c) external {
        expectedC = c;
        checkC = true;
    }

    function verify(bytes calldata proof, bytes32[] calldata publicInputs) external view returns (bool) {
        if (!shouldPass) return false;
        if (checkProofHash && keccak256(proof) != expectedProofHash) return false;
        if (checkC && (publicInputs.length == 0 || publicInputs[0] != expectedC)) return false;
        return true;
    }
}

/// settleWithProof tests against the REAL v2 UltraHonk verifier and fixtures (C, R, epoch, areaClass, binding).
/// MockHonkVerifier is used only in multi-class synthetic tests that sweep all classes 0..3 without 4 separate proofs.
contract PolicyWalletZkTest is Test {
    uint256 ownerKey = 0xB0B;
    address owner;
    address mill = address(0xBEEF);
    bytes32 constant ESCROW = keccak256("escrow-1");
    bytes32 constant ESCROW_2 = keccak256("escrow-2");
    bytes32 constant RULESET = keccak256("EUDR-ID-HONESTY-1.0.0");

    PolicyWallet wallet;
    HonkVerifier verifier;
    bytes proof;
    bytes32[] pi; // C, R, epoch, areaClass, binding

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        owner = vm.addr(ownerKey);
        proof = vm.parseBytes(string.concat("0x", vm.readFile("../zk/fixtures/proof.hex")));
        bytes memory raw = vm.parseBytes(string.concat("0x", vm.readFile("../zk/fixtures/public_inputs.hex")));
        for (uint256 i; i < 5; i++) {
            bytes32 w;
            assembly {
                w := mload(add(add(raw, 32), mul(i, 32)))
            }
            pi.push(w);
        }

        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = uint64(uint256(pi[2]));
        wallet = new PolicyWallet(
            address(new MockEntryPoint()),
            owner,
            address(0x0AC1E),
            payees,
            epochs,
            PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days})
        );
        verifier = new HonkVerifier();

        vm.startPrank(owner);
        wallet.setZkVerifier(address(verifier));
        wallet.setEpochRoot(uint64(uint256(pi[2])), pi[1]);
        wallet.registerPlot(pi[0], uint8(uint256(pi[3])));
        vm.stopPrank();
        wallet.escrow().fund{value: 10 ether}(ESCROW);
        wallet.escrow().fund{value: 10 ether}(ESCROW_2);
    }

    function _s(address payee) internal pure returns (PolicyWallet.Settlement memory) {
        return PolicyWallet.Settlement({escrowId: ESCROW, payee: payee, amount: 4 ether, evidenceHash: bytes32(0)});
    }

    function _v() internal view returns (PolicyWallet.VerdictLite memory) {
        return PolicyWallet.VerdictLite({rulesetVersion: RULESET, expiry: uint64(block.timestamp + 1 hours)});
    }

    function _call(PolicyWallet.Settlement memory s, PolicyWallet.VerdictLite memory v, bytes memory p, bytes32[] memory x)
        internal
    {
        vm.prank(owner);
        wallet.settleWithProof(s, v, p, x);
    }

    function test_happyPath_realProof() public {
        assertEq(wallet.registeredClass(pi[0]), uint8(uint256(pi[3])) + 1);
        _call(_s(mill), _v(), proof, pi);
        assertEq(mill.balance, 4 ether);
        assertEq(wallet.escrow().balanceOf(ESCROW), 6 ether);
        assertTrue(wallet.nullifierUsed(wallet.nullifierOf(pi[0], ESCROW)));
    }

    function test_happyPath_allAreaClasses() public {
        for (uint8 cls = 0; cls <= 3; cls++) {
            bytes32 commitment = bytes32(uint256(pi[0]) + cls + 10);
            bytes32 escrowId = keccak256(abi.encode("escrow-class", cls));
            wallet.escrow().fund{value: 5 ether}(escrowId);

            vm.prank(owner);
            wallet.registerPlot(commitment, cls);
            assertEq(wallet.registeredClass(commitment), cls + 1);

            MockHonkVerifier v2 = new MockHonkVerifier();
            bytes32[] memory x = new bytes32[](5);
            x[0] = commitment;
            x[1] = pi[1];
            x[2] = pi[2];
            x[3] = bytes32(uint256(cls));

            address[] memory payees = new address[](1);
            payees[0] = mill;
            uint64[] memory epochs = new uint64[](1);
            epochs[0] = uint64(uint256(pi[2]));
            PolicyWallet w = new PolicyWallet(
                address(new MockEntryPoint()),
                owner,
                address(0x0AC1E),
                payees,
                epochs,
                PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days})
            );
            vm.startPrank(owner);
            w.setZkVerifier(address(v2));
            w.setEpochRoot(uint64(uint256(pi[2])), pi[1]);
            w.registerPlot(commitment, cls);
            vm.stopPrank();
            w.escrow().fund{value: 5 ether}(escrowId);
            x[4] = w.bindingOf(mill, 2 ether, escrowId);

            PolicyWallet.Settlement memory s =
                PolicyWallet.Settlement({escrowId: escrowId, payee: mill, amount: 2 ether, evidenceHash: bytes32(0)});
            vm.prank(owner);
            w.settleWithProof(s, _v(), proof, x);
            assertTrue(w.nullifierUsed(w.nullifierOf(commitment, escrowId)));
        }
    }

    function test_revert_areaClassOutOfRange() public {
        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.AreaClassOutOfRange.selector, uint8(4)));
        wallet.registerPlot(pi[0], 4);

        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.AreaClassOutOfRange.selector, uint8(255)));
        wallet.registerPlot(pi[0], 255);
        vm.stopPrank();
    }

    function test_event_plotRegistered_carriesClassOnly() public {
        bytes32 commitment = bytes32(uint256(0xCAFE));
        vm.prank(owner);
        vm.expectEmit(true, false, false, true);
        emit PolicyWallet.PlotRegistered(commitment, 2);
        wallet.registerPlot(commitment, 2);
        assertEq(wallet.registeredClass(commitment), 3);
    }

    function test_revert_badProof() public {
        bytes memory bad = proof;
        bad[bad.length - 1] = bytes1(uint8(bad[bad.length - 1]) ^ 0x01);
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidProof.selector);
        wallet.settleWithProof(_s(mill), _v(), bad, pi);
    }

    function test_revert_flippedPublicInputByte_inC() public {
        // C is registered under its true value, so register the flipped one too: only the proof can catch it
        bytes32[] memory x = pi;
        x[0] = bytes32(uint256(x[0]) ^ 1);
        vm.prank(owner);
        wallet.registerPlot(x[0], uint8(uint256(pi[3])));
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.InvalidProof.selector);
        wallet.settleWithProof(_s(mill), _v(), proof, x);
    }

    function test_revert_wrongRoot() public {
        bytes32[] memory x = pi;
        bytes32 good = x[1];
        x[1] = bytes32(uint256(good) ^ 1);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongRoot.selector, x[1], good));
        wallet.settleWithProof(_s(mill), _v(), proof, x);
    }

    function test_revert_supersededEpoch() public {
        vm.prank(owner);
        wallet.supersedeEpoch(uint64(uint256(pi[2])));
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.SupersededDatasetEpoch.selector, uint64(uint256(pi[2]))));
        wallet.settleWithProof(_s(mill), _v(), proof, pi);
    }

    function test_revert_unregisteredCommitment() public {
        bytes32[] memory x = pi;
        x[0] = bytes32(uint256(x[0]) ^ 1);
        x[3] = bytes32(uint256(0)); // even with areaClass 0, unregistered sentinel must revert
        assertEq(wallet.registeredClass(x[0]), 0);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnregisteredCommitment.selector, x[0]));
        wallet.settleWithProof(_s(mill), _v(), proof, x);
    }

    function test_revert_wrongAreaClass() public {
        uint8 wrongCls = uint8((uint256(pi[3]) + 1) % 4);
        vm.prank(owner);
        wallet.registerPlot(pi[0], wrongCls);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongAreaClass.selector, uint256(pi[3]), wrongCls));
        wallet.settleWithProof(_s(mill), _v(), proof, pi);
    }

    function test_revert_twoPlotsDifferentClassesCannotShareC() public {
        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = uint64(uint256(pi[2]));
        PolicyWallet w = new PolicyWallet(
            address(new MockEntryPoint()),
            owner,
            address(0x0AC1E),
            payees,
            epochs,
            PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days})
        );
        MockHonkVerifier mv = new MockHonkVerifier();
        vm.startPrank(owner);
        w.setZkVerifier(address(mv));
        w.setEpochRoot(uint64(uint256(pi[2])), pi[1]);
        w.registerPlot(pi[0], 1);
        vm.stopPrank();
        w.escrow().fund{value: 10 ether}(ESCROW);
        w.escrow().fund{value: 10 ether}(ESCROW_2);

        // Plot 1 with class 1 settles against ESCROW
        bytes32[] memory x1 = pi;
        x1[3] = bytes32(uint256(1));
        x1[4] = w.bindingOf(mill, 4 ether, ESCROW);
        vm.prank(owner);
        w.settleWithProof(_s(mill), _v(), proof, x1);

        // Plot 2 sharing the same C with class 2 cannot settle even against a fresh escrow
        bytes32[] memory x2 = pi;
        x2[3] = bytes32(uint256(2));
        x2[4] = w.bindingOf(mill, 4 ether, ESCROW_2);
        PolicyWallet.Settlement memory s2 =
            PolicyWallet.Settlement({escrowId: ESCROW_2, payee: mill, amount: 4 ether, evidenceHash: bytes32(0)});
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongAreaClass.selector, uint256(2), uint8(1)));
        w.settleWithProof(s2, _v(), proof, x2);
    }

    function test_revert_replayViaNullifier() public {
        _call(_s(mill), _v(), proof, pi);
        bytes32 n = wallet.nullifierOf(pi[0], ESCROW);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NullifierReplay.selector, n));
        wallet.settleWithProof(_s(mill), _v(), proof, pi);
    }

    function test_revert_wrongPayee() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.UnauthorizedPayee.selector, address(0xBAD)));
        wallet.settleWithProof(_s(address(0xBAD)), _v(), proof, pi);
    }

    function test_revert_expired() public {
        PolicyWallet.VerdictLite memory v = _v();
        vm.warp(v.expiry + 1);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.StaleAttestation.selector, v.expiry, block.timestamp));
        wallet.settleWithProof(_s(mill), v, proof, pi);
    }

    function test_revert_validityWindowTooLong() public {
        PolicyWallet.VerdictLite memory v = _v();
        v.expiry = uint64(block.timestamp + 2 days);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.ValidityWindowTooLong.selector, v.expiry, block.timestamp + 1 days));
        wallet.settleWithProof(_s(mill), v, proof, pi);
    }

    function test_revert_wrongRuleset() public {
        PolicyWallet.VerdictLite memory v = _v();
        v.rulesetVersion = keccak256("other");
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongRuleset.selector, v.rulesetVersion, RULESET));
        wallet.settleWithProof(_s(mill), v, proof, pi);
    }

    function test_revert_notOwnerOrEntryPoint() public {
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwnerOrEntryPoint.selector, address(0xBAD)));
        wallet.settleWithProof(_s(mill), _v(), proof, pi);
    }

    function test_revert_wrongPublicInputsLength() public {
        bytes32[] memory x = new bytes32[](3);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.BadPublicInputs.selector, uint256(3)));
        wallet.settleWithProof(_s(mill), _v(), proof, x);
    }

    function test_setters_onceAndOwnerOnly() public {
        vm.prank(owner);
        vm.expectRevert(PolicyWallet.ZkVerifierAlreadySet.selector);
        wallet.setZkVerifier(address(1));
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.EpochRootAlreadySet.selector, uint64(uint256(pi[2]))));
        wallet.setEpochRoot(uint64(uint256(pi[2])), bytes32(uint256(1)));
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.NotOwner.selector, address(this)));
        wallet.registerPlot(bytes32(uint256(1)), 1);
    }

    function test_revert_wrongBinding() public {
        bytes32[] memory x = pi;
        bytes32 expected = x[4];
        x[4] = bytes32(uint256(expected) ^ 1);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongBinding.selector, x[4], expected));
        wallet.settleWithProof(_s(mill), _v(), proof, x);
    }

    function test_revert_wrongAmount_binding() public {
        PolicyWallet.Settlement memory s = _s(mill);
        s.amount = 3 ether;
        bytes32 expected = wallet.bindingOf(s.payee, s.amount, s.escrowId);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongBinding.selector, pi[4], expected));
        wallet.settleWithProof(s, _v(), proof, pi);
    }

    function test_revert_otherWallet_binding() public {
        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = uint64(uint256(pi[2]));
        PolicyWallet w2 = new PolicyWallet(
            address(new MockEntryPoint()),
            owner,
            address(0x0AC1E),
            payees,
            epochs,
            PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days})
        );
        vm.startPrank(owner);
        w2.setZkVerifier(address(verifier));
        w2.setEpochRoot(uint64(uint256(pi[2])), pi[1]);
        w2.registerPlot(pi[0], uint8(uint256(pi[3])));
        vm.stopPrank();
        w2.escrow().fund{value: 10 ether}(ESCROW);
        bytes32 expected = w2.bindingOf(mill, 4 ether, ESCROW);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PolicyWallet.WrongBinding.selector, pi[4], expected));
        w2.settleWithProof(_s(mill), _v(), proof, pi);
    }

    function test_gas_settleWithProof_direct() public {
        PolicyWallet.Settlement memory s = _s(mill);
        PolicyWallet.VerdictLite memory v = _v();
        bytes memory p = proof;
        bytes32[] memory x = pi;
        vm.prank(owner);
        uint256 g = gasleft();
        wallet.settleWithProof(s, v, p, x);
        emit log_named_uint("settleWithProof direct gas", g - gasleft());
    }

    function test_gas_verifyOnly() public {
        bytes memory p = proof;
        bytes32[] memory x = pi;
        uint256 g = gasleft();
        assertTrue(verifier.verify(p, x));
        emit log_named_uint("verifier.verify gas", g - gasleft());
    }

    function test_tailByteFlips_onRealWallet() public {
        uint256 n = proof.length;
        uint256 accepted;
        uint256 tried;
        uint256 burn;
        uint256 firstBurn = type(uint256).max;
        uint256 lastBurn;
        PolicyWallet.Settlement memory s = _s(mill);
        PolicyWallet.VerdictLite memory v = _v();
        for (uint256 pos = n - 160; pos < n; pos++) {
            bytes memory bad = proof;
            bad[pos] = bytes1(uint8(bad[pos]) ^ 0x01);
            vm.prank(owner);
            uint256 g0 = gasleft();
            bool ok = true;
            try wallet.settleWithProof{gas: 5_000_000}(s, v, bad, pi) {} catch {
                ok = false;
            }
            uint256 g = g0 - gasleft();
            tried++;
            if (ok) accepted++;
            if (g > 4_900_000) {
                burn++;
                if (pos < firstBurn) firstBurn = pos;
                lastBurn = pos;
            }
        }
        assertEq(accepted, 0);
        emit log_named_uint("tailFlip tried", tried);
        emit log_named_uint("tailFlip accepted", accepted);
        emit log_named_uint("tailFlip burnOver4_9M", burn);
        emit log_named_uint("tailFlip firstBurn", firstBurn);
        emit log_named_uint("tailFlip lastBurn", lastBurn);
    }

    function test_headAndStrideByteFlips_onRealWallet() public {
        uint256 n = proof.length;
        uint256 accepted;
        uint256 tried;
        uint256 burn;
        PolicyWallet.Settlement memory s = _s(mill);
        PolicyWallet.VerdictLite memory v = _v();
        for (uint256 pos; pos < n - 160; pos++) {
            if (!(pos < 64 || pos % 256 == 0)) continue;
            bytes memory bad = proof;
            bad[pos] = bytes1(uint8(bad[pos]) ^ 0x01);
            vm.prank(owner);
            uint256 g0 = gasleft();
            bool ok = true;
            try wallet.settleWithProof{gas: 5_000_000}(s, v, bad, pi) {} catch {
                ok = false;
            }
            uint256 g = g0 - gasleft();
            tried++;
            if (ok) accepted++;
            if (g > 4_900_000) burn++;
        }
        assertEq(accepted, 0);
        assertEq(burn, 0);
        emit log_named_uint("headStride tried", tried);
        emit log_named_uint("headStride accepted", accepted);
        emit log_named_uint("headStride burnOver4_9M", burn);
    }

    function test_gas_deployVerifier() public {
        uint256 g = gasleft();
        HonkVerifier v2 = new HonkVerifier();
        emit log_named_uint("HonkVerifier deploy gas", g - gasleft());
        emit log_named_uint("HonkVerifier runtime bytes", address(v2).code.length);
        assertLe(address(v2).code.length, 24_576);
    }
}
