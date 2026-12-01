// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EUDRVerdictVerifier} from "./EUDRVerdictVerifier.sol";
import {Escrow} from "./Escrow.sol";

/// @dev Minimal interface of the bb-generated UltraHonk verifier (src/zk/HonkVerifier.sol).
interface IHonkVerifier {
    function verify(bytes calldata proof, bytes32[] calldata publicInputs) external view returns (bool);
}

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

    // ---- ZK path (settleWithProof). The spatial conjunct is proven, not attested. ----
    /// @notice The UltraHonk verifier of the spatial no-loss circuit. Set once by the owner.
    IHonkVerifier public zkVerifier;
    /// @notice dataset epoch => Merkle root R of the loss raster that epoch was built from. Set once per epoch.
    mapping(uint64 => bytes32) public epochRoot;
    /// @notice plot commitment C => coarse area class + 1 (0 = unregistered, 1..4 = areaClass 0..3).
    /// TRUST ANCHOR: the circuit proves "no loss in the cells of the polygon committed in C" and that the polygon
    /// belongs to coarse areaClass (0..3). Nothing on chain ties C to the real plot except this registration,
    /// which the owner (acting as registrar) makes after checking the plot off chain. A wrong registration
    /// (a commitment to a different, cleaner polygon) is not detectable by the proof.
    mapping(bytes32 => uint8) public registeredClass;
    /// @notice nullifier keccak256(abi.encode(C, escrowId)) => used. One proof settlement per (plot, escrow).
    mapping(bytes32 => bool) public nullifierUsed;

    /// @dev Unsigned parameters of the proof path (no oracle signature exists on this path).
    struct VerdictLite {
        bytes32 rulesetVersion; // must equal the pinned ruleset
        uint64 expiry; // unix seconds, same window rules as the signed path (declared by the submitter, not signed)
    }

    event Settled(bytes32 indexed payloadHash, bytes32 indexed escrowId, address indexed payee, uint256 amount);
    event EpochSet(uint64 indexed epoch, bool valid);
    event RotationProposed(address indexed oracle, bytes32 rulesetVersion, uint64 eta);
    event RotationActivated(address indexed oracle, bytes32 rulesetVersion);
    event RotationCancelled();
    event ZkVerifierSet(address verifier);
    event EpochRootSet(uint64 indexed epoch, bytes32 root);
    event PlotRegistered(bytes32 indexed commitment, uint8 areaClass);
    event SettledWithProof(bytes32 indexed nullifier, bytes32 indexed escrowId, address indexed payee, uint256 amount);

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
    error ZkVerifierAlreadySet();
    error ZkVerifierNotSet();
    error EpochRootAlreadySet(uint64 epoch);
    error ZeroRoot();
    error BadPublicInputs(uint256 length);
    error EpochOutOfRange(uint256 epoch);
    error WrongRoot(bytes32 given, bytes32 expected);
    error UnregisteredCommitment(bytes32 commitment);
    error WrongAreaClass(uint256 given, uint8 expected);
    error NullifierReplay(bytes32 nullifier);
    error InvalidProof();
    error AreaClassOutOfRange(uint8 areaClass);
    error WrongBinding(bytes32 given, bytes32 expected);

    /// @dev 253-bit mask so keccak256(abi.encode(wallet, payee, amount, escrowId)) fits in the BN254 field (< 2^253).
    uint256 internal constant BINDING_MASK_253 = (uint256(1) << 253) - 1;
    /// @dev Maximum coarse area class index (classes 0..3).
    uint8 internal constant MAX_AREA_CLASS = 3;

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

    /// @notice Bind the spatial no-loss verifier. Once only: replacing it would replace the circuit.
    function setZkVerifier(address verifier) external onlyOwner {
        if (verifier == address(0)) revert ZeroAddress();
        if (address(zkVerifier) != address(0)) revert ZkVerifierAlreadySet();
        zkVerifier = IHonkVerifier(verifier);
        emit ZkVerifierSet(verifier);
    }

    /// @notice Record the loss raster Merkle root R of an epoch. Once per epoch, so a root cannot be swapped later.
    function setEpochRoot(uint64 epoch, bytes32 root) external onlyOwner {
        if (root == bytes32(0)) revert ZeroRoot();
        if (epochRoot[epoch] != bytes32(0)) revert EpochRootAlreadySet(epoch);
        epochRoot[epoch] = root;
        emit EpochRootSet(epoch, root);
    }

    /// @notice Register a plot commitment with its coarse area class (0..3). This is the trust anchor binding C to
    /// the real plot (see `registeredClass`, stored as areaClass + 1 so 0 means unregistered). Re-registering
    /// overwrites, so a mistaken entry can be corrected.
    function registerPlot(bytes32 commitment, uint8 areaClass) external onlyOwner {
        if (areaClass > MAX_AREA_CLASS) revert AreaClassOutOfRange(areaClass);
        registeredClass[commitment] = areaClass + 1;
        emit PlotRegistered(commitment, areaClass);
    }

    function nullifierOf(bytes32 commitment, bytes32 escrowId) public pure returns (bytes32) {
        return keccak256(abi.encode(commitment, escrowId));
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

    /// @notice Settlement binding public input (pi[4]): keccak256(abi.encode(wallet, payee, amount, escrowId)) masked to 253 bits.
    function bindingOf(address payee, uint256 amount, bytes32 escrowId) public view returns (bytes32) {
        return bytes32(uint256(keccak256(abi.encode(address(this), payee, amount, escrowId))) & BINDING_MASK_253);
    }

    /// @dev Time-independent checks of the proof path, in a fixed order so each failure has one exact error.
    /// publicInputs = (C, R, epoch, areaClass, binding), the circuit order.
    function _checkProofStatic(Settlement memory s, VerdictLite memory v, bytes32[] memory pi)
        internal
        view
        returns (bytes32 nullifier)
    {
        if (pi.length != 5) revert BadPublicInputs(pi.length);
        if (v.rulesetVersion != rulesetVersion) revert WrongRuleset(v.rulesetVersion, rulesetVersion);
        if (uint256(pi[2]) > type(uint64).max) revert EpochOutOfRange(uint256(pi[2]));
        uint64 epoch = uint64(uint256(pi[2]));
        if (!epochValid[epoch]) revert SupersededDatasetEpoch(epoch);
        bytes32 root = epochRoot[epoch];
        if (root == bytes32(0) || pi[1] != root) revert WrongRoot(pi[1], root);
        uint8 stored = registeredClass[pi[0]];
        if (stored == 0) revert UnregisteredCommitment(pi[0]);
        uint8 expected = stored - 1;
        if (uint256(pi[3]) != expected) revert WrongAreaClass(uint256(pi[3]), expected);
        if (!payeeWhitelisted[s.payee]) revert UnauthorizedPayee(s.payee);
        bytes32 expectedBinding = bindingOf(s.payee, s.amount, s.escrowId);
        if (pi[4] != expectedBinding) revert WrongBinding(pi[4], expectedBinding);
        nullifier = nullifierOf(pi[0], s.escrowId);
        if (nullifierUsed[nullifier]) revert NullifierReplay(nullifier);
        if (address(zkVerifier) == address(0)) revert ZkVerifierNotSet();
    }

    /// @notice Settle on a zero knowledge proof of the spatial conjunct instead of an oracle signature.
    /// The proof shows: for the polygon committed in C = publicInputs[0], no cell covered by it is forest loss in the
    /// raster with root R = publicInputs[1], and the polygon belongs to coarse areaClass = publicInputs[3] (0..3).
    /// The wallet requires R == epochRoot[epoch], the epoch to be valid (one way), areaClass equal to the registered
    /// class for C, a whitelisted payee, an unused nullifier keccak256(C, escrowId), the pinned ruleset and an
    /// unexpired window.
    /// Only the spatial conjunct is proven. It does not attest the other EUDR conditions, and C is only as
    /// trustworthy as `registerPlot`. The proof is not bound to payee or amount, so the owner/EntryPoint gate stays.
    function settleWithProof(
        Settlement calldata s,
        VerdictLite calldata v,
        bytes calldata proof,
        bytes32[] calldata publicInputs
    ) external {
        if (msg.sender != entryPoint && msg.sender != owner) revert NotOwnerOrEntryPoint(msg.sender);
        if (block.timestamp > v.expiry) revert StaleAttestation(v.expiry, block.timestamp);
        if (v.expiry > block.timestamp + maxValidity) {
            revert ValidityWindowTooLong(v.expiry, block.timestamp + maxValidity);
        }
        bytes32 nullifier = _checkProofStatic(s, v, publicInputs);
        bool ok;
        try zkVerifier.verify(proof, publicInputs) returns (bool r) {
            ok = r;
        } catch {
            ok = false;
        }
        if (!ok) revert InvalidProof();
        nullifierUsed[nullifier] = true;
        escrow.release(s.escrowId, s.payee, s.amount);
        emit SettledWithProof(nullifier, s.escrowId, s.payee, s.amount);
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
        if (sel != this.settle.selector && sel != this.settleWithProof.selector) revert UnsupportedCall(sel);
        bytes32 h = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", userOpHash));
        (address rec, ECDSA.RecoverError err,) = ECDSA.tryRecover(h, userOp.signature);
        if (err != ECDSA.RecoverError.NoError || rec != owner) revert InvalidOwnerSignature();
        if (sel == this.settleWithProof.selector) {
            (Settlement memory ps, VerdictLite memory pv,, bytes32[] memory pi) =
                abi.decode(userOp.callData[4:], (Settlement, VerdictLite, bytes, bytes32[]));
            if (pv.expiry == 0 || pv.expiry > type(uint48).max) revert StaleAttestation(pv.expiry, 0);
            _checkProofStatic(ps, pv, pi); // the proof itself is verified at execution
            if (missingAccountFunds > 0) {
                (bool pok,) = payable(msg.sender).call{value: missingAccountFunds}("");
                if (!pok) revert PrefundFailed();
            }
            return uint256(uint48(pv.expiry)) << 160;
        }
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
