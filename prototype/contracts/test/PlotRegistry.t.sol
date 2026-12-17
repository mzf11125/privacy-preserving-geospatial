// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PlotRegistry} from "../src/PlotRegistry.sol";

contract PlotRegistryTest is Test {
    PlotRegistry registry;

    uint256 attestorKey = 0xA11CE;
    address attestor;
    address relayer = address(0xBEEF);
    address owner = address(0x0DD);

    bytes32 constant PLOT_ID = keccak256("plot-1");
    bytes32 constant EVIDENCE = keccak256("evidence");
    bytes32 constant REASON = keccak256("override reason");

    event OverrideRecorded(bytes32 indexed plotId, address indexed verifier, bytes32 reasonHash);
    event AttestorSet(address indexed previousAttestor, address indexed newAttestor);
    event AuditorAdded(bytes32 indexed id, bytes pubKey);
    event AuditorDeactivated(bytes32 indexed id);

    bytes32 constant AUDITOR_ID = keccak256("auditor-1");

    function setUp() public {
        attestor = vm.addr(attestorKey);
        vm.prank(owner);
        registry = new PlotRegistry(attestor);
        vm.warp(1_000_000);
    }

    // ---- helpers -------------------------------------------------------

    function _input() internal view returns (PlotRegistry.PlotInput memory) {
        return PlotRegistry.PlotInput({
            plotId: PLOT_ID,
            geoHash: keccak256("geo"),
            areaHa100: 1234,
            location: "Riau, Indonesia",
            verdict: PlotRegistry.Verdict.Review,
            riskScore: 42,
            evidenceHash: EVIDENCE,
            overrideReasonHash: REASON,
            registrant: relayer,
            nonce: 1,
            deadline: block.timestamp + 1 hours
        });
    }

    function _sign(uint256 key, PlotRegistry.PlotInput memory input) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, registry.plotDigest(input));
        return abi.encodePacked(r, s, v);
    }

    /// Signs `signed`, submits `submitted` as `relayer`, expects InvalidSigner.
    function _expectTamperRejected(PlotRegistry.PlotInput memory signed, PlotRegistry.PlotInput memory submitted)
        internal
    {
        bytes memory sig = _sign(attestorKey, signed);
        vm.prank(relayer);
        vm.expectRevert(PlotRegistry.InvalidSigner.selector);
        registry.registerPlot(submitted, sig);
    }

    // ---- happy paths ---------------------------------------------------

    function test_validSignature_registersReview() public {
        PlotRegistry.PlotInput memory i = _input();
        bytes memory sig = _sign(attestorKey, i);

        vm.expectEmit(true, true, false, true);
        emit OverrideRecorded(PLOT_ID, attestor, REASON);
        vm.prank(relayer);
        registry.registerPlot(i, sig);

        PlotRegistry.Plot memory p = registry.getPlot(PLOT_ID);
        assertTrue(p.exists);
        assertEq(p.geoHash, i.geoHash);
        assertEq(p.areaHa100, 1234);
        assertEq(p.location, "Riau, Indonesia");
        assertEq(p.registrant, relayer);
        assertEq(uint8(p.verdict), uint8(PlotRegistry.Verdict.Review));
        assertEq(p.riskScore, 42);
        assertEq(p.evidenceHash, EVIDENCE);
        assertEq(p.overrideReasonHash, REASON);
        assertEq(p.registeredAt, uint64(block.timestamp));
        assertTrue(registry.plotExists(PLOT_ID));
        assertEq(registry.plotCount(), 1);
        assertEq(registry.plotIdAt(0), PLOT_ID);
    }

    function test_pass_dropsOverrideHash() public {
        PlotRegistry.PlotInput memory i = _input();
        i.verdict = PlotRegistry.Verdict.Pass;
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(relayer);
        registry.registerPlot(i, sig);
        assertEq(registry.getPlot(PLOT_ID).overrideReasonHash, bytes32(0));
    }

    function test_anyoneMayRelay_whenRegistrantZero() public {
        PlotRegistry.PlotInput memory i = _input();
        i.registrant = address(0);
        bytes memory sig = _sign(attestorKey, i);
        address stranger = address(0x5712);
        vm.prank(stranger);
        registry.registerPlot(i, sig);
        assertEq(registry.getPlot(PLOT_ID).registrant, stranger);
    }

    function test_registrantBound_wrongCallerReverts() public {
        PlotRegistry.PlotInput memory i = _input();
        bytes memory sig = _sign(attestorKey, i);
        address stranger = address(0x5712);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.NotRegistrant.selector, stranger, relayer));
        registry.registerPlot(i, sig);
    }

    function test_deadlineBoundaryInclusive() public {
        PlotRegistry.PlotInput memory i = _input();
        i.deadline = block.timestamp;
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(relayer);
        registry.registerPlot(i, sig);
    }

    // ---- rejections ----------------------------------------------------

    function test_wrongSigner_reverts() public {
        PlotRegistry.PlotInput memory i = _input();
        bytes memory sig = _sign(0xBAD, i);
        vm.prank(relayer);
        vm.expectRevert(PlotRegistry.InvalidSigner.selector);
        registry.registerPlot(i, sig);
    }

    function test_garbageSignature_reverts() public {
        PlotRegistry.PlotInput memory i = _input();
        vm.prank(relayer);
        vm.expectRevert(PlotRegistry.InvalidSigner.selector);
        registry.registerPlot(i, hex"1234");
    }

    function test_expired_reverts() public {
        PlotRegistry.PlotInput memory i = _input();
        bytes memory sig = _sign(attestorKey, i);
        vm.warp(i.deadline + 1);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.SignatureExpired.selector, i.deadline));
        registry.registerPlot(i, sig);
    }

    function test_replay_sameInput_reverts() public {
        PlotRegistry.PlotInput memory i = _input();
        bytes memory sig = _sign(attestorKey, i);
        vm.startPrank(relayer);
        registry.registerPlot(i, sig);
        // plotId now exists
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.PlotAlreadyExists.selector, PLOT_ID));
        registry.registerPlot(i, sig);
        vm.stopPrank();
    }

    function test_replay_nonceReuseOnDifferentPlot_reverts() public {
        PlotRegistry.PlotInput memory a = _input();
        registerWith(a);
        PlotRegistry.PlotInput memory b = _input();
        b.plotId = keccak256("plot-2"); // new plot, SAME nonce, validly signed
        bytes memory sig = _sign(attestorKey, b);
        bytes32 digest = registry.plotDigest(b);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.SignatureReplayed.selector, digest));
        registry.registerPlot(b, sig);
    }

    function registerWith(PlotRegistry.PlotInput memory i) internal {
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(relayer);
        registry.registerPlot(i, sig);
    }

    function test_tamper_plotId() public {
        PlotRegistry.PlotInput memory s = _input();
        PlotRegistry.PlotInput memory t = _input();
        t.plotId = keccak256("other");
        _expectTamperRejected(s, t);
    }

    function test_tamper_geoHash() public {
        PlotRegistry.PlotInput memory t = _input();
        t.geoHash = keccak256("other");
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_areaHa100() public {
        PlotRegistry.PlotInput memory t = _input();
        t.areaHa100 = 1235;
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_location() public {
        PlotRegistry.PlotInput memory t = _input();
        t.location = "Kalimantan";
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_verdict() public {
        PlotRegistry.PlotInput memory t = _input();
        t.verdict = PlotRegistry.Verdict.Pass; // Review -> Pass passes business rules
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_riskScore() public {
        PlotRegistry.PlotInput memory t = _input();
        t.riskScore = 43;
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_evidenceHash() public {
        PlotRegistry.PlotInput memory t = _input();
        t.evidenceHash = keccak256("other");
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_overrideReasonHash() public {
        PlotRegistry.PlotInput memory t = _input();
        t.overrideReasonHash = keccak256("other reason");
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_registrant() public {
        PlotRegistry.PlotInput memory t = _input();
        t.registrant = address(0); // widening "only relayer" to "anyone" is rejected
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_nonce() public {
        PlotRegistry.PlotInput memory t = _input();
        t.nonce = 2;
        _expectTamperRejected(_input(), t);
    }

    function test_tamper_deadline() public {
        PlotRegistry.PlotInput memory t = _input();
        t.deadline += 1;
        _expectTamperRejected(_input(), t);
    }

    function test_fail_reverts_evenWhenSigned() public {
        PlotRegistry.PlotInput memory i = _input();
        i.verdict = PlotRegistry.Verdict.Fail;
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.VerdictFailed.selector, PLOT_ID));
        registry.registerPlot(i, sig);
    }

    function test_review_withoutOverride_reverts_evenWhenSigned() public {
        PlotRegistry.PlotInput memory i = _input();
        i.overrideReasonHash = bytes32(0);
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.OverrideRequired.selector, PLOT_ID));
        registry.registerPlot(i, sig);
    }

    function test_riskScore_bounds() public {
        PlotRegistry.PlotInput memory i = _input();
        i.riskScore = 100;
        registerWith(i);

        PlotRegistry.PlotInput memory j = _input();
        j.plotId = keccak256("plot-2");
        j.nonce = 2;
        j.riskScore = 101;
        bytes memory sig = _sign(attestorKey, j);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.InvalidRiskScore.selector, uint16(101)));
        registry.registerPlot(j, sig);

        PlotRegistry.PlotInput memory k = _input();
        k.plotId = keccak256("plot-3");
        k.nonce = 3;
        k.riskScore = 0;
        registerWith(k);
        assertEq(registry.plotCount(), 2);
    }

    function test_getPlot_missingReverts() public {
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.PlotNotFound.selector, PLOT_ID));
        registry.getPlot(PLOT_ID);
    }

    // ---- attestor admin ------------------------------------------------

    function test_constructor_zeroAttestorReverts() public {
        vm.expectRevert(PlotRegistry.InvalidAttestor.selector);
        new PlotRegistry(address(0));
    }

    function test_setAttestor_ownerOnly() public {
        address next = address(0x9999);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.NotOwner.selector, relayer));
        registry.setAttestor(next);

        vm.expectEmit(true, true, false, false);
        emit AttestorSet(attestor, next);
        vm.prank(owner);
        registry.setAttestor(next);
        assertEq(registry.attestor(), next);

        vm.prank(owner);
        vm.expectRevert(PlotRegistry.InvalidAttestor.selector);
        registry.setAttestor(address(0));
    }

    function test_rotation_oldKeyRejected_newKeyAccepted() public {
        uint256 newKey = 0xB0B;
        vm.prank(owner);
        registry.setAttestor(vm.addr(newKey));

        PlotRegistry.PlotInput memory i = _input();
        bytes memory oldSig = _sign(attestorKey, i);
        vm.prank(relayer);
        vm.expectRevert(PlotRegistry.InvalidSigner.selector);
        registry.registerPlot(i, oldSig);

        bytes memory newSig = _sign(newKey, i);
        vm.prank(relayer);
        registry.registerPlot(i, newSig);
    }

    function test_domain() public view {
        (, string memory name, string memory version, uint256 chainId, address vc,,) = registry.eip712Domain();
        assertEq(name, "GeoTracePlotRegistry");
        assertEq(version, "1");
        assertEq(chainId, block.chainid);
        assertEq(vc, address(registry));
    }

    // ---- auditor registry (addenda 2/5/6: real auditor role) -----------

    function test_addAuditor_ownerOnly() public {
        bytes memory key = hex"02aaaa0001";
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.NotOwner.selector, relayer));
        registry.addAuditor(AUDITOR_ID, key);

        vm.expectEmit(true, false, false, true);
        emit AuditorAdded(AUDITOR_ID, key);
        vm.prank(owner);
        registry.addAuditor(AUDITOR_ID, key);

        (bytes memory stored, bool active) = registry.auditor(AUDITOR_ID);
        assertEq(stored, key);
        assertTrue(active);
    }

    function test_addAuditor_emptyKeyReverts() public {
        vm.prank(owner);
        vm.expectRevert(PlotRegistry.InvalidAuditorKey.selector);
        registry.addAuditor(AUDITOR_ID, "");
    }

    function test_deactivateAuditor_ownerOnly() public {
        bytes memory key = hex"02aaaa0001";
        vm.prank(owner);
        registry.addAuditor(AUDITOR_ID, key);

        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.NotOwner.selector, relayer));
        registry.deactivateAuditor(AUDITOR_ID);
        (, bool active) = registry.auditor(AUDITOR_ID);
        assertTrue(active);
    }

    function test_deactivateAuditor_readFlagAndEvent() public {
        bytes memory key = hex"02aaaa0001";
        vm.prank(owner);
        registry.addAuditor(AUDITOR_ID, key);

        vm.expectEmit(true, false, false, false);
        emit AuditorDeactivated(AUDITOR_ID);
        vm.prank(owner);
        registry.deactivateAuditor(AUDITOR_ID);

        (bytes memory stored, bool active) = registry.auditor(AUDITOR_ID);
        assertEq(stored, key);
        assertFalse(active);
    }

    function test_addAuditor_reactivatesWithNewKey() public {
        bytes memory oldKey = hex"02aaaa0001";
        bytes memory newKey = hex"03bbbb0002";
        vm.startPrank(owner);
        registry.addAuditor(AUDITOR_ID, oldKey);
        registry.deactivateAuditor(AUDITOR_ID);
        registry.addAuditor(AUDITOR_ID, newKey);
        vm.stopPrank();
        (bytes memory stored, bool active) = registry.auditor(AUDITOR_ID);
        assertEq(stored, newKey);
        assertTrue(active);
    }

    function test_deactivateAuditor_unknownReverts() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.AuditorNotFound.selector, AUDITOR_ID));
        registry.deactivateAuditor(AUDITOR_ID);
    }

    // ---- fuzz ----------------------------------------------------------

    function testFuzz_validSignatureAlwaysRegisters(
        bytes32 plotId,
        bytes32 geoHash,
        uint32 area,
        string calldata location,
        bool review,
        uint16 risk,
        bytes32 evidence,
        bytes32 reason,
        uint256 nonce,
        address caller
    ) public {
        vm.assume(caller != address(0));
        risk = uint16(bound(risk, 0, 100));
        if (review && reason == bytes32(0)) reason = bytes32(uint256(1));
        PlotRegistry.PlotInput memory i = PlotRegistry.PlotInput({
            plotId: plotId,
            geoHash: geoHash,
            areaHa100: area,
            location: location,
            verdict: review ? PlotRegistry.Verdict.Review : PlotRegistry.Verdict.Pass,
            riskScore: risk,
            evidenceHash: evidence,
            overrideReasonHash: reason,
            registrant: address(0),
            nonce: nonce,
            deadline: block.timestamp + 1
        });
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(caller);
        registry.registerPlot(i, sig);
        PlotRegistry.Plot memory p = registry.getPlot(plotId);
        assertEq(p.geoHash, geoHash);
        assertEq(p.location, location);
        assertEq(p.riskScore, risk);
        assertEq(p.registrant, caller);
    }

    function testFuzz_wrongKeyAlwaysRejected(uint256 key, uint16 risk) public {
        key = bound(key, 1, type(uint128).max);
        vm.assume(key != attestorKey);
        PlotRegistry.PlotInput memory i = _input();
        i.riskScore = uint16(bound(risk, 0, 100));
        bytes memory sig = _sign(key, i);
        vm.prank(relayer);
        vm.expectRevert(PlotRegistry.InvalidSigner.selector);
        registry.registerPlot(i, sig);
    }

    function testFuzz_riskScoreAbove100Reverts(uint16 risk) public {
        risk = uint16(bound(risk, 101, type(uint16).max));
        PlotRegistry.PlotInput memory i = _input();
        i.riskScore = risk;
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.InvalidRiskScore.selector, risk));
        registry.registerPlot(i, sig);
    }

    function testFuzz_corruptedSignatureRejected(uint256 byteIndex, uint8 xorMask) public {
        vm.assume(xorMask != 0);
        PlotRegistry.PlotInput memory i = _input();
        bytes memory sig = _sign(attestorKey, i);
        byteIndex = bound(byteIndex, 0, 63); // r and s
        sig[byteIndex] = bytes1(uint8(sig[byteIndex]) ^ xorMask);
        vm.prank(relayer);
        vm.expectRevert(PlotRegistry.InvalidSigner.selector);
        registry.registerPlot(i, sig);
    }

    function testFuzz_expiredAlwaysReverts(uint256 deadline) public {
        deadline = bound(deadline, 0, block.timestamp - 1);
        PlotRegistry.PlotInput memory i = _input();
        i.deadline = deadline;
        bytes memory sig = _sign(attestorKey, i);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(PlotRegistry.SignatureExpired.selector, deadline));
        registry.registerPlot(i, sig);
    }
}
