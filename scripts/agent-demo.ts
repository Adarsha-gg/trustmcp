/**
 * A standalone "AI agent" paying for a tool with x402 — the real client loop.
 *
 * This script is NOT the gateway. It's an autonomous agent with its own wallet
 * that calls a paid tool, gets a 402, signs an EIP-3009 payment with its wallet,
 * retries, and gets the result — moving real USDC on Base Sepolia. Nobody tells
 * it the price up front; it discovers and pays for it mid-call.
 *
 *   (dev server must be running)  npx tsx scripts/agent-demo.ts
 */
process.loadEnvFile(".env");

import { payerAccount, explorerTx } from "../src/lib/chain";
// encodePayment = "the agent's wallet signs the payment authorization".
import { encodePayment } from "../src/lib/x402";

const BASE = process.env.TRUSTMCP_URL ?? "http://localhost:3000";
const TOOL = "get_market_data";
const AGENT_ID = "aaa-trusted-agent";

async function main() {
  const wallet = payerAccount();
  console.log(`🤖 Agent ${AGENT_ID} (wallet ${wallet.address})`);
  console.log(`   wants to call "${TOOL}" on the TrustMCP gateway.\n`);

  // ── Step 1: call the tool with no payment → expect a 402 challenge ──────────
  console.log("1) POST the tool call (no payment attached)…");
  const challenge = await fetch(`${BASE}/api/x402/${TOOL}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-agent-id": AGENT_ID },
    body: JSON.stringify({ symbol: "BTC" }),
  });

  if (challenge.status !== 402) {
    console.log(`   Unexpected ${challenge.status}:`, await challenge.text());
    process.exit(1);
  }
  const requirements = await challenge.json();
  const accept = requirements.accepts[0];
  const price = Number(accept.maxAmountRequired);
  console.log(`   ← 402 Payment Required: $${price} ${accept.asset} on ${accept.network}`);
  console.log(`     pay to ${accept.payTo}\n`);

  // ── Step 2: the agent's wallet signs an EIP-3009 authorization (gasless) ────
  console.log("2) Agent wallet signs an EIP-3009 payment authorization (no gas)…");
  const xPayment = await encodePayment(price, wallet.address);
  console.log("   ← signed. attaching as x-payment header.\n");

  // ── Step 3: retry the call WITH the payment → gateway settles + runs tool ───
  console.log("3) Retry the tool call with x-payment…");
  const paid = await fetch(`${BASE}/api/x402/${TOOL}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-agent-id": AGENT_ID,
      "x-payment": xPayment,
    },
    body: JSON.stringify({ symbol: "BTC" }),
  });

  if (!paid.ok) {
    console.log(`   ✗ ${paid.status}:`, await paid.text());
    process.exit(1);
  }
  const body = await paid.json();
  const receiptHeader = paid.headers.get("x-payment-response");
  const receipt = receiptHeader
    ? JSON.parse(Buffer.from(receiptHeader, "base64").toString("utf8"))
    : null;

  console.log("   ← 200 OK\n");
  console.log("✅ Agent got the tool result it paid for:");
  console.log("   result:", JSON.stringify(body.result));
  if (receipt) {
    console.log("   paid:  ", receipt.amount, receipt.asset, "on", receipt.network);
    console.log("   tx:    ", explorerTx(receipt.txHash));
  }
  console.log("\nThe agent discovered the price, paid with its own wallet, and got");
  console.log("the data — real USDC settled on-chain, no human in the loop.");
}

main().catch((e) => { console.error(e); process.exit(1); });
