import { randomBytes } from "node:crypto";
import type { Hex } from "viem";
import { getChain } from "./config";
import {
  ASSET,
  fromAtomic,
  isOnchainConfigured,
  network as onchainNetwork,
  payerAccount,
  payerConfigured,
  publicClient,
  settlerWallet,
  toAtomic,
  usdcAddress,
  usdcDomain,
  USDC_ABI,
} from "./chain";

/**
 * x402 agentic payments.
 *
 * Implements the HTTP 402 "Payment Required" handshake: when an agent calls a
 * paid tool without payment, the gateway answers 402 with an `accepts` block
 * (scheme, amount, payTo, network, asset). The agent attaches an `x-payment`
 * header and retries; the gateway verifies + settles, then runs the tool and
 * returns an `x-payment-response` receipt.
 *
 * Pricing is trust-adjusted upstream (see dynamicPrice), so low-trust agents
 * pay more — bad actors subsidize their own risk.
 *
 * Settlement has two backends, chosen at runtime:
 *   - REAL (Base Sepolia): when X402_SETTLER_KEY etc. are set, the payer signs an
 *     EIP-3009 transferWithAuthorization and the gateway submits it on-chain,
 *     moving real testnet USDC and returning a real Basescan tx hash.
 *   - MOCK: with no chain config, settlement is simulated so the demo runs
 *     offline with zero setup. The wire shape is identical either way.
 */

// Read lazily so env files loaded after import (scripts) are honored. Default is
// a lowercase burn address (viem rejects bad EIP-55 checksums).
const payTo = () => process.env.X402_PAY_TO ?? "0x000000000000000000000000000000000000dead";
const SETTLE_NETWORK = () => (isOnchainConfigured() ? onchainNetwork() : getChain());

export interface X402Requirements {
  x402Version: number;
  accepts: {
    scheme: "exact";
    network: string;
    maxAmountRequired: string; // USD, as a decimal string
    resource: string;
    description: string;
    payTo: string;
    asset: string;
    maxTimeoutSeconds: number;
  }[];
}

export interface PaymentInfo {
  state: "required" | "settled";
  amount: number;
  network: string;
  asset: string;
  txHash?: string;
}

export function buildPaymentRequirements(tool: string, price: number): X402Requirements {
  return {
    x402Version: 1,
    accepts: [
      {
        scheme: "exact",
        network: SETTLE_NETWORK(),
        maxAmountRequired: price.toFixed(3),
        resource: `/api/x402/${tool}`,
        description: `Trust-priced access to ${tool}`,
        payTo: payTo(),
        asset: ASSET,
        maxTimeoutSeconds: 120,
      },
    ],
  };
}

/** EIP-3009 authorization carried inside the x-payment header in real mode. */
interface Authorization {
  from: string;
  to: string;
  value: string; // atomic (6dp) string
  validAfter: string;
  validBefore: string;
  nonce: Hex;
}

interface PaymentPayload {
  scheme: "exact";
  network: string;
  asset: string;
  amount: number; // USD, human-readable
  mode: "eip3009" | "mock";
  payer: string;
  ts: number;
  authorization?: Authorization;
  signature?: Hex;
}

/**
 * Encode a payment authorization (what an agent's wallet attaches). In real mode
 * the payer signs an EIP-3009 transferWithAuthorization for `amount` USDC to the
 * gateway's payTo — gaslessly. In mock mode it's a self-describing stub.
 */
export async function encodePayment(amount: number, payer: string): Promise<string> {
  if (isOnchainConfigured() && payerConfigured()) {
    const account = payerAccount();
    const value = toAtomic(amount).toString();
    const now = Math.floor(Date.now() / 1000);
    const validAfter = "0";
    const validBefore = String(now + 120);
    const nonce = ("0x" + randomBytes(32).toString("hex")) as Hex;

    const domain = await usdcDomain();
    const signature = await account.signTypedData({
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
        from: account.address,
        to: payTo() as Hex,
        value: BigInt(value),
        validAfter: BigInt(validAfter),
        validBefore: BigInt(validBefore),
        nonce,
      },
    });

    const payload: PaymentPayload = {
      scheme: "exact",
      network: onchainNetwork(),
      asset: ASSET,
      amount,
      mode: "eip3009",
      payer: account.address,
      ts: Date.now(),
      authorization: { from: account.address, to: payTo(), value, validAfter, validBefore, nonce },
      signature,
    };
    return Buffer.from(JSON.stringify(payload)).toString("base64");
  }

  // Mock backend — self-contained, no chain.
  const payload: PaymentPayload = {
    scheme: "exact",
    network: getChain(),
    asset: ASSET,
    amount,
    mode: "mock",
    payer,
    ts: Date.now(),
  };
  return Buffer.from(JSON.stringify(payload)).toString("base64");
}

export interface VerifyResult {
  ok: boolean;
  amount: number;
  txHash?: string;
  reason?: string;
  network?: string;
}

/** Verify + settle an x-payment header against the required price. */
export async function verifyAndSettle(header: string | null, required: number): Promise<VerifyResult> {
  if (!header) return { ok: false, amount: 0, reason: "no payment provided" };
  let payload: PaymentPayload;
  try {
    payload = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch {
    return { ok: false, amount: 0, reason: "malformed x-payment header" };
  }

  const amount = Number(payload.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, amount: 0, reason: "invalid payment amount" };
  }
  if (payload.ts && Date.now() - payload.ts > 120_000) {
    return { ok: false, amount, reason: "payment authorization expired" };
  }
  if (amount + 1e-9 < required) {
    return {
      ok: false,
      amount,
      reason: `insufficient: authorized $${amount.toFixed(3)} < $${required.toFixed(3)}`,
    };
  }

  // Real on-chain settlement via EIP-3009.
  if (payload.mode === "eip3009" && payload.authorization && payload.signature) {
    return settleOnchain(payload.authorization, payload.signature, required);
  }

  // Mock settlement — mint a fake receipt so the offline demo is self-contained.
  const txHash = "0x" + randomBytes(20).toString("hex");
  return { ok: true, amount: required, txHash, network: getChain() };
}

/** Submit a signed EIP-3009 authorization on Base Sepolia and await the receipt. */
async function settleOnchain(
  auth: Authorization,
  signature: Hex,
  required: number,
): Promise<VerifyResult> {
  if (!isOnchainConfigured()) {
    return { ok: false, amount: 0, reason: "on-chain settlement requested but gateway not configured" };
  }
  // The signed value must cover the required price (defend against a tampered amount field).
  if (BigInt(auth.value) < toAtomic(required)) {
    return {
      ok: false,
      amount: fromAtomic(BigInt(auth.value)),
      reason: "authorized USDC value below required price",
    };
  }

  try {
    const wallet = settlerWallet();
    const hash = await wallet.writeContract({
      address: usdcAddress(),
      abi: USDC_ABI,
      functionName: "transferWithAuthorization",
      args: [
        auth.from as Hex,
        auth.to as Hex,
        BigInt(auth.value),
        BigInt(auth.validAfter),
        BigInt(auth.validBefore),
        auth.nonce,
        signature,
      ],
    });
    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      return { ok: false, amount: required, txHash: hash, reason: "settlement tx reverted" };
    }
    return { ok: true, amount: required, txHash: hash, network: onchainNetwork() };
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : "settlement failed";
    return { ok: false, amount: required, reason: `on-chain settlement error: ${reason}` };
  }
}

/** Build the x-payment-response receipt header value. */
export function settlementReceipt(info: { amount: number; txHash: string }): string {
  return Buffer.from(
    JSON.stringify({
      success: true,
      txHash: info.txHash,
      amount: info.amount,
      network: SETTLE_NETWORK(),
      asset: ASSET,
    }),
  ).toString("base64");
}

export const PAYMENT_NETWORK = () => SETTLE_NETWORK();
export const PAYMENT_ASSET = ASSET;
