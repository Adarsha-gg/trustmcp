import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

/**
 * ERC-8004 reputation READ + score — the trust brain, owned in-house.
 *
 * This replaces the `@valiron/sdk` *read* path in trust.ts. Instead of asking a
 * third party for an agent's score, we read the ERC-8004 Identity + Reputation
 * registries directly and compute the score ourselves. The graph we depend on is
 * now ours.
 *
 * ABIs + scoring are ported from the ctrlz codebase (the real `getClients` /
 * `getSummary` / `giveFeedback` interface from abis/ReputationRegistry.json and
 * the money-weighted scoring shape from web/lib/google/bigquery.ts), so this is
 * not a guessed interface.
 *
 * NOTE: the existing `erc8004.ts` (write-back) uses a non-canonical
 * `submitFeedback(agent,score,…)` ABI keyed by EVM address. The real registry
 * exposes `giveFeedback(agentId uint256, …)`. `giveFeedbackOnchain()` below is the
 * correct interface; reconcile the old write-back path to it.
 *
 * Chain config is INDEPENDENT of x402 settlement (chain.ts → Base Sepolia),
 * because the registered-agent population currently lives on Ethereum mainnet.
 * Point ERC8004_RPC_URL / ERC8004_*_REGISTRY wherever you read from; defaults are
 * the Ethereum Foundation mainnet deployment (canonical 0x8004… addresses).
 */

// --- Config (lazy env reads, same pattern as chain.ts) -----------------------

const CHAIN_ID = () => Number(process.env.ERC8004_CHAIN_ID ?? 1);
const RPC_URL = () => process.env.ERC8004_RPC_URL ?? "https://eth.llamarpc.com";
const IDENTITY_REGISTRY = () =>
  (process.env.ERC8004_IDENTITY_REGISTRY ??
    "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432") as Address;
const REPUTATION_REGISTRY = () =>
  (process.env.ERC8004_REPUTATION_REGISTRY ??
    "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63") as Address;
const VALIDATION_REGISTRY = () =>
  (process.env.ERC8004_VALIDATION_REGISTRY ??
    "0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58") as Address;
// Optional writer key — only needed to push feedback write-backs on-chain.
const WRITER_KEY = () => process.env.ERC8004_WRITER_KEY as Hex | undefined;

export const erc8004ReadConfigured = () => Boolean(RPC_URL() && REPUTATION_REGISTRY());
export const erc8004WriterConfigured = () => Boolean(WRITER_KEY());
export const validationRegistry = () => VALIDATION_REGISTRY();

// --- Minimal ABIs (subset ported from ctrlz abis/ReputationRegistry.json) ----

export const REPUTATION_ABI = [
  {
    type: "function",
    name: "getClients",
    stateMutability: "view",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "address[]" }],
  },
  {
    type: "function",
    name: "getSummary",
    stateMutability: "view",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "clientAddresses", type: "address[]" },
      { name: "tag1", type: "string" },
      { name: "tag2", type: "string" },
    ],
    outputs: [
      { name: "count", type: "uint64" },
      { name: "summaryValue", type: "int128" },
      { name: "summaryValueDecimals", type: "uint8" },
    ],
  },
  {
    type: "function",
    name: "giveFeedback",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "value", type: "int128" },
      { name: "valueDecimals", type: "uint8" },
      { name: "tag1", type: "string" },
      { name: "tag2", type: "string" },
      { name: "endpoint", type: "string" },
      { name: "feedbackURI", type: "string" },
      { name: "feedbackHash", type: "bytes32" },
    ],
    outputs: [],
  },
] as const;

export const IDENTITY_ABI = [
  {
    type: "function",
    name: "getAgentWallet",
    stateMutability: "view",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

// --- Clients -----------------------------------------------------------------

function chain() {
  return defineChain({
    id: CHAIN_ID(),
    name: `erc8004-${CHAIN_ID()}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [RPC_URL()] } },
  });
}

export function reputationClient() {
  return createPublicClient({ chain: chain(), transport: http(RPC_URL()) });
}

function writerAccount(): PrivateKeyAccount {
  const key = WRITER_KEY();
  if (!key) throw new Error("ERC8004_WRITER_KEY is not set");
  return privateKeyToAccount(key);
}

function writerWallet() {
  return createWalletClient({ account: writerAccount(), chain: chain(), transport: http(RPC_URL()) });
}

// --- Reputation read ---------------------------------------------------------

export interface AgentReputation {
  agentId: bigint;
  wallet: Address | null;
  feedbackCount: number;
  uniqueClients: number;
  /** Average feedback value normalised to a 0–100 scale (ERC-8004 client convention). */
  averageScore: number | null;
  hasOnchain: boolean;
}

/** Parse a gateway agent id into an ERC-8004 numeric token id, or null if it isn't one. */
export function toAgentId(agentId: string): bigint | null {
  const trimmed = agentId.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  try {
    return BigInt(trimmed);
  } catch {
    return null;
  }
}

/**
 * Read an agent's on-chain reputation: the clients that rated it and the
 * aggregate summary across all of them. Mirrors the ctrlz read path.
 */
export async function readAgentReputation(agentId: bigint): Promise<AgentReputation> {
  const client = reputationClient();
  const rep = REPUTATION_REGISTRY();

  const clients = (await client.readContract({
    address: rep,
    abi: REPUTATION_ABI,
    functionName: "getClients",
    args: [agentId],
  })) as readonly Address[];

  const [count, summaryValue, decimals] = (await client.readContract({
    address: rep,
    abi: REPUTATION_ABI,
    functionName: "getSummary",
    args: [agentId, clients as Address[], "", ""],
  })) as readonly [bigint, bigint, number];

  const feedbackCount = Number(count);
  const averageScore =
    feedbackCount > 0
      ? clamp(Number(summaryValue) / 10 ** Number(decimals) / feedbackCount, 0, 100)
      : null;

  let wallet: Address | null = null;
  try {
    wallet = (await client.readContract({
      address: IDENTITY_REGISTRY(),
      abi: IDENTITY_ABI,
      functionName: "getAgentWallet",
      args: [agentId],
    })) as Address;
  } catch {
    // identity read is best-effort; reputation is the load-bearing signal
  }

  return {
    agentId,
    wallet,
    feedbackCount,
    uniqueClients: clients.length,
    averageScore,
    hasOnchain: feedbackCount > 0,
  };
}

/**
 * Score an agent 0–100 from its on-chain reputation. Ported from ctrlz's
 * scoreAgent money-weighted shape, reduced to the signals we can read cheaply
 * on-chain (count, distinct clients, average). Event-derived penalties
 * (burst/repeat/mega-rater) can be layered in later from an indexer.
 */
export function scoreReputation(rep: AgentReputation): number {
  if (rep.feedbackCount === 0) return 0; // unknown → pending sandbox upstream
  const clientLift = Math.min(rep.uniqueClients * 1.8, 22);
  const volumeLift = Math.min(rep.feedbackCount * 1.4, 40);
  const scoreLift = rep.averageScore === null ? 0 : clamp(rep.averageScore, 0, 100) * 0.2;
  const raw = 8 + clientLift + volumeLift + scoreLift;
  return Math.round(clamp(raw, 0, 100));
}

// --- Reputation write-back (correct giveFeedback ABI) ------------------------

export interface FeedbackWrite {
  agentId: bigint;
  /** Settlement-derived score on a 0–100 scale (positive = boost, e.g. paid call honored). */
  value: number;
  endpoint: string;
  feedbackURI?: string;
  feedbackHash?: Hex;
  tag1?: string;
  tag2?: string;
}

/**
 * Write settlement-derived feedback to the ERC-8004 Reputation registry via the
 * real `giveFeedback` interface. Every gateway decision becomes an on-chain
 * signal in OUR graph. Requires ERC8004_WRITER_KEY.
 */
export async function giveFeedbackOnchain(fb: FeedbackWrite): Promise<{ txHash: Hex }> {
  if (!erc8004WriterConfigured()) {
    throw new Error("ERC8004_WRITER_KEY not configured — cannot write feedback on-chain");
  }
  const wallet = writerWallet();
  const txHash = await wallet.writeContract({
    address: REPUTATION_REGISTRY(),
    abi: REPUTATION_ABI,
    functionName: "giveFeedback",
    args: [
      fb.agentId,
      BigInt(Math.round(fb.value)),
      0, // valueDecimals: integer 0–100 scale
      fb.tag1 ?? "trustmcp",
      fb.tag2 ?? "",
      fb.endpoint,
      fb.feedbackURI ?? "",
      fb.feedbackHash ?? (zeroHash as Hex),
    ],
  });
  return { txHash };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
