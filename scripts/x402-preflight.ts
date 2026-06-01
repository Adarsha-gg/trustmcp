/**
 * x402 pre-flight — proves the EIP-3009 signing path is correct WITHOUT spending
 * anything. Signs a real authorization and simulates transferWithAuthorization
 * (an eth_call, no gas, no funds). The revert reason tells us what's true:
 *
 *   "invalid signature"            → domain/signature is WRONG (fix before funding)
 *   "transfer amount exceeds balance" / "insufficient" → signature VALID, just
 *                                      needs the payer funded with USDC ✅
 *   success                        → signature valid AND payer already funded ✅
 *
 *   npx tsx scripts/x402-preflight.ts [amountUSD]
 */
process.loadEnvFile(".env");

import { recoverTypedDataAddress, type Hex } from "viem";
import {
  isOnchainConfigured,
  payerAccount,
  publicClient,
  settlerAccount,
  usdcAddress,
  usdcDomain,
  USDC_ABI,
} from "../src/lib/chain";
import { encodePayment } from "../src/lib/x402";

async function main() {
  if (!isOnchainConfigured()) {
    console.log("❌ Not configured — set X402_SETTLER_KEY in .env");
    process.exit(1);
  }
  const amount = Number(process.argv[2] ?? "0.02");
  const payer = payerAccount();

  // 1. Confirm the token's EIP-712 domain (the classic footgun).
  const domain = await usdcDomain();
  console.log("USDC EIP-712 domain:");
  console.log("  name:    ", domain.name);
  console.log("  version: ", domain.version);
  console.log("  chainId: ", domain.chainId);
  console.log("  contract:", domain.verifyingContract, "\n");

  // 2. Sign a real authorization and decode it back out.
  const header = await encodePayment(amount, payer.address);
  const payload = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  const a = payload.authorization;
  const signature = payload.signature as Hex;

  // 3. Locally recover the signer — must equal the payer.
  const recovered = await recoverTypedDataAddress({
    domain,
    types: {
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message: {
      from: a.from,
      to: a.to,
      value: BigInt(a.value),
      validAfter: BigInt(a.validAfter),
      validBefore: BigInt(a.validBefore),
      nonce: a.nonce,
    },
    signature,
  });
  const sigOk = recovered.toLowerCase() === payer.address.toLowerCase();
  console.log("Local signature recovery:", sigOk ? "✅ matches payer" : `❌ ${recovered}`);
  if (!sigOk) { console.log("Signing is wrong — stop and fix the domain/types."); process.exit(1); }

  // 4. Simulate the on-chain settlement (read-only, no funds needed).
  console.log("\nSimulating transferWithAuthorization on Base Sepolia…");
  try {
    await publicClient().simulateContract({
      account: settlerAccount(),
      address: usdcAddress(),
      abi: USDC_ABI,
      functionName: "transferWithAuthorization",
      args: [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, signature],
    });
    console.log("✅ Simulation PASSED — signature valid and payer already funded. Ready to settle for real.");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const low = msg.toLowerCase();
    if (low.includes("balance") || low.includes("insufficient")) {
      console.log("✅ Signature is VALID (contract accepted it). Revert is only lack of USDC —");
      console.log("   fund the payer and the real settlement will go through.");
    } else if (low.includes("invalid signature") || low.includes("authorization")) {
      console.log("❌ Contract REJECTED the signature — domain/types are wrong. Fix before funding.");
      console.log("   detail:", msg.split("\n")[0]);
    } else {
      console.log("⚠️  Simulation reverted for another reason:");
      console.log("   ", msg.split("\n")[0]);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
