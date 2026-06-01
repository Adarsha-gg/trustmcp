/**
 * End-to-end ERC-8004 reputation write-back submit on Base Sepolia.
 *
 * Creates one local runtime reputation signal, commits it into the TrustMCP
 * hash chain, submits the feedback on-chain via ERC8004_REGISTRY, and prints
 * the Basescan transaction.
 *
 *   npx tsx scripts/reputation-submit.ts [agentAddress]
 */
try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional; the script will print the missing config below.
}

import { isAddress } from "viem";
import {
  explorerAddr,
  payerAccount,
  payerConfigured,
  settlerAccount,
} from "../src/lib/chain";
import {
  erc8004RegistryAddress,
  isErc8004Configured,
} from "../src/lib/erc8004";
import {
  commitAndSubmitWriteback,
  recordReputationSignal,
} from "../src/lib/reputation";
import type { Decision } from "../src/lib/types";

function defaultAgent(): string {
  if (payerConfigured()) return payerAccount().address;
  return settlerAccount().address;
}

async function main() {
  if (!isErc8004Configured()) {
    console.log("ERC-8004 registry is not configured. Set ERC8004_REGISTRY in .env.");
    process.exit(1);
  }

  const agentId = process.argv[2] ?? defaultAgent();
  if (!isAddress(agentId)) {
    console.log("Agent must be an EVM address for this on-chain submit script.");
    console.log("Received:", agentId);
    process.exit(1);
  }

  const registry = erc8004RegistryAddress()!;
  const now = Date.now();
  const decision: Decision = {
    id: `reputation-submit-${now}`,
    ts: now,
    agentId,
    tool: "send_payment",
    kind: "tool",
    allow: true,
    payment: {
      state: "settled",
      amount: 0.01,
      network: "base-sepolia",
      asset: "USDC",
      txHash: "0x0",
    },
    score: 96,
    tier: "AAA",
    riskLevel: "GREEN",
    route: "prod",
    price: 0.01,
    reasons: ["Manual ERC-8004 write-back submit smoke test"],
    source: "mock",
  };

  console.log("Registry:", explorerAddr(registry));
  console.log("Agent:   ", explorerAddr(agentId));
  console.log("\n1) Recording one clean paid-call reputation signal...");
  recordReputationSignal(decision);

  console.log("2) Committing TrustMCP write-back batch and submitting on-chain...");
  const result = await commitAndSubmitWriteback();
  const entry = result.entries[0];
  const submission = result.submissions[0];

  if (!entry || !submission) {
    console.log("No write-back entries were committed.");
    process.exit(1);
  }

  console.log("\nWrite-back:");
  console.log("  feedback score:", entry.feedback.score);
  console.log("  tag:           ", entry.feedback.tag);
  console.log("  snapshot:      ", entry.snapshotHash);
  console.log("  previous:      ", entry.previousHash);

  if (submission.state !== "submitted") {
    console.log("\nSubmission did not land on-chain.");
    console.log("  state: ", submission.state);
    console.log("  reason:", submission.reason ?? "unknown");
    process.exit(1);
  }

  console.log("\nSubmitted on-chain:");
  console.log("  tx:      ", submission.txUrl);
  console.log("  registry:", submission.registryUrl);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
