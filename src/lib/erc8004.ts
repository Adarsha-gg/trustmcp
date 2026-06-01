import {
  getAddress,
  isAddress,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import {
  explorerAddr,
  explorerTx,
  publicClient,
  settlerWallet,
} from "./chain";

const REGISTRY = () => process.env.ERC8004_REGISTRY;
const MODE = () => process.env.ERC8004_REGISTRY_MODE ?? "auto";

const ERC8004_RICH_ABI = [
  {
    type: "function",
    name: "submitFeedback",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agent", type: "address" },
      { name: "score", type: "uint8" },
      { name: "tag", type: "string" },
      { name: "uri", type: "string" },
      { name: "snapshotHash", type: "bytes32" },
      { name: "previousHash", type: "bytes32" },
    ],
    outputs: [],
  },
] as const;

const ERC8004_MINIMAL_ABI = [
  {
    type: "function",
    name: "submitFeedback",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agent", type: "address" },
      { name: "score", type: "uint8" },
      { name: "snapshotHash", type: "bytes32" },
    ],
    outputs: [],
  },
] as const;

export type Erc8004SubmissionState = "disabled" | "skipped" | "submitted" | "failed";

export interface Erc8004Submission {
  state: Erc8004SubmissionState;
  registry?: string;
  registryUrl?: string;
  txHash?: string;
  txUrl?: string;
  reason?: string;
}

export interface Erc8004FeedbackInput {
  agentId: string;
  score: number;
  tag: string;
  uri: string;
  snapshotHash: string;
  previousHash: string;
}

export function erc8004RegistryAddress(): Address | null {
  const raw = REGISTRY();
  if (!raw || !isAddress(raw)) return null;
  return getAddress(raw);
}

export function isErc8004Configured(): boolean {
  return Boolean(erc8004RegistryAddress());
}

function submissionBase(registry?: Address): Pick<Erc8004Submission, "registry" | "registryUrl"> {
  return registry
    ? { registry, registryUrl: explorerAddr(registry) }
    : {};
}

function bytes32(value: string): Hex {
  if (value === "0x0") return zeroHash;
  if (/^0x[0-9a-fA-F]{64}$/.test(value)) return value as Hex;
  throw new Error(`expected bytes32 hash, got ${value}`);
}

function scoreUint8(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function agentAddress(agentId: string): Address | null {
  if (!isAddress(agentId)) return null;
  return getAddress(agentId);
}

async function writeRich(
  registry: Address,
  input: Erc8004FeedbackInput,
  agent: Address,
): Promise<Hex> {
  const wallet = settlerWallet();
  const { request } = await publicClient().simulateContract({
    account: wallet.account,
    address: registry,
    abi: ERC8004_RICH_ABI,
    functionName: "submitFeedback",
    args: [
      agent,
      scoreUint8(input.score),
      input.tag,
      input.uri,
      bytes32(input.snapshotHash),
      bytes32(input.previousHash),
    ],
  });
  return wallet.writeContract(request);
}

async function writeMinimal(
  registry: Address,
  input: Erc8004FeedbackInput,
  agent: Address,
): Promise<Hex> {
  const wallet = settlerWallet();
  const { request } = await publicClient().simulateContract({
    account: wallet.account,
    address: registry,
    abi: ERC8004_MINIMAL_ABI,
    functionName: "submitFeedback",
    args: [
      agent,
      scoreUint8(input.score),
      bytes32(input.snapshotHash),
    ],
  });
  return wallet.writeContract(request);
}

export async function submitErc8004Feedback(input: Erc8004FeedbackInput): Promise<Erc8004Submission> {
  const registry = erc8004RegistryAddress();
  if (!registry) {
    return {
      state: "disabled",
      reason: REGISTRY()
        ? "ERC8004_REGISTRY is not a valid EVM address"
        : "ERC8004_REGISTRY is not set",
    };
  }

  const agent = agentAddress(input.agentId);
  if (!agent) {
    return {
      state: "skipped",
      ...submissionBase(registry),
      reason: "write-back agentId is not an EVM address",
    };
  }

  try {
    const mode = MODE();
    let hash: Hex;
    if (mode === "minimal") {
      hash = await writeMinimal(registry, input, agent);
    } else if (mode === "rich") {
      hash = await writeRich(registry, input, agent);
    } else {
      try {
        hash = await writeRich(registry, input, agent);
      } catch {
        hash = await writeMinimal(registry, input, agent);
      }
    }

    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      return {
        state: "failed",
        ...submissionBase(registry),
        txHash: hash,
        txUrl: explorerTx(hash),
        reason: "ERC-8004 feedback transaction reverted",
      };
    }

    return {
      state: "submitted",
      ...submissionBase(registry),
      txHash: hash,
      txUrl: explorerTx(hash),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : "ERC-8004 submission failed";
    return {
      state: "failed",
      ...submissionBase(registry),
      reason,
    };
  }
}
