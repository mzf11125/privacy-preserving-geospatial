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
/// settlement is covered by a valid oracle `EUDRComplianceVerdict`. It is a policy wallet of this project
/// and implements no published ERC interface. It does no GIS; it checks one ECDSA signature plus policy.
///
/// Policy:
///  - payee whitelist: fixed at construction.
///  - dataset epochs: one way. An epoch can be superseded (disabled) at any time, immediately. A new epoch can
///    be enabled only if it is higher than every epoch ever seen, so a superseded epoch can never come back (F4).
///  - oracle key and pinned ruleset version: change only through a timelocked rotation the owner proposes,
///    waits `rotationDelay`, then activates. The owner can cancel (F3).
///  - maximum validity window: a verdict whose expiry is more than `maxValidity` seconds ahead is refused (F3).
///  - Escrow refund path to the payer after a deadline (F3).
/// ERC-4337 validation: expiry is returned as `validUntil` inside validationData, so validateUserOp does not
/// read block.timestamp (ERC-7562 rule OP-011, finding F2). The direct `settle` path re-checks time itself.
/// Not tested on a public bundler or a testnet (prototype).
contract PolicyWallet is EUDRVerdictVerifier {
    struct Settlement {
        bytes32 escrowId;
        address payee;
        uint256 amount;
        bytes32 evidenceHash;
    }

    struct Params {
        bytes32 rulesetVersion; // the only ruleset the wallet accepts (changes via timelocked rotation)
        uint64 maxValidity; // seconds: max distance between now and a verdict's expiry
        uint64 rotationDelay; // seconds between proposing and activating a new oracle key
        uint64 refundDelay; // seconds after first funding before the payer may take an escrow back
    }

    struct PendingRotation {
        address oracle;
        bytes32 rulesetVersion;
        uint64 eta; // 0 = nothing pending
    }

    address public immutable entryPoint;
    address public immutable owner;
    Escrow public immutable escrow;
    uint64 public immutable maxValidity;
    uint64 public immutable rotationDelay;

    bytes32 public rulesetVersion;
    uint64 public highestEpoch;
    PendingRotation public pendingRotation;

    mapping(address => bool) public payeeWhitelisted;
    mapping(uint64 => bool) public epochValid;
    mapping(bytes32 => bool) public consumed;

    event Settled(bytes32 indexed payloadHash, bytes32 indexed escrowId, address indexed payee, uint256 amount);
    event EpochSet(uint64 indexed epoch, bool valid);
    event RotationProposed(address indexed oracle, bytes32 rulesetVersion, uint64 eta);
    event RotationActivated(address indexed oracle, bytes32 rulesetVersion);
    event RotationCancelled();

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
    error NotOwner(address caller);
    error ZeroAddress();
    error WrongRuleset(bytes32 given, bytes32 pinned);
    error ValidityWindowTooLong(uint64 expiry, uint256 maxAllowed);
    error EpochNotNewer(uint64 epoch, uint64 highest);
    error NoRotationPending();
    error RotationNotReady(uint64 eta, uint256 nowTs);

    constructor(
        address entryPoint_,
        address owner_,
        address oracle_,
        address[] memory payees,
        uint64[] memory epochs,
        Params memory params
    ) EUDRVerdictVerifier(oracle_) {
        if (entryPoint_ == address(0) || owner_ == address(0) || oracle_ == address(0)) revert ZeroAddress();
        entryPoint = entryPoint_;
        owner = owner_;
        maxValidity = params.maxValidity;
        rotationDelay = params.rotationDelay;
        rulesetVersion = params.rulesetVersion;
        escrow = new Escrow(address(this), params.refundDelay);
        for (uint256 i; i < payees.length; i++) {
            payeeWhitelisted[payees[i]] = true;
        }
        uint64 top;
        for (uint256 i; i < epochs.length; i++) {
            epochValid[epochs[i]] = true;
            if (epochs[i] > top) top = epochs[i];
            emit EpochSet(epochs[i], true);
        }
        highestEpoch = top;
    }

    receive() external payable {}

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        _;
    }

    /// @notice Supersede an epoch. Immediate and irreversible: also the emergency stop for every verdict of that epoch.
    function supersedeEpoch(uint64 epoch) external onlyOwner {
        epochValid[epoch] = false;
        emit EpochSet(epoch, false);
    }

    /// @notice Enable a new epoch. It must be higher than every epoch ever enabled, so a superseded one never returns.
    function enableEpoch(uint64 epoch) external onlyOwner {
        if (epoch <= highestEpoch) revert EpochNotNewer(epoch, highestEpoch);
        highestEpoch = epoch;
        epochValid[epoch] = true;
        emit EpochSet(epoch, true);
    }

    function proposeRotation(address newOracle, bytes32 newRulesetVersion) external onlyOwner {
        if (newOracle == address(0)) revert ZeroAddress();
        uint64 eta = uint64(block.timestamp) + rotationDelay;
        pendingRotation = PendingRotation(newOracle, newRulesetVersion, eta);
        emit RotationProposed(newOracle, newRulesetVersion, eta);
    }

    function activateRotation() external onlyOwner {
        PendingRotation memory r = pendingRotation;
        if (r.eta == 0) revert NoRotationPending();
        if (block.timestamp < r.eta) revert RotationNotReady(r.eta, block.timestamp);
        _setOracle(r.oracle);
        rulesetVersion = r.rulesetVersion;
        delete pendingRotation;
        emit RotationActivated(r.oracle, r.rulesetVersion);
    }

    function cancelRotation() external onlyOwner {
        if (pendingRotation.eta == 0) revert NoRotationPending();
        delete pendingRotation;
        emit RotationCancelled();
    }

    /// @dev Time-independent checks (no block.timestamp): verdict, ruleset, epoch, payee, payload binding, replay.
    function _checkStatic(Settlement memory s, EUDRComplianceVerdict memory v) internal view {
        if (v.rulesetVersion != rulesetVersion) revert WrongRuleset(v.rulesetVersion, rulesetVersion);
        if (!epochValid[v.datasetEpoch]) revert SupersededDatasetEpoch(v.datasetEpoch);
        if (!payeeWhitelisted[s.payee]) revert UnauthorizedPayee(s.payee);
        bytes32 expected = payloadHashOf(s.evidenceHash, s.escrowId, s.payee, s.amount);
        if (v.payloadHash != expected) revert PayloadHashMismatch(expected, v.payloadHash);
        if (consumed[v.payloadHash]) revert AttestationReplay(v.payloadHash);
    }

    /// @notice Full policy check for the direct path (reads block.timestamp). Order is fixed so that each
    /// failure mode has one exact error: verdict, expiry, validity window, then the static checks, then the signature.
    function checkPolicy(Settlement calldata s, EUDRComplianceVerdict calldata v, bytes calldata oracleSig)
        public
        view
    {
        if (v.verdict != Verdict.Pass) revert VerdictNotPass(uint8(v.verdict));
        if (block.timestamp > v.expiry) revert StaleAttestation(v.expiry, block.timestamp);
        if (v.expiry > block.timestamp + maxValidity) {
            revert ValidityWindowTooLong(v.expiry, block.timestamp + maxValidity);
        }
        _checkStatic(s, v);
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

    /// @notice ERC-4337 validation. userOp.callData must be `settle(...)`; the time-independent policy is enforced
    /// here, so a non-compliant settlement is rejected before execution. Expiry is NOT compared with the clock here:
    /// it is returned as validUntil in validationData and the EntryPoint enforces it (F2). The maximum validity
    /// window is enforced at execution by `settle`. userOp.signature is the owner's EIP-191 signature over userOpHash.
    function validateUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        returns (uint256 validationData)
    {
        if (msg.sender != entryPoint) revert NotEntryPoint(msg.sender);
        if (userOp.callData.length < 4) revert UnsupportedCall(bytes4(0));
        bytes4 sel = bytes4(userOp.callData[:4]);
        if (sel != this.settle.selector) revert UnsupportedCall(sel);
        bytes32 h = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", userOpHash));
        (address rec, ECDSA.RecoverError err,) = ECDSA.tryRecover(h, userOp.signature);
        if (err != ECDSA.RecoverError.NoError || rec != owner) revert InvalidOwnerSignature();
        (Settlement memory s, EUDRComplianceVerdict memory v, bytes memory sig) =
            abi.decode(userOp.callData[4:], (Settlement, EUDRComplianceVerdict, bytes));
        if (v.verdict != Verdict.Pass) revert VerdictNotPass(uint8(v.verdict));
        // validUntil == 0 means "no limit" in ERC-4337, so a zero or oversized expiry must never reach it.
        if (v.expiry == 0 || v.expiry > type(uint48).max) revert StaleAttestation(v.expiry, 0);
        _checkStatic(s, v);
        if (!isValidVerdictSignature(v, sig)) revert InvalidEUDRVerification();
        if (missingAccountFunds > 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            if (!ok) revert PrefundFailed();
        }
        return uint256(uint48(v.expiry)) << 160; // sigFailed = 0, validUntil = expiry, validAfter = 0
    }
}
