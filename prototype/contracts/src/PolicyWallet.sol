// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EUDRVerdictVerifier} from "./EUDRVerdictVerifier.sol";
import {Escrow} from "./Escrow.sol";

/// @dev ERC-4337 v0.7 packed user operation (field layout only; no dependency on the account-abstraction repo).
struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

/// @notice "Policy wallet": an ERC-4337 style smart account that moves escrowed funds only when the
/// settlement is covered by a valid oracle `EUDRComplianceVerdict`. NOT an implementation of any ERC
/// named "ERC-8196" (no such spec was located). It does no GIS; it checks one ECDSA signature plus policy.
///
/// Policy: oracle key and payee whitelist are fixed at construction. The only mutable policy element is
/// `epochValid`, which the owner flips to supersede a dataset epoch (section 3.2.4 of the outline).
/// The ERC-4337 validation-phase storage rules were not audited against a public bundler (prototype).
contract PolicyWallet is EUDRVerdictVerifier {
    struct Settlement {
        bytes32 escrowId;
        address payee;
        uint256 amount;
        bytes32 evidenceHash;
    }

    address public immutable entryPoint;
    address public immutable owner;
    Escrow public immutable escrow;

    mapping(address => bool) public payeeWhitelisted;
    mapping(uint64 => bool) public epochValid;
    mapping(bytes32 => bool) public consumed;

    event Settled(bytes32 indexed payloadHash, bytes32 indexed escrowId, address indexed payee, uint256 amount);
    event EpochSet(uint64 indexed epoch, bool valid);

    error NotEntryPoint(address caller);
    error NotOwnerOrEntryPoint(address caller);
    error InvalidOwnerSignature();
    error UnsupportedCall(bytes4 selector);
    error InvalidEUDRVerification();
    error StaleAttestation(uint64 expiry, uint256 nowTs);
    error SupersededDatasetEpoch(uint64 epoch);
    error UnauthorizedPayee(address payee);
    error AttestationReplay(bytes32 payloadHash);
    error VerdictNotPass(uint8 verdict);
    error PayloadHashMismatch(bytes32 expected, bytes32 given);
    error PrefundFailed();

    constructor(
        address entryPoint_,
        address owner_,
        address oracle_,
        address[] memory payees,
        uint64[] memory epochs
    ) EUDRVerdictVerifier(oracle_) {
        entryPoint = entryPoint_;
        owner = owner_;
        escrow = new Escrow(address(this));
        for (uint256 i; i < payees.length; i++) {
            payeeWhitelisted[payees[i]] = true;
        }
        for (uint256 i; i < epochs.length; i++) {
            epochValid[epochs[i]] = true;
            emit EpochSet(epochs[i], true);
        }
    }

    receive() external payable {}

    function setEpochValid(uint64 epoch, bool valid) external {
        if (msg.sender != owner) revert NotOwnerOrEntryPoint(msg.sender);
        epochValid[epoch] = valid;
        emit EpochSet(epoch, valid);
    }

    /// @notice Policy check. Order is fixed so that each failure mode has one exact error:
    /// verdict, expiry, epoch, payee, payload binding, replay, then the signature (the only costly step).
    function checkPolicy(Settlement calldata s, EUDRComplianceVerdict calldata v, bytes calldata oracleSig)
        public
        view
    {
        if (v.verdict != Verdict.Pass) revert VerdictNotPass(uint8(v.verdict));
        if (block.timestamp > v.expiry) revert StaleAttestation(v.expiry, block.timestamp);
        if (!epochValid[v.datasetEpoch]) revert SupersededDatasetEpoch(v.datasetEpoch);
        if (!payeeWhitelisted[s.payee]) revert UnauthorizedPayee(s.payee);
        bytes32 expected = payloadHashOf(s.evidenceHash, s.escrowId, s.payee, s.amount);
        if (v.payloadHash != expected) revert PayloadHashMismatch(expected, v.payloadHash);
        if (consumed[v.payloadHash]) revert AttestationReplay(v.payloadHash);
        if (!isValidVerdictSignature(v, oracleSig)) revert InvalidEUDRVerification();
    }

    /// @notice Execute a settlement. Callable by the EntryPoint (userOp path) or the owner directly.
    function settle(Settlement calldata s, EUDRComplianceVerdict calldata v, bytes calldata oracleSig) external {
        if (msg.sender != entryPoint && msg.sender != owner) revert NotOwnerOrEntryPoint(msg.sender);
        checkPolicy(s, v, oracleSig);
        consumed[v.payloadHash] = true;
        escrow.release(s.escrowId, s.payee, s.amount);
        emit Settled(v.payloadHash, s.escrowId, s.payee, s.amount);
    }

    /// @notice ERC-4337 validation. userOp.callData must be `settle(...)`; the policy is enforced here,
    /// so a non-compliant settlement is rejected before execution. userOp.signature is the owner's
    /// signature over userOpHash (EIP-191 prefixed).
    function validateUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        returns (uint256 validationData)
    {
        if (msg.sender != entryPoint) revert NotEntryPoint(msg.sender);
        bytes4 sel = bytes4(userOp.callData[:4]);
        if (sel != this.settle.selector) revert UnsupportedCall(sel);
        bytes32 h = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", userOpHash));
        (address rec, ECDSA.RecoverError err,) = ECDSA.tryRecover(h, userOp.signature);
        if (err != ECDSA.RecoverError.NoError || rec != owner) revert InvalidOwnerSignature();
        (Settlement memory s, EUDRComplianceVerdict memory v, bytes memory sig) =
            abi.decode(userOp.callData[4:], (Settlement, EUDRComplianceVerdict, bytes));
        this.checkPolicy(s, v, sig);
        if (missingAccountFunds > 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            if (!ok) revert PrefundFailed();
        }
        return 0;
    }
}
