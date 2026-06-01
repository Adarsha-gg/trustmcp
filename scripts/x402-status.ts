/**
 * x402 testnet status — prints your payer/settler wallet addresses, their
 * Base Sepolia balances, and the faucets to fund them.
 *
 *   npx tsx scripts/x402-status.ts
 */
process.loadEnvFile(".env");

import {
  explorerAddr,
  fromAtomic,
  isOnchainConfigured,
  payerAccount,
  payerConfigured,
  publicClient,
  settlerAccount,
  usdc,
} from "../src/lib/chain";

async function main() {
  if (!isOnchainConfigured()) {
    console.log("❌ On-chain settlement NOT configured. Set X402_SETTLER_KEY in .env.");
    process.exit(1);
  }
  const pub = publicClient();
  const token = usdc();

  const payer = payerConfigured() ? payerAccount() : null;
  const settler = settlerAccount();

  console.log("Network: Base Sepolia (chainId 84532)\n");

  if (payer) {
    const [usdcBal] = await Promise.all([token.read.balanceOf([payer.address])]);
    console.log("PAYER (agent — needs USDC, no ETH):");
    console.log("  address:", payer.address);
    console.log("  USDC:   ", fromAtomic(usdcBal as bigint).toFixed(6));
    console.log("  scan:   ", explorerAddr(payer.address), "\n");
  }

  const ethBal = await pub.getBalance({ address: settler.address });
  console.log("SETTLER (gateway — needs ETH for gas):");
  console.log("  address:", settler.address);
  console.log("  ETH:    ", (Number(ethBal) / 1e18).toFixed(6));
  console.log("  scan:   ", explorerAddr(settler.address), "\n");

  console.log("Faucets:");
  console.log("  testnet ETH  → https://portal.cdp.coinbase.com/products/faucet  (select Base Sepolia)");
  console.log("               → https://www.alchemy.com/faucets/base-sepolia");
  console.log("  testnet USDC → https://faucet.circle.com  (select Base Sepolia)");

  const payerOk = payer ? (await token.read.balanceOf([payer.address])) as bigint : 0n;
  const settlerOk = ethBal;
  console.log("\nReady to settle?",
    payerOk > 0n && settlerOk > 0n
      ? "✅ yes — run: npx tsx scripts/x402-pay.ts"
      : "⏳ not yet — fund the wallet(s) above first.");
}

main().catch((e) => { console.error(e); process.exit(1); });
