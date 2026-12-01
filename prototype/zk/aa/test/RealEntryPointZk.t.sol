// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

import {Test, console2} from "forge-std/Test.sol";
import {EntryPoint} from "@aa/core/EntryPoint.sol";
import {PackedUserOperation as AAOp} from "@aa/interfaces/PackedUserOperation.sol";
import {PolicyWallet} from "@gt/PolicyWallet.sol";

/// PolicyWallet.settleWithProof through the REAL eth-infinitism v0.7.0 EntryPoint, real UltraHonk proof.
/// The verifier is deployed from the artifact built by prototype/contracts (it does not compile under via-IR,
/// stack too deep, so it cannot be compiled in this project). Local EVM (cancun), not a live network.
contract RealEntryPointZkTest is Test {
    uint256 ownerKey = 0xB0B;
    address owner;
    address mill = address(0xBEEF);
    address bundler = address(0xB00D);
    bytes32 constant ESCROW = keccak256("escrow-1");
    bytes32 constant RULESET = keccak256("EUDR-ID-HONESTY-1.0.0");
    EntryPoint ep;
    PolicyWallet wallet;
    bytes proof;
    bytes32[] pi;

    function setUp() public {
        vm.chainId(11155111);
        vm.warp(1_700_000_000);
        vm.txGasPrice(1 gwei);
        owner = vm.addr(ownerKey);
        ep = new EntryPoint();
        proof = vm.parseBytes(string.concat("0x", vm.readFile("../fixtures/aa_proof.hex")));
        bytes memory raw = vm.parseBytes(string.concat("0x", vm.readFile("../fixtures/aa_public_inputs.hex")));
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
        wallet = new PolicyWallet(address(ep), owner, address(0x0AC1E), payees, epochs, PolicyWallet.Params({rulesetVersion: RULESET, maxValidity: 1 days, rotationDelay: 2 days, refundDelay: 30 days}));
        uint256 gl = gasleft();
        address lib = deployCode("../../contracts/out/HonkVerifier.sol/ZKTranscriptLib.json");
        gl = gl - gasleft();
        string memory json = vm.readFile("../../contracts/out/HonkVerifier.sol/HonkVerifier.json");
        string memory obj = vm.parseJsonString(json, ".bytecode.object");
        // link ZKTranscriptLib: the placeholder is "__$<34 hex>$__" (40 chars) starting at byte 670 of the creation code
        bytes memory ob = bytes(obj);
        bytes memory addr = bytes(_hex20(lib));
        uint256 off = 2 + 670 * 2;
        for (uint256 i; i < 40; i++) ob[off + i] = addr[i];
        bytes memory code = vm.parseBytes(string(ob));
        address verifier;
        uint256 gv = gasleft();
        assembly {
            verifier := create(0, add(code, 32), mload(code))
        }
        gv = gv - gasleft();
        require(verifier != address(0), "verifier deploy failed");
        console2.log("ZKTranscriptLib deploy gas / runtime bytes     :", gl, lib.code.length);
        console2.log("HonkVerifier deploy gas / runtime bytes        :", gv, verifier.code.length);
        vm.startPrank(owner);
        wallet.setZkVerifier(verifier);
        wallet.setEpochRoot(uint64(uint256(pi[2])), pi[1]);
        wallet.registerPlot(pi[0], uint32(uint256(pi[3])));
        vm.stopPrank();
        wallet.escrow().fund{value: 10 ether}(ESCROW);
        vm.deal(bundler, 10 ether);
        ep.depositTo{value: 1 ether}(address(wallet));
    }

    function _hex20(address a) internal pure returns (string memory) {
        bytes memory h = "0123456789abcdef";
        bytes memory o = new bytes(40);
        uint160 x = uint160(a);
        for (uint256 i; i < 40; i++) o[39 - i] = h[(x >> (4 * i)) & 0xf];
        return string(o);
    }

    function _args() internal view returns (PolicyWallet.Settlement memory s, PolicyWallet.VerdictLite memory v) {
        s = PolicyWallet.Settlement({escrowId: ESCROW, payee: mill, amount: 2 ether, evidenceHash: bytes32(0)});
        v = PolicyWallet.VerdictLite({rulesetVersion: RULESET, expiry: uint64(block.timestamp + 1 hours)});
    }

    function _calldataGas(bytes memory data) internal pure returns (uint256 g) {
        for (uint256 i; i < data.length; i++) g += data[i] == 0 ? 4 : 16;
    }

    function test_realEntryPoint_settleWithProof() public {
        (PolicyWallet.Settlement memory s, PolicyWallet.VerdictLite memory v) = _args();
        AAOp memory op;
        op.sender = address(wallet);
        op.nonce = ep.getNonce(address(wallet), 0);
        op.callData = abi.encodeCall(PolicyWallet.settleWithProof, (s, v, proof, pi));
        op.accountGasLimits = bytes32((uint256(500_000) << 128) | uint256(5_000_000));
        op.preVerificationGas = 200_000;
        op.gasFees = bytes32((uint256(1 gwei) << 128) | uint256(1 gwei));
        bytes32 h = ep.getUserOpHash(op);
        (uint8 vv, bytes32 r, bytes32 ss) = vm.sign(ownerKey, keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h)));
        op.signature = abi.encodePacked(r, ss, vv);
        AAOp[] memory ops = new AAOp[](1);
        ops[0] = op;
        bytes memory cd = abi.encodeCall(ep.handleOps, (ops, payable(bundler)));
        vm.prank(bundler);
        uint256 g0 = gasleft();
        ep.handleOps(ops, payable(bundler));
        uint256 inner = g0 - gasleft();
        assertEq(mill.balance, 2 ether, "paid through the real EntryPoint on a ZK proof");
        console2.log("REAL_EP settleWithProof handleOps inner gas    :", inner);
        console2.log("REAL_EP estimated tx gas (21000+calldata+inner):", 21_000 + _calldataGas(cd) + inner);
        console2.log("REAL_EP calldata bytes                         :", cd.length);
    }
}
