import { createHash } from "node:crypto";
import { anchorAuditRoot, type AnchorResult } from "./anchor";
import { recentDecisions } from "./events";
import type { Decision } from "./types";

export interface AuditEntry {
  index: number;
  decision: Decision;
  previousHash: string;
  decisionHash: string;
  chainHash: string;
}

export interface AuditExport {
  generatedAt: number;
  total: number;
  allowed: number;
  blocked: number;
  chainHead: string;
  anchorTx?: string;
  anchor?: AnchorResult;
  entries: AuditEntry[];
}

const GENESIS = "0".repeat(64);

function sha(input: unknown): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export function buildAuditExport(limit = 100): AuditExport {
  const bounded = Math.max(1, Math.min(200, Math.round(limit)));
  const decisions = recentDecisions(bounded).slice().reverse();
  let previousHash = GENESIS;
  const entries = decisions.map((decision, index) => {
    const decisionHash = sha(decision);
    const chainHash = sha({ previousHash, decisionHash, index });
    const entry: AuditEntry = { index, decision, previousHash, decisionHash, chainHash };
    previousHash = chainHash;
    return entry;
  });

  return {
    generatedAt: Date.now(),
    total: entries.length,
    allowed: entries.filter((e) => e.decision.allow).length,
    blocked: entries.filter((e) => !e.decision.allow).length,
    chainHead: previousHash,
    entries,
  };
}

export async function buildAndAnchorAuditExport(limit = 100): Promise<AuditExport> {
  const audit = buildAuditExport(limit);
  const anchor = await anchorAuditRoot(audit.chainHead);
  return {
    ...audit,
    anchor,
    anchorTx: anchor.state === "anchored" ? anchor.txHash : undefined,
  };
}
