// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

interface IAttestorSource {
    function attestor() external view returns (address);
}

/// @notice Anchors dossier / compliance-verdict hashes on-chain for Sawit-AI
/// GeoTrace. Underlying evidence (documents, GeoJSON, raster analysis) stays
/// off-chain; this contract only records the hash, verdict, and attestor.
///
/// Trust model: anchoring requires an EIP-712 `DossierAttestation` signed by the
/// attestor. The attestor is NOT stored here: it is read live from the
/// PlotRegistry passed to the constructor (`registry.attestor()`), so there is a
/// single key to rotate (`PlotRegistry.setAttestor`). Anyone may relay the
/// signature. A signature is bound to one `dossierHash`, and a hash can be
/// anchored only once, which doubles as replay protection.
contract AttestationLedger is EIP712 {
    struct Attestation {
        string shipmentId;
        string verdict;
        address signer;
        uint64 timestamp;
        bool exists;
    }

    bytes32 public constant DOSSIER_TYPEHASH = keccak256(
        "DossierAttestation(bytes32 dossierHash,bytes32 shipmentIdHash,bytes32 verdictHash,uint256 plotCount,uint256 deadline)"
    );

    IAttestorSource public immutable registry;

    mapping(bytes32 => Attestation) private attestations;
    bytes32[] private hashes;

    event Attested(
        bytes32 indexed dossierHash, string shipmentId, string verdict, address indexed signer, uint64 timestamp
    );

    error AlreadyAttested(bytes32 dossierHash);
    error InvalidRegistry();
    error SignatureExpired(uint256 deadline);
    error InvalidSigner();

    constructor(address registry_) EIP712("GeoTraceAttestationLedger", "1") {
        if (registry_ == address(0)) revert InvalidRegistry();
        registry = IAttestorSource(registry_);
    }

    /// @notice Current attestor (forwarded from the PlotRegistry).
    function attestor() public view returns (address) {
        return registry.attestor();
    }

    /// @notice EIP-712 digest the attestor must sign for an anchor call.
    function dossierDigest(
        bytes32 dossierHash,
        string calldata shipmentId,
        string calldata verdict,
        uint256 plotCount,
        uint256 deadline
    ) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    DOSSIER_TYPEHASH,
                    dossierHash,
                    keccak256(bytes(shipmentId)),
                    keccak256(bytes(verdict)),
                    plotCount,
                    deadline
                )
            )
        );
    }

    function anchor(
        bytes32 dossierHash,
        string calldata shipmentId,
        string calldata verdict,
        uint256 plotCount,
        uint256 deadline,
        bytes calldata signature
    ) external {
        if (block.timestamp > deadline) revert SignatureExpired(deadline);
        if (attestations[dossierHash].exists) revert AlreadyAttested(dossierHash);

        address signer = registry.attestor();
        (address recovered, ECDSA.RecoverError err,) =
            ECDSA.tryRecover(dossierDigest(dossierHash, shipmentId, verdict, plotCount, deadline), signature);
        if (err != ECDSA.RecoverError.NoError || recovered != signer) revert InvalidSigner();

        attestations[dossierHash] = Attestation({
            shipmentId: shipmentId,
            verdict: verdict,
            signer: signer,
            timestamp: uint64(block.timestamp),
            exists: true
        });
        hashes.push(dossierHash);

        emit Attested(dossierHash, shipmentId, verdict, signer, uint64(block.timestamp));
    }

    function verify(bytes32 dossierHash)
        external
        view
        returns (bool exists, address signer, uint64 timestamp, string memory shipmentId, string memory verdict)
    {
        Attestation memory a = attestations[dossierHash];
        return (a.exists, a.signer, a.timestamp, a.shipmentId, a.verdict);
    }

    function attestationCount() external view returns (uint256) {
        return hashes.length;
    }

    function hashAt(uint256 index) external view returns (bytes32) {
        return hashes[index];
    }
}
