// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * Minimal ERC-8004-style reputation feedback registry for TrustMCP.
 *
 * The gateway observes an agent's runtime behavior, aggregates it into a
 * recommended trust score, and anchors a SHA-256 hash chain (snapshotHash /
 * previousHash) — the shape Valiron's getAgentSnapshot() expects. submitFeedback
 * commits one such observation on-chain: it emits an event (so it's visible /
 * indexable on Basescan) and stores the latest snapshot per agent.
 *
 * Signature matches the "rich" ABI that src/lib/erc8004.ts calls first.
 */
contract TrustMcpReputation {
    struct Feedback {
        uint8 score;
        bytes32 snapshotHash;
        bytes32 previousHash;
        uint64 timestamp;
        uint32 count;
    }

    /// Latest feedback per rated agent.
    mapping(address => Feedback) public latest;

    event FeedbackSubmitted(
        address indexed agent,
        address indexed submitter,
        uint8 score,
        string tag,
        string uri,
        bytes32 snapshotHash,
        bytes32 previousHash
    );

    function submitFeedback(
        address agent,
        uint8 score,
        string calldata tag,
        string calldata uri,
        bytes32 snapshotHash,
        bytes32 previousHash
    ) external {
        Feedback storage f = latest[agent];
        f.score = score;
        f.snapshotHash = snapshotHash;
        f.previousHash = previousHash;
        f.timestamp = uint64(block.timestamp);
        f.count += 1;

        emit FeedbackSubmitted(agent, msg.sender, score, tag, uri, snapshotHash, previousHash);
    }
}
