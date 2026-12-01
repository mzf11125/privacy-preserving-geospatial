// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @notice EIP-712 verifier for the `EUDRComplianceVerdict` attestation (Paper B, section 3.2.4).
/// The oracle signs {payloadHash, verdict, rulesetVersion, datasetEpoch, expiry}. The EIP-712 domain
/// (name, version, block.chainid, address(this)) binds a signature to ONE chain and ONE verifying
/// contract, so a signature made for another chain or another wallet does not recover to the oracle.
/// The verifier performs no GIS: it only checks one ECDSA signature.
abstract contract EUDRVerdictVerifier is EIP712 {
    /// @dev Same numbering as PlotRegistry.Verdict.
    enum Verdict {
        Pass,
        Review,
        Fail
    }

    struct EUDRComplianceVerdict {
        bytes32 payloadHash; // hash of evidence bundle + transaction intent, see `payloadHashOf`
        Verdict verdict;
        bytes32 rulesetVersion; // keccak256 of the ruleset id string
        uint64 datasetEpoch; // forest-layer epoch the verdict was computed against
        uint64 expiry; // unix seconds, valid while block.timestamp <= expiry
    }

    bytes32 public constant VERDICT_TYPEHASH = keccak256(
        "EUDRComplianceVerdict(bytes32 payloadHash,uint8 verdict,bytes32 rulesetVersion,uint64 datasetEpoch,uint64 expiry)"
    );
    bytes32 public constant PAYLOAD_TYPEHASH =
        keccak256("SettlementPayload(bytes32 evidenceHash,bytes32 escrowId,address payee,uint256 amount)");

    /// @notice The oracle key whose signatures are accepted. Changed only by the inheriting contract's
    /// timelocked rotation (`_setOracle`).
    address public oracle;

    constructor(address oracle_) EIP712("GeoTraceEUDRVerdict", "1") {
        oracle = oracle_;
    }

    function _setOracle(address oracle_) internal {
        oracle = oracle_;
    }

    /// @notice payloadHash the oracle must sign for a given evidence bundle hash and settlement intent.
    function payloadHashOf(bytes32 evidenceHash, bytes32 escrowId, address payee, uint256 amount)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(PAYLOAD_TYPEHASH, evidenceHash, escrowId, payee, amount));
    }

    function verdictDigest(EUDRComplianceVerdict memory v) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(VERDICT_TYPEHASH, v.payloadHash, uint8(v.verdict), v.rulesetVersion, v.datasetEpoch, v.expiry)
            )
        );
    }

    function isValidVerdictSignature(EUDRComplianceVerdict memory v, bytes memory signature)
        public
        view
        returns (bool)
    {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(verdictDigest(v), signature);
        return err == ECDSA.RecoverError.NoError && recovered == oracle;
    }
}
