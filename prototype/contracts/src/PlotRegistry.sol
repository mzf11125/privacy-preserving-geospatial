// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @notice On-chain registry of oil-palm plots for Sawit-AI GeoTrace.
/// Raw geolocation data (GeoJSON, farmer identity) stays off-chain; only a
/// content hash of that data is anchored here.
///
/// Trust model: the off-chain verification backend holds a single `attestor`
/// key. For every plot it signs an EIP-712 `PlotAttestation` that binds the
/// plot data, the AI verdict, the evidence hash and the override reason hash.
/// ANYONE (typically the farmer's wallet) may relay that signature on-chain;
/// the contract only checks the signature, so the verification gate cannot be
/// bypassed by calling `registerPlot` directly.
///
/// The attestor is also the trust anchor for `AttestationLedger`, which reads
/// `attestor()` from this contract.
contract PlotRegistry is EIP712 {
    enum Verdict {
        Pass,
        Review,
        Fail
    }

    /// @dev Everything in here except `location` is signed directly; `location`
    /// is signed as keccak256(bytes(location)) (`locationHash` in the typed data).
    struct PlotInput {
        bytes32 plotId;
        bytes32 geoHash;
        uint32 areaHa100;
        string location;
        Verdict verdict;
        uint16 riskScore;
        bytes32 evidenceHash;
        bytes32 overrideReasonHash;
        address registrant; // intended submitter, or address(0) for any relayer
        uint256 nonce;
        uint256 deadline; // unix seconds, signature valid while block.timestamp <= deadline
    }

    struct Plot {
        bytes32 geoHash;
        uint32 areaHa100;
        string location;
        address registrant;
        uint64 registeredAt;
        bool exists;
        Verdict verdict;
        uint16 riskScore;
        bytes32 evidenceHash;
        bytes32 overrideReasonHash;
    }

    bytes32 public constant PLOT_TYPEHASH = keccak256(
        "PlotAttestation(bytes32 plotId,bytes32 geoHash,uint32 areaHa100,bytes32 locationHash,uint8 verdict,uint16 riskScore,bytes32 evidenceHash,bytes32 overrideReasonHash,address registrant,uint256 nonce,uint256 deadline)"
    );

    address public owner;
    address public attestor;

    mapping(bytes32 => Plot) private plots;
    bytes32[] private plotIds;
    /// @dev attestor => nonce => used. Keyed by signer so rotating the attestor does not
    /// let an old key's nonces block the new one.
    mapping(address => mapping(uint256 => bool)) public nonceUsed;
    mapping(bytes32 => bool) public digestUsed;

    /// @notice Owner-managed auditor registry. The dossier names the ids its
    /// encrypted data key was wrapped for; the core checks the public keys here
    /// before encrypting. Deactivating only blocks NEW dossiers; dossiers already
    /// shared with an auditor stay readable by the key they were made for.
    struct Auditor {
        bytes pubKey;
        bool active;
    }
    mapping(bytes32 => Auditor) private auditors;

    event PlotRegistered(
        bytes32 indexed plotId,
        bytes32 geoHash,
        uint32 areaHa100,
        string location,
        address indexed registrant,
        Verdict verdict,
        uint16 riskScore,
        bytes32 evidenceHash,
        uint64 timestamp
    );
    /// @dev `verifier` is the attestor that signed the override.
    event OverrideRecorded(bytes32 indexed plotId, address indexed verifier, bytes32 reasonHash);
    event AttestorSet(address indexed previousAttestor, address indexed newAttestor);
    event AuditorAdded(bytes32 indexed id, bytes pubKey);
    event AuditorDeactivated(bytes32 indexed id);

    error PlotAlreadyExists(bytes32 plotId);
    error PlotNotFound(bytes32 plotId);
    error NotOwner(address caller);
    error VerdictFailed(bytes32 plotId);
    error OverrideRequired(bytes32 plotId);
    error InvalidRiskScore(uint16 riskScore);
    error InvalidAttestor();
    error SignatureExpired(uint256 deadline);
    error InvalidSigner();
    error SignatureReplayed(bytes32 digest);
    error NotRegistrant(address caller, address expected);
    error AuditorNotFound(bytes32 id);
    error InvalidAuditorKey();

    constructor(address attestor_) EIP712("GeoTracePlotRegistry", "1") {
        if (attestor_ == address(0)) revert InvalidAttestor();
        owner = msg.sender;
        attestor = attestor_;
        emit AttestorSet(address(0), attestor_);
    }

    function setAttestor(address newAttestor) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        if (newAttestor == address(0)) revert InvalidAttestor();
        emit AttestorSet(attestor, newAttestor);
        attestor = newAttestor;
    }

    /// @notice Add or reactivate an auditor with a fresh public encryption key.
    function addAuditor(bytes32 id, bytes calldata pubKey) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        if (pubKey.length == 0) revert InvalidAuditorKey();
        auditors[id] = Auditor({pubKey: bytes(pubKey), active: true});
        emit AuditorAdded(id, pubKey);
    }

    /// @notice Deactivate an auditor. Existing dossiers are unaffected.
    function deactivateAuditor(bytes32 id) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        if (auditors[id].pubKey.length == 0) revert AuditorNotFound(id);
        auditors[id].active = false;
        emit AuditorDeactivated(id);
    }

    function auditor(bytes32 id) external view returns (bytes memory pubKey, bool active) {
        Auditor memory a = auditors[id];
        return (a.pubKey, a.active);
    }

    /// @notice EIP-712 digest the attestor must sign for `input`.
    function plotDigest(PlotInput calldata input) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    PLOT_TYPEHASH,
                    input.plotId,
                    input.geoHash,
                    input.areaHa100,
                    keccak256(bytes(input.location)),
                    uint8(input.verdict),
                    input.riskScore,
                    input.evidenceHash,
                    input.overrideReasonHash,
                    input.registrant,
                    input.nonce,
                    input.deadline
                )
            )
        );
    }

    /// @notice Register a plot using an attestor signature. Anyone may relay.
    function registerPlot(PlotInput calldata input, bytes calldata signature) external {
        if (block.timestamp > input.deadline) revert SignatureExpired(input.deadline);
        if (input.registrant != address(0) && input.registrant != msg.sender) {
            revert NotRegistrant(msg.sender, input.registrant);
        }
        if (plots[input.plotId].exists) revert PlotAlreadyExists(input.plotId);
        if (input.verdict == Verdict.Fail) revert VerdictFailed(input.plotId);
        if (input.verdict == Verdict.Review && input.overrideReasonHash == bytes32(0)) {
            revert OverrideRequired(input.plotId);
        }
        if (input.riskScore > 100) revert InvalidRiskScore(input.riskScore);

        bytes32 digest = plotDigest(input);
        address signer = attestor;
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || recovered != signer) revert InvalidSigner();
        if (digestUsed[digest] || nonceUsed[signer][input.nonce]) revert SignatureReplayed(digest);
        digestUsed[digest] = true;
        nonceUsed[signer][input.nonce] = true;

        address registrant = input.registrant == address(0) ? msg.sender : input.registrant;
        plots[input.plotId] = Plot({
            geoHash: input.geoHash,
            areaHa100: input.areaHa100,
            location: input.location,
            registrant: registrant,
            registeredAt: uint64(block.timestamp),
            exists: true,
            verdict: input.verdict,
            riskScore: input.riskScore,
            evidenceHash: input.evidenceHash,
            overrideReasonHash: input.verdict == Verdict.Review ? input.overrideReasonHash : bytes32(0)
        });
        plotIds.push(input.plotId);

        _emitRegistered(input, registrant);
        if (input.verdict == Verdict.Review) emit OverrideRecorded(input.plotId, signer, input.overrideReasonHash);
    }

    function _emitRegistered(PlotInput calldata input, address registrant) private {
        emit PlotRegistered(
            input.plotId,
            input.geoHash,
            input.areaHa100,
            input.location,
            registrant,
            input.verdict,
            input.riskScore,
            input.evidenceHash,
            uint64(block.timestamp)
        );
    }

    function getPlot(bytes32 plotId) external view returns (Plot memory) {
        if (!plots[plotId].exists) revert PlotNotFound(plotId);
        return plots[plotId];
    }

    function plotExists(bytes32 plotId) external view returns (bool) {
        return plots[plotId].exists;
    }

    function plotCount() external view returns (uint256) {
        return plotIds.length;
    }

    function plotIdAt(uint256 index) external view returns (bytes32) {
        return plotIds[index];
    }
}
