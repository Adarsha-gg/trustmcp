/**
 * Compile + deploy contracts/TrustMcpReputation.sol to Base Sepolia using the
 * settler wallet, then print the address (and the line to paste into .env).
 *
 *   npx tsx scripts/deploy-reputation-registry.ts
 */
process.loadEnvFile(".env");

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Abi, Hex } from "viem";
import { explorerAddr, explorerTx, publicClient, settlerWallet } from "../src/lib/chain";

const require = createRequire(import.meta.url);
const solc = require("solc");

function compile() {
  const source = readFileSync("contracts/TrustMcpReputation.sol", "utf8");
  const input = {
    language: "Solidity",
    sources: { "TrustMcpReputation.sol": { content: source } },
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
  const c = out.contracts["TrustMcpReputation.sol"].TrustMcpReputation;
  return { abi: c.abi as Abi, bytecode: ("0x" + c.evm.bytecode.object) as Hex };
}

async function main() {
  const { abi, bytecode } = compile();
  const wallet = settlerWallet();
  console.log("Deployer (settler):", wallet.account.address);
  console.log("Deploying TrustMcpReputation to Base Sepolia…");

  const hash = await wallet.deployContract({ abi, bytecode });
  console.log("deploy tx:", explorerTx(hash));
  const receipt = await publicClient().waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error("deployment failed: " + receipt.status);
  }

  console.log("\n✅ Deployed");
  console.log("   address:", receipt.contractAddress);
  console.log("   scan:   ", explorerAddr(receipt.contractAddress));
  console.log("\nAdd this to .env:");
  console.log(`   ERC8004_REGISTRY=${receipt.contractAddress}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
