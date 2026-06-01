/**
 * End-to-end real x402 settlement on Base Sepolia.
 *
 * Signs an EIP-3009 payment authorization as the PAYER and settles it on-chain
 * via the SETTLER — moving real testnet USDC and printing the Basescan tx.
 * This exercises the exact same encodePayment + verifyAndSettle path the gateway
 * uses on a paid tool call.
 *
 *   npx tsx scripts/x402-pay.ts [amountUSD]    # default 0.02
 */
process.loadEnvFile(".env");

import { explorerTx, fromAtomic, payerAccount, usdc } from "../src/lib/chain";
import { encodePayment, verifyAndSettle } from "../src/lib/x402";

async function main() {
  const amount = Number(process.argv[2] ?? "0.02");
  const payTo = process.env.X402_PAY_TO!;
  const token = usdc();
  const payer = payerAccount();

  const before = (await token.read.balanceOf([payer.address])) as bigint;
  console.log(`Paying $${amount.toFixed(3)} USDC from ${payer.address}`);
  console.log(`Payer USDC before: ${fromAtomic(before).toFixed(6)}\n`);

  if (before < BigInt(Math.round(amount * 1e6))) {
    console.log("❌ Payer has insufficient USDC. Fund it: https://faucet.circle.com (Base Sepolia)");
    process.exit(1);
  }

  console.log("1) Agent signs EIP-3009 authorization (gasless)…");
  const header = await encodePayment(amount, payer.address);

  console.log("2) Gateway submits settlement on-chain…");
  const result = await verifyAndSettle(header, amount);

  if (!result.ok) {
    console.log("❌ Settlement failed:", result.reason);
    process.exit(1);
  }

  const after = (await token.read.balanceOf([payer.address])) as bigint;
  console.log("\n✅ SETTLED for real on Base Sepolia");
  console.log("   amount:", result.amount, "USDC");
  console.log("   tx:    ", explorerTx(result.txHash!));
  console.log("   payTo: ", payTo);
  console.log(`   payer USDC after: ${fromAtomic(after).toFixed(6)} (−${fromAtomic(before - after).toFixed(6)})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
