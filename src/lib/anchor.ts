import {
  getAddress,
  isAddress,
  type Address,
  type Hex,
} from "viem";
import {
  explorerAddr,
  explorerTx,
  publicClient,
  settlerAccount,
  settlerWallet,
} from "./chain";

const ANCHOR_CONTRACT = () => process.env.AUDIT_ANCHOR_CONTRACT;

const AUDIT_ANCHOR_ABI = [
  {
    type: "function",
    name: "anchor",
    stateMutability: "nonpayable",
    inputs: [{ name: "chainHead", type: "bytes32" }],
    outputs: [],
  },
] as const;

export type AnchorState = "disabled" | "anchored" | "failed";

export interface AnchorResult {
  state: AnchorState;
  chainHead: string;
  txHash?: string;
  txUrl?: string;
  contract?: string;
  contractUrl?: string;
  mode?: "contract" | "calldata";
  reason?: string;
}

function configuredContract(): Address | null {
  const raw = ANCHOR_CONTRACT();
  if (!raw || !isAddress(raw)) return null;
  return getAddress(raw);
}

function asBytes32(chainHead: string): Hex {
  const normalized = chainHead.startsWith("0x") ? chainHead : `0x${chainHead}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error(`expected 32-byte audit chain head, got ${chainHead}`);
  }
  return normalized as Hex;
}

function contractBase(contract: Address): Pick<AnchorResult, "contract" | "contractUrl"> {
  return { contract, contractUrl: explorerAddr(contract) };
}

export function anchorContractAddress(): Address | null {
  return configuredContract();
}

export async function anchorAuditRoot(chainHead: string): Promise<AnchorResult> {
  let root: Hex;
  try {
    root = asBytes32(chainHead);
  } catch (err) {
    return {
      state: "failed",
      chainHead,
      reason: err instanceof Error ? err.message : "invalid audit chain head",
    };
  }

  const contract = configuredContract();

  try {
    const wallet = settlerWallet();
    const hash = contract
      ? await anchorWithContract(contract, root)
      : await wallet.sendTransaction({
          account: settlerAccount(),
          to: settlerAccount().address,
          value: 0n,
          data: root,
        });

    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      return {
        state: "failed",
        chainHead,
        ...(contract ? contractBase(contract) : {}),
        mode: contract ? "contract" : "calldata",
        txHash: hash,
        txUrl: explorerTx(hash),
        reason: "audit anchor transaction reverted",
      };
    }

    return {
      state: "anchored",
      chainHead,
      ...(contract ? contractBase(contract) : {}),
      mode: contract ? "contract" : "calldata",
      txHash: hash,
      txUrl: explorerTx(hash),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : "audit anchor failed";
    const missingSettler = reason.includes("X402_SETTLER_KEY");
    return {
      state: missingSettler ? "disabled" : "failed",
      chainHead,
      ...(contract ? contractBase(contract) : {}),
      mode: contract ? "contract" : "calldata",
      reason,
    };
  }
}

async function anchorWithContract(contract: Address, root: Hex): Promise<Hex> {
  const wallet = settlerWallet();
  const { request } = await publicClient().simulateContract({
    account: wallet.account,
    address: contract,
    abi: AUDIT_ANCHOR_ABI,
    functionName: "anchor",
    args: [root],
  });
  return wallet.writeContract(request);
}
