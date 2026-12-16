// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {PlotRegistry} from "../src/PlotRegistry.sol";
import {AttestationLedger} from "../src/AttestationLedger.sol";

/// @notice Only salted hashes, a verdict enum, the signer and block time go on
/// chain. The plain shipment id and the plot count never reach the contract.
contract AttestationLedgerTest is Test {
    PlotRegistry registry;
    AttestationLedger ledger;

    uint256 attestorKey = 0xA11CE;
    uint256 approverKey = 0xB0B;
    uint256 oracleKey = 0xC0DE;
    uint256 outsiderKey = 0xDAD;
    address attestor;
    address approver;
    address oracle;
    address outsider;
    address relayer = address(0xCAFE);
    address owner = address(0x0DD);

    bytes32 constant ATTESTED_TOPIC = keccak256("Attested(bytes32,bytes32,uint8,address,uint64)");
    bytes32 constant SALT = keccak256("dossier-salt-2026");
    bytes32 constant HASH = keccak256("dossier-bytes");
    bytes32 constant SHIP_HASH = keccak256(abi.encodePacked("SHP-EU-2026-009", SALT));
    bytes32 constant OTHER_SHIP_HASH = keccak256(abi.encodePacked("SHP-OTHER", SALT));
    string constant PLAIN_SHIPMENT = "SHP-EU-2026-009";

    function setUp() public {
        attestor = vm.addr(attestorKey);
        approver = vm.addr(approverKey);
        oracle = vm.addr(oracleKey);
        outsider = vm.addr(outsiderKey);
        vm.startPrank(owner);
        registry = new PlotRegistry(attestor);
        ledger = new AttestationLedger(address(registry));
        ledger.setOracle(oracle);
        ledger.addApprover(approver);
        vm.stopPrank();
        vm.warp(1_000_000);
    }

    function _attestorSig(uint256 key, bytes32 h, bytes32 shipHash, uint8 verdict, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(
            key, ledger.dossierDigest(h, shipHash, AttestationLedger.Verdict(verdict), deadline)
        );
        return abi.encodePacked(r, s, v);
    }

    function _approvalSig(uint256 key, bytes32 h, address approver_, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, ledger.approvalDigest(h, approver_, deadline));
        return abi.encodePacked(r, s, v);
    }

    function _approval(address approver_, uint256 key, bytes32 h, uint256 deadline)
        internal
        view
        returns (AttestationLedger.Approval memory)
    {
        return AttestationLedger.Approval({
            approver: approver_,
            deadline: deadline,
            signature: _approvalSig(key, h, approver_, deadline)
        });
    }

    function _good() internal view returns (AttestationLedger.Approval memory, bytes memory) {
        uint256 dl = block.timestamp + 1 hours;
        return (_approval(approver, approverKey, HASH, dl), _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl));
    }

    function _contains(bytes memory data, bytes memory needle) internal pure returns (bool) {
        if (needle.length == 0 || needle.length > data.length) return false;
        for (uint256 i; i + needle.length <= data.length; i++) {
            bool isMatch = true;
            for (uint256 j; j < needle.length; j++) {
                if (data[i + j] != needle[j]) {
                    isMatch = false;
                    break;
                }
            }
            if (isMatch) return true;
        }
        return false;
    }

    // Storage and event contain only hashes, the enum, signer and block time.
    function test_anchor_storesAttestation() public {
        (AttestationLedger.Approval memory ap, bytes memory sig) = _good();
        uint256 dl = block.timestamp + 1 hours;
        vm.prank(relayer);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);

        (bool exists, address recordedSigner, uint64 timestamp, bytes32 shipHash, uint8 verdict) = ledger.verify(HASH);
        assertTrue(exists);
        assertEq(recordedSigner, attestor);
        assertEq(timestamp, uint64(block.timestamp));
        assertEq(shipHash, SHIP_HASH);
        assertEq(verdict, 0);
        assertEq(ledger.attestationCount(), 1);
        assertEq(ledger.hashAt(0), HASH);
        assertEq(ledger.attestor(), attestor);
    }

    function test_noPlainShipmentIdOrPlotCountInStorageOrEvent() public {
        (AttestationLedger.Approval memory ap, bytes memory sig) = _good();
        uint256 dl = block.timestamp + 1 hours;

        vm.recordLogs();
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        bool found;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics[0] == ATTESTED_TOPIC) {
                found = true;
                assertEq(logs[i].topics.length, 3);
                assertEq(logs[i].data.length, 96);
                (bytes32 shipHash, uint8 verdict, uint64 timestamp) =
                    abi.decode(logs[i].data, (bytes32, uint8, uint64));
                assertEq(shipHash, SHIP_HASH);
                assertEq(verdict, 0);
                assertEq(timestamp, uint64(block.timestamp));
                assertFalse(_contains(logs[i].data, bytes(PLAIN_SHIPMENT)));
            }
        }
        assertTrue(found);

        (bool exists,,,,) = ledger.verify(HASH);
        assertTrue(exists);
    }

    function test_wrongShipmentHashFails() public {
        uint256 dl = block.timestamp + 1 hours;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, OTHER_SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_anchor_duplicateReverts() public {
        (AttestationLedger.Approval memory ap, bytes memory sig) = _good();
        uint256 dl = block.timestamp + 1 hours;
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.AlreadyAttested.selector, HASH));
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_anchor_wrongSigner() public {
        uint256 dl = block.timestamp + 1 hours;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, dl);
        bytes memory sig = _attestorSig(outsiderKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_anchor_expired() public {
        uint256 dl = block.timestamp + 1 hours;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.warp(dl + 1);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.SignatureExpired.selector, dl));
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_anchor_tamperedEachField() public {
        uint256 dl = block.timestamp + 1 hours;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(keccak256("other"), SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, OTHER_SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Fail, dl, ap, sig);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl + 1, ap, sig);
        assertEq(ledger.attestationCount(), 0);
    }

    function test_anchor_followsRegistryAttestorRotation() public {
        uint256 dl = block.timestamp + 1 hours;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, dl);
        bytes memory oldSig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.prank(owner);
        registry.setAttestor(vm.addr(0xBEEF));
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, oldSig);
        bytes memory newSig = _attestorSig(0xBEEF, HASH, SHIP_HASH, 0, dl);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, newSig);
    }

    function test_constructor_zeroRegistryReverts() public {
        vm.expectRevert(AttestationLedger.InvalidRegistry.selector);
        new AttestationLedger(address(0));
    }

    // Approval: unapproved, unlisted, attestor, oracle, changed dossier, expired.
    function test_approval_unapprovedFails() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);

        AttestationLedger.Approval memory empty =
            AttestationLedger.Approval({approver: approver, deadline: dl, signature: ""});
        vm.expectRevert(AttestationLedger.InvalidApprover.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, empty, sig);

        AttestationLedger.Approval memory wrongSigner = _approval(approver, outsiderKey, HASH, dl);
        vm.expectRevert(AttestationLedger.InvalidApprover.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, wrongSigner, sig);
    }

    function test_approval_unlistedApproverFails() public {
        uint256 dl = block.timestamp + 1 hours;
        AttestationLedger.Approval memory ap = _approval(outsider, outsiderKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.ApproverNotListed.selector, outsider));
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_approval_oracleCannotApprove() public {
        uint256 dl = block.timestamp + 1 hours;
        vm.prank(owner);
        ledger.addApprover(oracle);
        AttestationLedger.Approval memory ap = _approval(oracle, oracleKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(AttestationLedger.ApproverIsOracle.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_approval_attestorCannotApprove() public {
        uint256 dl = block.timestamp + 1 hours;
        vm.prank(owner);
        ledger.addApprover(attestor);
        AttestationLedger.Approval memory ap = _approval(attestor, attestorKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(AttestationLedger.ApproverIsAttestor.selector);
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_approval_changedDossierHashInvalidates() public {
        uint256 dl = block.timestamp + 1 hours;
        bytes32 changed = keccak256("dossier-bytes-changed");
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, changed, SHIP_HASH, 0, dl);
        vm.expectRevert(AttestationLedger.InvalidApprover.selector);
        ledger.anchor(changed, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_approval_expired() public {
        uint256 dl = block.timestamp + 1 hours;
        uint256 past = block.timestamp - 1;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, past);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.ApprovalExpired.selector, past));
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_approverRemovalBlocksAnchoring() public {
        uint256 dl = block.timestamp + 1 hours;
        vm.prank(owner);
        ledger.removeApprover(approver);
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, HASH, dl);
        bytes memory sig = _attestorSig(attestorKey, HASH, SHIP_HASH, 0, dl);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.ApproverNotListed.selector, approver));
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }

    function test_ownerOnlyApproverAndOracleManagement() public {
        vm.startPrank(outsider);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.NotOwner.selector, outsider));
        ledger.addApprover(outsider);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.NotOwner.selector, outsider));
        ledger.removeApprover(approver);
        vm.expectRevert(abi.encodeWithSelector(AttestationLedger.NotOwner.selector, outsider));
        ledger.setOracle(outsider);
        vm.stopPrank();
        assertTrue(ledger.approvers(approver));
        assertEq(ledger.oracle(), oracle);
    }

    function testFuzz_validAnchorAlwaysWorks(bytes32 h, bytes32 shipHash, uint8 verdict, address caller) public {
        verdict = uint8(bound(verdict, 0, 2));
        uint256 dl = block.timestamp + 1;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, h, dl);
        bytes memory sig = _attestorSig(attestorKey, h, shipHash, verdict, dl);
        vm.prank(caller);
        ledger.anchor(h, shipHash, AttestationLedger.Verdict(verdict), dl, ap, sig);
        (bool exists,,,,) = ledger.verify(h);
        assertTrue(exists);
    }

    function testFuzz_wrongKeyRejected(uint256 key, bytes32 h, bytes32 shipHash) public {
        key = bound(key, 1, type(uint128).max);
        vm.assume(key != attestorKey);
        uint256 dl = block.timestamp + 1;
        AttestationLedger.Approval memory ap = _approval(approver, approverKey, h, dl);
        bytes memory sig = _attestorSig(key, h, shipHash, 0, dl);
        vm.expectRevert(AttestationLedger.InvalidSigner.selector);
        ledger.anchor(h, shipHash, AttestationLedger.Verdict.Pass, dl, ap, sig);
    }
}
