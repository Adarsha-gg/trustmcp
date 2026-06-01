// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * EVM-friendly verifier for TrustMCP's ZK demo lane.
 *
 * The browser/gateway proof uses Ed25519 credentials + MODP Schnorr primitives,
 * which are not practical to verify directly in Solidity. This contract is the
 * contract-facing equivalent: a trusted issuer signs a trust predicate for a
 * one-time presenter key, and that presenter signs the call context. The
 * contract learns the predicate and a fresh presenter address, not the real
 * agent identity.
 */
contract TrustMcpZkVerifier {
    address public immutable issuer;

    mapping(bytes32 => bool) public usedNullifiers;

    event TrustPredicateVerified(
        address indexed presenter,
        bytes32 indexed nullifier,
        uint8 tierScore,
        bool worldId,
        uint8 minScore,
        bool requireWorldId,
        bytes32 context
    );

    error PredicateTooWeak();
    error WorldIdRequired();
    error BadIssuerSignature();
    error BadPresenterSignature();
    error PresentationReplayed();

    constructor(address trustedIssuer) {
        require(trustedIssuer != address(0), "issuer required");
        issuer = trustedIssuer;
    }

    function verifyTrustPredicate(
        address presenter,
        uint8 tierScore,
        bool worldId,
        uint8 minScore,
        bool requireWorldId,
        bytes32 context,
        uint8 issuerV,
        bytes32 issuerR,
        bytes32 issuerS,
        uint8 presenterV,
        bytes32 presenterR,
        bytes32 presenterS
    ) external {
        _checkPredicate(tierScore, worldId, minScore, requireWorldId);
        _checkIssuer(presenter, tierScore, worldId, issuerV, issuerR, issuerS);
        _checkPresenter(presenter, minScore, requireWorldId, context, presenterV, presenterR, presenterS);

        bytes32 nullifier = keccak256(abi.encodePacked(presenter, context));
        if (usedNullifiers[nullifier]) revert PresentationReplayed();
        usedNullifiers[nullifier] = true;

        emit TrustPredicateVerified(presenter, nullifier, tierScore, worldId, minScore, requireWorldId, context);
    }

    function recoverCredentialSigner(
        address presenter,
        uint8 tierScore,
        bool worldId,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external view returns (address) {
        return _recover(_ethSigned(_credentialDigest(presenter, tierScore, worldId)), v, r, s);
    }

    function recoverPresentationSigner(
        address presenter,
        uint8 minScore,
        bool requireWorldId,
        bytes32 context,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external view returns (address) {
        return _recover(_ethSigned(_presentationDigest(presenter, minScore, requireWorldId, context)), v, r, s);
    }

    function _checkPredicate(uint8 tierScore, bool worldId, uint8 minScore, bool requireWorldId) private pure {
        if (tierScore < minScore) revert PredicateTooWeak();
        if (requireWorldId && !worldId) revert WorldIdRequired();
    }

    function _checkIssuer(
        address presenter,
        uint8 tierScore,
        bool worldId,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) private view {
        address signer = _recover(_ethSigned(_credentialDigest(presenter, tierScore, worldId)), v, r, s);
        if (signer != issuer) revert BadIssuerSignature();
    }

    function _checkPresenter(
        address presenter,
        uint8 minScore,
        bool requireWorldId,
        bytes32 context,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) private view {
        address signer = _recover(_ethSigned(_presentationDigest(presenter, minScore, requireWorldId, context)), v, r, s);
        if (signer != presenter) revert BadPresenterSignature();
    }

    function _credentialDigest(address presenter, uint8 tierScore, bool worldId) private view returns (bytes32) {
        return keccak256(abi.encodePacked(address(this), block.chainid, presenter, tierScore, worldId));
    }

    function _presentationDigest(
        address presenter,
        uint8 minScore,
        bool requireWorldId,
        bytes32 context
    ) private view returns (bytes32) {
        return keccak256(abi.encodePacked(address(this), block.chainid, presenter, minScore, requireWorldId, context));
    }

    function _ethSigned(bytes32 digest) private pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest));
    }

    function _recover(bytes32 digest, uint8 v, bytes32 r, bytes32 s) private pure returns (address) {
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        return ecrecover(digest, v, r, s);
    }
}
