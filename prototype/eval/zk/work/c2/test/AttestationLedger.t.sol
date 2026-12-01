// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PlotRegistry} from "../src/PlotRegistry.sol";
import {AttestationLedger} from "../src/AttestationLedger.sol";

contract AttestationLedgerTest is Test {
    PlotRegistry registry;
    AttestationLedger ledger;

    uint256 attestorKey = 0xA11CE;
    address attestor;
    address relayer = address(0xCAFE);
    address owner = address(0x0DD);

    bytes32 constant HASH = keccak256("dossier-bytes");
    string constant SHIPMENT = "SHP-EU-2026-009";
    string constant VERDICT = "compliant";

    function setUp() public {
        attestor = vm.addr(attestorKey);
        vm.prank(owner);
        registry = new PlotRegistry(attestor);
        ledger = new AttestationLedger(address(registry));
        vm.warp(1_000_000);
    }

    function _sign(uint256 key, bytes32 h, string memory ship, string memory verdict, uint256 count, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, ledger.dossierDigest(h, ship, verdict, count, deadline));
        return abi.encodePacked(r, s, v);
    }

    function _good() internal view returns (bytes memory) {
        return _sign(attestorKey, HASH, SHIPMENT, VERDICT, 3, block.timestamp + 1 hours);
    }

    function test_anchor_storesAttestation() public {
        bytes memory sig = _good();
        vm.prank(relayer);
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, block.timestamp + 1 hours, sig);

        (bool exists, address recordedSigner, uint64 timestamp, string memory shipmentId, string memory verdict) =
            ledger.verify(HASH);
        assertTrue(exists);
        assertEq(recordedSigner, attestor);
        assertEq(timestamp, uint64(block.timestamp));
        assertEq(shipmentId, SHIPMENT);
        assertEq(verdict, VERDICT);
        assertEq(ledger.attestationCount(), 1);
        assertEq(ledger.hashAt(0), HASH);
        assertEq(ledger.attestor(), attestor);
    }

    function test_anchor_duplicateReverts() public {
        bytes memory sig = _good();
        uint256 dl = block.timestamp + 1 hours;
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, dl, sig);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.AlreadyAttested.selector, HASH));
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, dl, sig);
    }

    function test_anchor_wrongSigner() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _sign(0xBAD, HASH, SHIPMENT, VERDICT, 3, dl);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, dl, sig);
    }

    function test_anchor_expired() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _sign(attestorKey, HASH, SHIPMENT, VERDICT, 3, dl);
        vm.warp(dl + 1);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.SignatureExpired.selector, dl));
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, dl, sig);
    }

    function test_anchor_tampered_eachField() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _sign(attestorKey, HASH, SHIPMENT, VERDICT, 3, dl);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(keccak256("other"), SHIPMENT, VERDICT, 3, dl, sig);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, "SHP-OTHER", VERDICT, 3, dl, sig);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIPMENT, "non-compliant", 3, dl, sig);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIPMENT, VERDICT, 4, dl, sig);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, dl + 1, sig);
        assertEq(ledger.attestationCount(), 0);
    }

    function test_anchor_followsRegistryAttestorRotation() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes memory oldSig = _sign(attestorKey, HASH, SHIPMENT, VERDICT, 3, dl);
        vm.prank(owner);
        registry.setAttestor(vm.addr(0xB0B));
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, dl, oldSig);
        bytes memory newSig = _sign(0xB0B, HASH, SHIPMENT, VERDICT, 3, dl);
        ledger.anchor(HASH, SHIPMENT, VERDICT, 3, dl, newSig);
    }

    function test_constructor_zeroRegistryReverts() public {
        vm.expectRevert(AttestationLedger.InvalidRegistry.selector);
        new AttestationLedger(address(0));
    }

    function testFuzz_validAnchorAlwaysWorks(
        bytes32 h,
        string calldata ship,
        string calldata verdict,
        uint256 count,
        address caller
    ) public {
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _sign(attestorKey, h, ship, verdict, count, dl);
        vm.prank(caller);
        ledger.anchor(h, ship, verdict, count, dl, sig);
        (bool exists,,, string memory s, string memory v) = ledger.verify(h);
        assertTrue(exists);
        assertEq(s, ship);
        assertEq(v, verdict);
    }

    function testFuzz_wrongKeyRejected(uint256 key, bytes32 h, uint256 count) public {
        key = bound(key, 1, type(uint128).max);
        vm.assume(key != attestorKey);
        uint256 dl = block.timestamp + 1;
        bytes memory sig = _sign(key, h, SHIPMENT, VERDICT, count, dl);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(h, SHIPMENT, VERDICT, count, dl, sig);
    }
}
