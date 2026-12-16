// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

interface IAttestorSource {
    function attestor() external view returns (address);
}

/// @notice Anchors dossier / compliance-verdict hashes on-chain for Sawit-AI
/// GeoTrace. Underlying evidence (documents, GeoJSON, raster analysis, the
/// dossier itself) stays off-chain; this contract records only the minimum
/// public data: a salted shipment id hash, a small verdict enum, the attestor
/// that signed, and the block time. No plain shipment id and no plot count is
/// stored or emitted (both stay inside the dossier, covered by its hash).
///
/// Trust model: anchoring requires two EIP-712 signatures. The attestor signs
/// `DossierAttestation`; a named compliance officer signs `DossierApproval`.
/// The attestor is NOT stored here: it is read live from the PlotRegistry
/// passed to the constructor (`registry.attestor()`), so there is a single key
/// to rotate (`PlotRegistry.setAttestor`). Approvers and the oracle key used
/// for separation of duties are owner managed here. Anyone may relay; a hash
/// can be anchored only once, which doubles as replay protection.
contract AttestationLedger is EIP712 {
    enum Verdict {
        Pass,
        Review,
        Fail
    }

    struct Attestation {
        bytes32 shipmentIdHash;
        Verdict verdict;
        address signer;
        uint64 timestamp;
        bool exists;
    }

    /// @dev The approval signature (approver + deadline) that must accompany an anchor.
    struct Approval {
        address approver;
        uint256 deadline;
        bytes signature;
    }

    bytes32 public constant DOSSIER_TYPEHASH = keccak256(
        "DossierAttestation(bytes32 dossierHash,bytes32 shipmentIdHash,uint8 verdict,uint256 deadline)"
    );

    bytes32 public constant APPROVAL_TYPEHASH = keccak256(
        "DossierApproval(bytes32 dossierHash,address approver,uint256 deadline)"
    );

    IAttestorSource public immutable registry;

    address public owner;
    /// @dev Oracle key for separation of duties. Must be kept in sync with the
    /// PolicyWallet oracle; a stale value is a prototype limitation.
    address public oracle;
    mapping(address => bool) public approvers;

    mapping(bytes32 => Attestation) private attestations;
    bytes32[] private hashes;

    event Attested(
        bytes32 indexed dossierHash,
        bytes32 shipmentIdHash,
        uint8 verdict,
        address indexed signer,
        uint64 timestamp
    );
    event ApproverAdded(address indexed approver);
    event ApproverRemoved(address indexed approver);
    event OracleSet(address indexed oracle);

    error AlreadyAttested(bytes32 dossierHash);
    error InvalidRegistry();
    error SignatureExpired(uint256 deadline);
    error InvalidSigner();
    error ApprovalExpired(uint256 deadline);
    error ApproverNotListed(address approver);
    error InvalidApprover();
    error ApproverIsAttestor();
    error ApproverIsOracle();
    error NotOwner(address caller);
    error InvalidAddress();

    constructor(address registry_) EIP712("GeoTraceAttestationLedger", "1") {
        if (registry_ == address(0)) revert InvalidRegistry();
        registry = IAttestorSource(registry_);
        owner = msg.sender;
    }

    /// @notice Current attestor (forwarded from the PlotRegistry).
    function attestor() public view returns (address) {
        return registry.attestor();
    }

    function addApprover(address approver) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        if (approver == address(0)) revert InvalidAddress();
        if (!approvers[approver]) {
            approvers[approver] = true;
            emit ApproverAdded(approver);
        }
    }

    function removeApprover(address approver) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        if (approvers[approver]) {
            approvers[approver] = false;
            emit ApproverRemoved(approver);
        }
    }

    function setOracle(address oracle_) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        if (oracle_ == address(0)) revert InvalidAddress();
        oracle = oracle_;
        emit OracleSet(oracle_);
    }

    /// @notice EIP-712 digest the attestor must sign for an anchor call.
    function dossierDigest(bytes32 dossierHash, bytes32 shipmentIdHash, Verdict verdict, uint256 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(
            keccak256(abi.encode(DOSSIER_TYPEHASH, dossierHash, shipmentIdHash, uint8(verdict), deadline))
        );
    }

    /// @notice EIP-712 digest the compliance officer must sign for an anchor call.
    function approvalDigest(bytes32 dossierHash, address approver, uint256 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(APPROVAL_TYPEHASH, dossierHash, approver, deadline)));
    }

    function anchor(
        bytes32 dossierHash,
        bytes32 shipmentIdHash,
        Verdict verdict,
        uint256 deadline,
        Approval calldata approval,
        bytes calldata signature
    ) external {
        if (block.timestamp > deadline) revert SignatureExpired(deadline);
        if (block.timestamp > approval.deadline) revert ApprovalExpired(approval.deadline);
        if (attestations[dossierHash].exists) revert AlreadyAttested(dossierHash);

        address signer = registry.attestor();
        (address recovered, ECDSA.RecoverError err,) =
            ECDSA.tryRecover(dossierDigest(dossierHash, shipmentIdHash, verdict, deadline), signature);
        if (err != ECDSA.RecoverError.NoError || recovered != signer) revert InvalidSigner();

        if (!approvers[approval.approver]) revert ApproverNotListed(approval.approver);
        if (approval.approver == signer) revert ApproverIsAttestor();
        if (approval.approver == oracle) revert ApproverIsOracle();
        (address approvedBy, ECDSA.RecoverError approvalErr,) =
            ECDSA.tryRecover(approvalDigest(dossierHash, approval.approver, approval.deadline), approval.signature);
        if (approvalErr != ECDSA.RecoverError.NoError || approvedBy != approval.approver) revert InvalidApprover();

        attestations[dossierHash] = Attestation({
            shipmentIdHash: shipmentIdHash,
            verdict: verdict,
            signer: signer,
            timestamp: uint64(block.timestamp),
            exists: true
        });
        hashes.push(dossierHash);

        emit Attested(dossierHash, shipmentIdHash, uint8(verdict), signer, uint64(block.timestamp));
    }

    function verify(bytes32 dossierHash)
        external
        view
        returns (bool exists, address signer, uint64 timestamp, bytes32 shipmentIdHash, uint8 verdict)
    {
        Attestation memory a = attestations[dossierHash];
        return (a.exists, a.signer, a.timestamp, a.shipmentIdHash, uint8(a.verdict));
    }

    function attestationCount() external view returns (uint256) {
        return hashes.length;
    }

    function hashAt(uint256 index) external view returns (bytes32) {
        return hashes[index];
    }
}
