// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PlotRegistry} from "../src/PlotRegistry.sol";
import {AttestationLedger} from "../src/AttestationLedger.sol";

/// Hard-coded output of `node script/sign-example.mjs` (viem signTypedData).
/// If this fails after changing a typehash/domain, regenerate the vector with the script
/// and update the constants below — and tell the backend/JS agents.
contract VectorsTest is Test {
    address constant ATTESTOR = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266; // anvil key #0 (public)
    address constant REGISTRY = 0x1111111111111111111111111111111111111111;
    address constant LEDGER = 0x2222222222222222222222222222222222222222;

    PlotRegistry registry;
    AttestationLedger ledger;

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        deployCodeTo("PlotRegistry.sol:PlotRegistry", abi.encode(ATTESTOR), REGISTRY);
        deployCodeTo("AttestationLedger.sol:AttestationLedger", abi.encode(REGISTRY), LEDGER);
        registry = PlotRegistry(REGISTRY);
        ledger = AttestationLedger(LEDGER);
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
            deadline: 4102444800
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
        bytes32 h = 0xd464fd3151153ca831ffc6c7d2304a8a248477455fbf46635275c26bdf6b7d73;
        assertEq(
            ledger.dossierDigest(h, "SHP-EU-2026-009", "compliant", 3, 4102444800),
            0xe7588a7bedf717d2a7380e9dd9eab53eb0759731642e8ad918e62cc75a266898
        );
        bytes memory sig =
            hex"c465eaad76297587d36a4a6aec67841b72d1d1e0279a2d716037e1f3d340b9096c618e52fbecdbef0a4ad1b4ace6a0ddf2545e1dd1786a066e90f85fee0de13e1c";
        ledger.anchor(h, "SHP-EU-2026-009", "compliant", 3, 4102444800, sig);
        (bool exists, address signer,,,) = ledger.verify(h);
        assertTrue(exists);
        assertEq(signer, ATTESTOR);
    }
}
