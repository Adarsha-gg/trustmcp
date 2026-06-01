import {
  createPublicClient,
  createWalletClient,
  http,
  getContract,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

/**
 * On-chain plumbing for real x402 USDC settlement on Base Sepolia.
 *
 * Two roles:
 *   - PAYER  (the agent's wallet) signs an EIP-3009 transferWithAuthorization.
 *     It needs testnet USDC but NO ETH — that's the whole point of x402: the
 *     agent never pays gas, it just signs.
 *   - SETTLER (the gateway) submits that authorization on-chain and pays the
 *     gas. It needs a little testnet ETH.
 *
 * Everything is gated behind isOnchainConfigured(): if the keys/RPC aren't set,
 * the gateway falls back to the self-contained mock so the offline demo still
 * runs with zero setup.
 */

export const ASSET = "USDC";
export const USDC_DECIMALS = 6;

// Read lazily so env files loaded after import (scripts) are still picked up.
const RPC_URL = () => process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org";
const USDC_ADDRESS = () =>
  (process.env.USDC_ADDRESS ?? "0x036CbD53842c5426634e7929541eC2318f3dCF7e") as Address;
const PAYER_KEY = () => process.env.X402_PAYER_KEY as Hex | undefined;
const SETTLER_KEY = () => process.env.X402_SETTLER_KEY as Hex | undefined;

/** Minimal USDC (FiatTokenV2_2) ABI — balances + EIP-3009 settlement. */
export const USDC_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "name",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "version",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    // EIP-3009 — settle a signed transfer authorization (bytes-signature overload).
    type: "function",
    name: "transferWithAuthorization",
    stateMutability: "nonpayable",
    inputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" },
      { name: "nonce", type: "bytes32" },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "authorizationState",
    stateMutability: "view",
    inputs: [
      { name: "authorizer", type: "address" },
      { name: "nonce", type: "bytes32" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export function isOnchainConfigured(): boolean {
  return Boolean(SETTLER_KEY() && RPC_URL() && USDC_ADDRESS());
}

export function payerConfigured(): boolean {
  return Boolean(PAYER_KEY());
}

export const network = () => "base-sepolia";
export const usdcAddress = () => USDC_ADDRESS();
export const explorerTx = (hash: string) => `https://sepolia.basescan.org/tx/${hash}`;
export const explorerAddr = (addr: string) =>
  `https://sepolia.basescan.org/address/${addr}`;

export function publicClient() {
  return createPublicClient({ chain: baseSepolia, transport: http(RPC_URL()) });
}

export function payerAccount(): PrivateKeyAccount {
  const key = PAYER_KEY();
  if (!key) throw new Error("X402_PAYER_KEY is not set");
  return privateKeyToAccount(key);
}

export function settlerAccount(): PrivateKeyAccount {
  const key = SETTLER_KEY();
  if (!key) throw new Error("X402_SETTLER_KEY is not set");
  return privateKeyToAccount(key);
}

export function settlerWallet() {
  return createWalletClient({
    account: settlerAccount(),
    chain: baseSepolia,
    transport: http(RPC_URL()),
  });
}

export function usdc() {
  return getContract({ address: USDC_ADDRESS(), abi: USDC_ABI, client: publicClient() });
}

/** Convert a USD amount (1 USDC ≈ $1 on testnet) to atomic 6-decimal units. */
export function toAtomic(usd: number): bigint {
  return BigInt(Math.round(usd * 10 ** USDC_DECIMALS));
}

export function fromAtomic(units: bigint): number {
  return Number(units) / 10 ** USDC_DECIMALS;
}

/**
 * Resolve the token's EIP-712 domain for signing. We read name() / version()
 * off the contract so we never hardcode the wrong domain (a classic EIP-3009
 * footgun where the signature silently fails verification).
 */
export async function usdcDomain() {
  const c = usdc();
  const [name, version] = await Promise.all([
    c.read.name().catch(() => "USDC"),
    c.read.version().catch(() => "2"),
  ]);
  return {
    name: name as string,
    version: version as string,
    chainId: baseSepolia.id,
    verifyingContract: USDC_ADDRESS(),
  } as const;
}
