// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PlotRegistry} from "../src/PlotRegistry.sol";
import {AttestationLedger} from "../src/AttestationLedger.sol";

/// Hard-coded output of a viem signTypedData run against the current EIP-712
/// type hashes (regenerated 16 Dec 2026 after the minimum-public-data change).
/// If this fails after changing a typehash/domain, regenerate the vector and
/// update the constants below, and tell the backend/JS agents.
contract VectorsTest is Test {
    address constant ATTESTOR = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266; // anvil key #0 (public)
    address constant APPROVER = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8; // anvil key #1 (public)
    address constant REGISTRY = 0x1111111111111111111111111111111111111111;
    address constant LEDGER = 0x2222222222222222222222222222222222222222;

    bytes32 constant HASH = 0xd464fd3151153ca831ffc6c7d2304a8a248477455fbf46635275c26bdf6b7d73;
    bytes32 constant SHIP_HASH = 0xca1f5c6d0848b504190e6aa5d570a990785f8d6463b342f89f086741fa4c1826;
    uint256 constant DEADLINE = 4102444800;

    PlotRegistry registry;
    AttestationLedger ledger;

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        deployCodeTo("PlotRegistry.sol:PlotRegistry", abi.encode(ATTESTOR), REGISTRY);
        deployCodeTo("AttestationLedger.sol:AttestationLedger", abi.encode(REGISTRY), LEDGER);
        registry = PlotRegistry(REGISTRY);
        ledger = AttestationLedger(LEDGER);
        ledger.addApprover(APPROVER);
    }

    function _plot() internal pure returns (PlotRegistry.PlotInput memory) {
        return PlotRegistry.PlotInput({
            plotId: 0x551b14fdc96814de8435aee78aefaf8be2c597a3367c20ef311ffe199e3370a8,
            geoHash: 0x5baf6d0d25648f8f082c7665f92659e68e2ca90f2aeebc9b605d67380e28355b,
            areaHa100: 1234,
            location: "Riau, Indonesia",
            verdict: PlotRegistry.Verdict.Review,
            riskScore: 42,
            evidenceHash: 0x55731115920ccbd5103cb76c5a6c0ba6e7dd6da6eb8d641a0f69e397a1921553,
            overrideReasonHash: 0xcc07e0940ad02bed0c21cb3d990b2a8642b7d5239721198e2140a10ea4c32a5c,
            registrant: address(0),
            nonce: 7,
            deadline: DEADLINE
        });
    }

    function test_viemPlotVector() public {
        PlotRegistry.PlotInput memory i = _plot();
        assertEq(registry.plotDigest(i), 0x502e3202edd5349be09db428f0e8eebcd7c090d4a3ea6a0e4a0d9a1888e07043);
        bytes memory sig =
            hex"f792fd6804a424a08c551a0bb411e9a64282558da619143815af177bf3b009f02817f41e79f9bb98fd568aea8ef0d0ffea3d4509a9834a6f03d62067cecaa7b11c";
        registry.registerPlot(i, sig);
        assertTrue(registry.plotExists(i.plotId));
    }

    function test_viemDossierVector() public {
        assertEq(
            ledger.dossierDigest(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, DEADLINE),
            0x09520abfb34c4b1a07c6659c6d4968583058eb389bde68b4f17a71f2ae366e94
        );
        assertEq(
            ledger.approvalDigest(HASH, APPROVER, DEADLINE),
            0x950a9ced35722da34c88b5ae1a7640bbb676ebdc201a91bdf3c8ddc27341a022
        );
        bytes memory sig =
            hex"d57fb572bcc4f561820aefcb6e313306d6d004927e9e5824e7cf020af135b7bf5b4c7721522d1593d758017575e7906d846b28e8d69dc976967bab23e191b1371b";
        bytes memory approvalSig =
            hex"1f05a3dca5d6a2bb5bd00303857e25a116ef18de3856f29acd944c94b05acbcf3bb9593b045c66b6e0f37eb4a249152fab5f3fff93a150dad2571d0a091d07631b";
        AttestationLedger.Approval memory approval =
            AttestationLedger.Approval({approver: APPROVER, deadline: DEADLINE, signature: approvalSig});
        ledger.anchor(HASH, SHIP_HASH, AttestationLedger.Verdict.Pass, DEADLINE, approval, sig);
        (bool exists, address signer,, bytes32 shipHash, uint8 verdict) = ledger.verify(HASH);
        assertTrue(exists);
        assertEq(signer, ATTESTOR);
        assertEq(shipHash, SHIP_HASH);
        assertEq(verdict, 0);
    }
}
