// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PolicyWallet} from "../src/PolicyWallet.sol";
import {MockEntryPoint} from "../src/mocks/MockEntryPoint.sol";
import {HonkVerifier} from "../src/zk/HonkVerifier.sol";

/// ZK-EVAL chain stage: every cheating prover claim from soundness.json goes through settleWithProof.
/// Results are written as JSON lines to out/chain-results.jsonl.
contract CheatChain is Test {
    string constant OUTD = "../../out/";
    string constant RES = "../../out/chain-results.jsonl";
    uint256 ownerKey = 0xB0B;
    address owner;
    address mill = address(0xBEEF);
    bytes32 constant ESCROW = keccak256("escrow-1");
    bytes32 constant RULESET = keccak256("EUDR-ID-HONESTY-1.0.0");
    /// Dataset epoch of the committed tile tree (GFC-2025-v1.13), the same value the fixture public inputs carry.
    uint64 constant DATASET_EPOCH = 2025;
    HonkVerifier verifier;
    MockEntryPoint ep;
    bytes32[] ctl; // C00 public inputs

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        owner = vm.addr(ownerKey);
        ep = new MockEntryPoint(); // create nonce 1, so the honest wallet can sit at nonce 2 like in PolicyWalletZk.t.sol
        vm.setNonceUnsafe(address(this), 3);
        verifier = new HonkVerifier();
        ctl = _pi("C00");
    }

    function _unhex(string memory p) internal view returns (bytes memory) {
        return vm.parseBytes(string.concat("0x", vm.readFile(p)));
    }

    function _pi(string memory id) internal view returns (bytes32[] memory x) {
        bytes memory raw = _unhex(string.concat(OUTD, "chain/", id, ".pi"));
        x = new bytes32[](5);
        for (uint256 i; i < 5; i++) {
            bytes32 w;
            assembly {
                w := mload(add(add(raw, 32), mul(i, 32)))
            }
            x[i] = w;
        }
    }

    /// Wallet of the CURRENT PolicyWallet (areaClass registry, binding in the public inputs, 5 public inputs).
    function _wallet(uint64 epoch, bytes32 root, bytes32 c, uint8 areaClass) internal returns (PolicyWallet w) {
        return _walletEP(new MockEntryPoint(), epoch, root, c, areaClass);
    }

    function _walletEP(MockEntryPoint entry, uint64 epoch, bytes32 root, bytes32 c, uint8 areaClass) internal returns (PolicyWallet w) {
        address[] memory payees = new address[](1);
        payees[0] = mill;
        uint64[] memory epochs = new uint64[](1);
        epochs[0] = epoch;
        w = new PolicyWallet(
            address(entry), owner, address(0x0AC1E), payees, epochs,
            PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days})
        );
        vm.startPrank(owner);
        w.setZkVerifier(address(verifier));
        w.setEpochRoot(epoch, root);
        if (areaClass <= 3) w.registerPlot(c, areaClass);
        vm.stopPrank();
        w.escrow().fund{value: 10 ether}(ESCROW);
    }

    function _s() internal view returns (PolicyWallet.Settlement memory) {
        return PolicyWallet.Settlement({escrowId: ESCROW, payee: mill, amount: 4 ether, evidenceHash: bytes32(0)});
    }

    function _v() internal view returns (PolicyWallet.VerdictLite memory) {
        return PolicyWallet.VerdictLite({rulesetVersion: RULESET, expiry: uint64(block.timestamp + 1 hours)});
    }

    function _name(bytes4 sel) internal pure returns (string memory) {
        string[23] memory sigs = [
            "InvalidProof()", "WrongRoot(bytes32,bytes32)", "UnregisteredCommitment(bytes32)", "WrongAreaClass(uint256,uint8)", "WrongBinding(bytes32,bytes32)",
            "NullifierReplay(bytes32)", "SupersededDatasetEpoch(uint64)", "BadPublicInputs(uint256)", "EpochOutOfRange(uint256)",
            "UnauthorizedPayee(address)", "StaleAttestation(uint64,uint256)", "WrongRuleset(bytes32,bytes32)", "ZkVerifierNotSet()",
            "ProofLengthWrong()", "ProofLengthWrongWithLogN(uint256,uint256,uint256)", "PublicInputsLengthWrong()", "SumcheckFailed()",
            "ShpleminiFailed()", "ConsistencyCheckFailed()", "PointAtInfinity()", "ValueGeFieldOrder()", "ValueGeGroupOrder()", "ValueGeLimbMax()"
        ];
        for (uint256 i; i < sigs.length; i++) {
            if (bytes4(keccak256(bytes(sigs[i]))) == sel) return sigs[i];
        }
        return "unknown";
    }

    function _try(PolicyWallet w, bytes memory proof, bytes32[] memory x, uint256 gasLimit) internal returns (string memory res, uint256 used) {
        uint256 g = gasleft();
        vm.prank(owner);
        try w.settleWithProof{gas: gasLimit}(_s(), _v(), proof, x) {
            res = "ACCEPTED";
        } catch (bytes memory r) {
            res = r.length >= 4 ? _name(bytes4(r)) : "empty-revert";
        }
        used = g - gasleft();
    }

    function _tryV(bytes memory proof, bytes32[] memory x, uint256 gasLimit) internal view returns (string memory res, uint256 used) {
        uint256 g = gasleft();
        try verifier.verify{gas: gasLimit}(proof, x) returns (bool ok) {
            res = ok ? "verify=true" : "verify=false";
        } catch (bytes memory r) {
            res = r.length >= 4 ? _name(bytes4(r)) : "empty-revert(out of gas or precompile fail)";
        }
        used = g - gasleft();
    }

    function _line(string memory id, string memory strict, uint256 gStrict, string memory perm, uint256 gPerm, string memory direct, uint256 gDirect, string memory src) internal {
        string memory s = string.concat(
            '{"id":"', id, '","source":"', src, '","strict":"', strict, '","strictGas":', vm.toString(gStrict),
            ',"permissive":"', perm, '","permissiveGas":', vm.toString(gPerm), ',"verifierDirect":"', direct, '","verifierGas":', vm.toString(gDirect), "}"
        );
        vm.writeLine(RES, s);
    }

    /// every claim, three ways: strict wallet (only the honest plot registered), permissive wallet (the claim is registered
    /// and its root installed, so only the verifier can stop it), and the verifier alone.
    function test_cheats() public {
        vm.writeFile(RES, "");
        string[] memory ids = vm.parseJsonStringArray(vm.readFile(string.concat(OUTD, "chain/ids.json")), ".ids");
        for (uint256 k; k < ids.length; k++) {
            string memory id = ids[k];
            bytes32[] memory x = _pi(id);
            bytes memory proof = _unhex(string.concat(OUTD, "chain/", id, ".proof"));
            string memory src = vm.readFile(string.concat(OUTD, "chain/", id, ".meta"));
            PolicyWallet ws = _wallet(DATASET_EPOCH, ctl[1], ctl[0], uint8(uint256(ctl[3])));
            (string memory a, uint256 ga) = _try(ws, proof, x, 30_000_000);
            string memory b = "n/a (claim does not fit the registry types)";
            uint256 gb;
            if (uint256(x[2]) <= type(uint64).max && uint256(x[3]) <= 3 && x[1] != bytes32(0)) {
                PolicyWallet wp = _wallet(uint64(uint256(x[2])), x[1], x[0], uint8(uint256(x[3])));
                (b, gb) = _try(wp, proof, x, 30_000_000);
            }
            (string memory c, uint256 gc) = _tryV(proof, x, 30_000_000);
            _line(id, a, ga, b, gb, c, gc, src);
        }
    }
}

/// Proof level tests: byte flips, length games, non canonical public inputs, gas under tx gas limits and caps.
contract ProofAttacks is CheatChain {
    string constant RES2 = "../../out/proof-attacks.jsonl";

    function _w(string memory kind, string memory a, string memory b, uint256 g) internal {
        vm.writeLine(RES2, string.concat('{"kind":"', kind, '","what":"', a, '","result":"', b, '","gas":', vm.toString(g), "}"));
    }

    function _copy(bytes memory a) internal pure returns (bytes memory b) {
        b = bytes.concat(a);
    }

    function _honest() internal returns (PolicyWallet w, bytes memory proof, bytes32[] memory x) {
        // the committed fixture: its binding public input equals bindingOf(mill, 4 ether, ESCROW), which the wallet requires
        bytes memory raw = _unhex("../zk/fixtures/public_inputs.hex");
        x = new bytes32[](5);
        for (uint256 i; i < 5; i++) {
            bytes32 wd;
            assembly {
                wd := mload(add(add(raw, 32), mul(i, 32)))
            }
            x[i] = wd;
        }
        proof = _unhex("../zk/fixtures/proof.hex");
        // The binding also commits to address(wallet). The fixture was generated for the wallet that PolicyWalletZk.t.sol
        // deploys as the SECOND create of the default test contract, so put this wallet at the same address.
        uint64 n0 = vm.getNonce(address(this));
        vm.setNonceUnsafe(address(this), 2);
        w = _walletEP(ep, DATASET_EPOCH, x[1], x[0], uint8(uint256(x[3])));
        vm.setNonceUnsafe(address(this), n0);
    }

    function test_byteFlips() public {
        (, bytes memory proof, bytes32[] memory x) = _honest();
        uint256 n = proof.length;
        uint256 accepted;
        uint256 tried;
        uint256 burn;
        uint256 firstBurn = type(uint256).max;
        uint256 lastBurn;
        // positions: every 61st byte, plus all of the first 64 and the last 160 bytes (where the point encodings sit)
        for (uint256 pos; pos < n; pos++) {
            if (!(pos < 64 || pos >= n - 160 || pos % 61 == 0)) continue;
            bytes memory bad = _copy(proof);
            bad[pos] = bytes1(uint8(bad[pos]) ^ 0x01);
            (string memory r, uint256 g) = _tryV(bad, x, 5_000_000);
            tried++;
            if (keccak256(bytes(r)) == keccak256("verify=true")) {
                accepted++;
                _w("flip-accepted", vm.toString(pos), r, g);
            }
            if (g > 4_900_000) {
                burn++;
                if (pos < firstBurn) firstBurn = pos;
                lastBurn = pos;
            }
            if (pos < 4 || pos >= n - 4 || pos % 1829 == 0) _w("flip", string.concat("pos ", vm.toString(pos)), r, g);
        }
        _w("flip-summary", string.concat("tried ", vm.toString(tried), " accepted ", vm.toString(accepted), " burned the whole 5M cap ", vm.toString(burn), " first/last burning pos ", vm.toString(firstBurn), "/", vm.toString(lastBurn)), "done", 0);
    }

    function test_lengthAndCanonical() public {
        (PolicyWallet w, bytes memory proof, bytes32[] memory x) = _honest();
        uint256 n = proof.length;
        uint256[6] memory lens = [uint256(0), 1, n - 32, n - 1, n + 1, n + 32];
        for (uint256 i; i < 6; i++) {
            bytes memory p = new bytes(lens[i]);
            for (uint256 k; k < lens[i] && k < n; k++) p[k] = proof[k];
            (string memory r, uint256 g) = _tryV(p, x, 30_000_000);
            _w("length", string.concat("proof length ", vm.toString(lens[i]), " (honest ", vm.toString(n), ")"), r, g);
        }
        // honest proof and pi, the proof with one extra byte
        // non canonical public inputs: pi[i] + p
        uint256 P = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
        for (uint256 i; i < 5; i++) {
            bytes32[] memory y = new bytes32[](5);
            for (uint256 k; k < 5; k++) y[k] = x[k];
            y[i] = bytes32(uint256(x[i]) + P);
            (string memory r, uint256 g) = _tryV(proof, y, 30_000_000);
            _w("noncanonical", string.concat("pi[", vm.toString(i), "] + p, verifier only"), r, g);
        }
        // different wallet shares nothing: replay of the honest proof for another escrow and another wallet
        PolicyWallet w2 = _wallet(DATASET_EPOCH, x[1], x[0], uint8(uint256(x[3])));
        (string memory a1,) = _try(w, proof, x, 30_000_000);
        _w("replay", "same wallet, first use", a1, 0);
        (string memory a2,) = _try(w, proof, x, 30_000_000);
        _w("replay", "same wallet, same escrow, second use", a2, 0);
        (string memory a3,) = _try(w2, proof, x, 30_000_000);
        _w("replay", "other wallet that registered the same C (the binding public input commits to the wallet address, payee, amount and escrow)", a3, 0);
        // second escrow in the same wallet: new nullifier, same proof
        bytes32 e2 = keccak256("escrow-2");
        w.escrow().fund{value: 10 ether}(e2);
        vm.prank(owner);
        try w.settleWithProof(PolicyWallet.Settlement({escrowId: e2, payee: mill, amount: 1 ether, evidenceHash: bytes32(0)}), _v(), proof, x) {
            _w("replay", "same wallet, same plot C, a different escrow id (new nullifier, but the binding commits to the escrow id)", "ACCEPTED", 0);
        } catch (bytes memory r) {
            _w("replay", "same wallet, same plot C, a different escrow id", _name(bytes4(r)), 0);
        }
    }

    /// Gas under tx gas limits and under verifier caps for different kinds of bad proof.
    function test_gasGrief() public {
        (PolicyWallet w, bytes memory proof, bytes32[] memory x) = _honest();
        bytes memory flipLast = _copy(proof);
        flipLast[flipLast.length - 1] = bytes1(uint8(flipLast[flipLast.length - 1]) ^ 1);
        bytes memory flipMid = _copy(proof); // an evaluation inside the sumcheck part: well formed, wrong value
        flipMid[2000] = bytes1(uint8(flipMid[2000]) ^ 1);
        bytes memory zeros = new bytes(proof.length);
        bytes memory junk = new bytes(proof.length);
        for (uint256 i; i < junk.length; i++) junk[i] = bytes1(uint8(uint256(keccak256(abi.encode(i))) & 0xff));
        bytes[5] memory ps = [proof, flipLast, flipMid, zeros, junk];
        string[5] memory nm = ["valid proof", "last byte flipped (malformed point)", "byte 2000 flipped (well formed, wrong)", "all zero proof", "pseudo random bytes"];
        uint256[6] memory limits = [uint256(30_000_000), 16_777_216, 10_000_000, 5_000_000, 3_500_000, 2_800_000];
        for (uint256 a; a < 5; a++) {
            for (uint256 l; l < 6; l++) {
                uint256 snap = vm.snapshotState();
                (string memory r, uint256 g) = _try(w, ps[a], x, limits[l]);
                vm.revertToState(snap);
                _w("wallet-gas", string.concat(nm[a], " | tx gas limit ", vm.toString(limits[l])), r, g);
            }
            uint256[4] memory caps = [uint256(3_000_000), 3_500_000, 4_000_000, 5_000_000];
            for (uint256 c; c < 4; c++) {
                (string memory r, uint256 g) = _tryV(ps[a], x, caps[c]);
                _w("verifier-cap", string.concat(nm[a], " | verifier gas cap ", vm.toString(caps[c])), r, g);
            }
        }
        // minimum gas that still verifies the valid proof (direct verifier, then through the wallet)
        uint256 lo = 1_000_000;
        uint256 hi = 6_000_000;
        while (hi - lo > 1000) {
            uint256 mid = (lo + hi) / 2;
            (string memory r,) = _tryV(proof, x, mid);
            if (keccak256(bytes(r)) == keccak256("verify=true")) hi = mid; else lo = mid;
        }
        _w("min-gas", "verifier.verify valid proof, smallest gas stipend that succeeds (+-1000)", "verify=true", hi);
        lo = 1_000_000;
        hi = 8_000_000;
        while (hi - lo > 1000) {
            uint256 mid = (lo + hi) / 2;
            uint256 snap = vm.snapshotState();
            (string memory r,) = _try(w, proof, x, mid);
            vm.revertToState(snap);
            if (keccak256(bytes(r)) == keccak256("ACCEPTED")) hi = mid; else lo = mid;
        }
        _w("min-gas", "wallet.settleWithProof valid proof, smallest call gas that succeeds (+-1000)", "ACCEPTED", hi);
    }
}
