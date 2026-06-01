/**
 * Deploy and exercise an EVM-friendly TrustMCP trust-predicate verifier.
 *
 * The gateway ZK lane uses Ed25519 + MODP Schnorr for dependency-free browser /
 * Node verification. The EVM demo uses secp256k1 instead: a trusted issuer signs
 * a trust predicate for a one-time presenter key, and that presenter signs a
 * context. The contract verifies both signatures and emits an on-chain proof
 * event without learning the real agent identity.
 *
 *   npx tsx scripts/zk-verifier-demo.ts
 */
process.loadEnvFile(".env");

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  encodePacked,
  getAddress,
  keccak256,
  type Abi,
  type Hex,
} from "viem";
import {
  generatePrivateKey,
  privateKeyToAccount,
} from "viem/accounts";
import {
  explorerAddr,
  explorerTx,
  publicClient,
  settlerWallet,
} from "../src/lib/chain";

const require = createRequire(import.meta.url);
const solc = require("solc");

function compile() {
  const source = readFileSync("contracts/TrustMcpZkVerifier.sol", "utf8");
  const input = {
    language: "Solidity",
    sources: { "TrustMcpZkVerifier.sol": { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors ?? []).filter((e: { severity: string }) => e.severity === "error");
  if (errors.length) {
    for (const e of errors) console.error(e.formattedMessage);
    throw new Error("solc compilation failed");
  }
  const c = out.contracts["TrustMcpZkVerifier.sol"].TrustMcpZkVerifier;
  return { abi: c.abi as Abi, bytecode: ("0x" + c.evm.bytecode.object) as Hex };
}

function splitSignature(sig: Hex): { v: number; r: Hex; s: Hex } {
  return {
    r: sig.slice(0, 66) as Hex,
    s: ("0x" + sig.slice(66, 130)) as Hex,
    v: Number.parseInt(sig.slice(130, 132), 16),
  };
}

async function main() {
  const issuerKey = (process.env.ZK_EVM_ISSUER_KEY as Hex | undefined) ?? generatePrivateKey();
  const issuer = privateKeyToAccount(issuerKey);
  const presenter = privateKeyToAccount(generatePrivateKey());
  const tierScore = 95;
  const worldId = true;
  const minScore = 80;
  const requireWorldId = true;
  const context = keccak256(encodePacked(["string", "uint256"], ["trustmcp-demo", BigInt(Date.now())]));

  const wallet = settlerWallet();
  const { abi, bytecode } = compile();

  console.log("Deploying TrustMcpZkVerifier to Base Sepolia...");
  console.log("  deployer: ", wallet.account.address);
  console.log("  issuer:   ", issuer.address);
  console.log("  presenter:", presenter.address, "(one-time)");

  const deployHash = await wallet.deployContract({ abi, bytecode, args: [issuer.address] });
  console.log("  deploy tx:", explorerTx(deployHash));
  const deployReceipt = await publicClient().waitForTransactionReceipt({ hash: deployHash });
  if (deployReceipt.status !== "success" || !deployReceipt.contractAddress) {
    throw new Error("verifier deployment failed: " + deployReceipt.status);
  }
  const verifier = getAddress(deployReceipt.contractAddress);

  const credentialDigest = keccak256(
    encodePacked(
      ["address", "uint256", "address", "uint8", "bool"],
      [verifier, 84532n, presenter.address, tierScore, worldId],
    ),
  );
  const issuerSignature = await issuer.signMessage({ message: { raw: credentialDigest } });
  const issuerParts = splitSignature(issuerSignature);

  const presentationDigest = keccak256(
    encodePacked(
      ["address", "uint256", "address", "uint8", "bool", "bytes32"],
      [verifier, 84532n, presenter.address, minScore, requireWorldId, context],
    ),
  );
  const presenterSignature = await presenter.signMessage({ message: { raw: presentationDigest } });
  const presenterParts = splitSignature(presenterSignature);

  console.log("\nSubmitting on-chain predicate verification...");
  const verifyHash = await wallet.writeContract({
    address: verifier,
    abi,
    functionName: "verifyTrustPredicate",
    args: [
      presenter.address,
      tierScore,
      worldId,
      minScore,
      requireWorldId,
      context,
      issuerParts.v,
      issuerParts.r,
      issuerParts.s,
      presenterParts.v,
      presenterParts.r,
      presenterParts.s,
    ],
    gas: 500_000n,
  });
  const verifyReceipt = await publicClient().waitForTransactionReceipt({ hash: verifyHash });
  if (verifyReceipt.status !== "success") {
    throw new Error("verifier tx failed: " + verifyReceipt.status);
  }

  console.log("\n✅ On-chain verifier demo passed");
  console.log("   verifier:", verifier);
  console.log("   scan:    ", explorerAddr(verifier));
  console.log("   tx:      ", explorerTx(verifyHash));
  console.log("   context: ", context);
  console.log("\nOptional env for reusing issuer identity:");
  console.log(`   ZK_EVM_ISSUER_KEY=${issuerKey}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
