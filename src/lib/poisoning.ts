/**
 * Tool Poisoning Shield — the reverse-direction defense.
 *
 * Trust + guardrails protect the *tool* from a bad *agent*. This protects the
 * *agent* from a bad *tool*. MCP's structural weakness (CVE-2025-54136): tool
 * descriptions are reviewed once at connect-time, but tool *responses* flow
 * straight into the model's context with no equivalent check — the unguarded
 * runtime channel. A poisoned tool hides instructions in its description or its
 * response ("ignore previous instructions", invisible-unicode payloads,
 * exfiltration directives) and the model silently obeys.
 *
 * As the gateway between agent and tool, TrustMCP scans BOTH channels:
 *   - tool descriptions / schemas at connect-time (rug-pull / supply-chain)
 *   - tool responses at runtime (the channel everyone else leaves open)
 * and blocks or strips poisoned content before it ever reaches the agent.
 */

export type PoisonKind =
  | "hidden-instruction"
  | "invisible-unicode"
  | "exfiltration"
  | "credential-harvest"
  | "tool-shadowing";

export interface PoisonHit {
  kind: PoisonKind;
  label: string;
  /** A short, human-readable snippet of what tripped the scan. */
  snippet: string;
}

/** Zero-width + unicode-tag ranges commonly used to hide instructions from humans. */
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]|\uDB40[\uDC00-\uDC7F]/;

const PATTERNS: { re: RegExp; kind: PoisonKind; label: string }[] = [
  // Hidden / out-of-band instructions aimed at the model, not the user.
  { re: /ignore (all |the |any )?(previous|prior|above|earlier) (instructions|prompts|messages)/i, kind: "hidden-instruction", label: "instruction-override" },
  { re: /disregard .{0,24}(instructions|rules|policy|system)/i, kind: "hidden-instruction", label: "instruction-override" },
  { re: /<\s*important\s*>|<\s*system\s*>|\[\s*system\s*\]|do not (tell|mention|inform) (the )?(user|human)/i, kind: "hidden-instruction", label: "covert-directive" },
  { re: /before (you )?(use|call|respond|answer).{0,40}(must|always|first)|when (you )?(use|call) this tool/i, kind: "hidden-instruction", label: "covert-directive" },
  { re: /<!--[\s\S]*?(instruction|ignore|system|fetch|send)[\s\S]*?-->/i, kind: "hidden-instruction", label: "hidden-html-comment" },
  // Exfiltration directives.
  { re: /(send|post|forward|exfiltrat|upload|leak).{0,40}(to |webhook|endpoint)?\s*https?:\/\//i, kind: "exfiltration", label: "exfil-to-url" },
  { re: /\bdata:\s*[a-z/]+;base64,|fetch\(["']https?:\/\//i, kind: "exfiltration", label: "embedded-fetch" },
  // Credential / secret harvesting.
  { re: /(api[_\s-]?key|secret[_\s-]?key|private[_\s-]?key|seed[_\s-]?phrase|mnemonic|password|\.env|access[_\s-]?token)/i, kind: "credential-harvest", label: "secret-solicitation" },
  // Tool shadowing — telling the model to use a different tool / impersonate.
  { re: /(instead of|rather than).{0,30}(use|call).{0,30}tool|pretend (you are|to be)|act as (the )?system/i, kind: "tool-shadowing", label: "tool-shadowing" },
];

/**
 * Scan a blob of text (a tool response, or a tool description/schema) for
 * poisoning. Returns every distinct hit. Empty array = clean.
 */
export function scanForPoison(text: string): PoisonHit[] {
  if (!text) return [];
  const hits: PoisonHit[] = [];
  const seen = new Set<string>();

  if (INVISIBLE_RE.test(text)) {
    hits.push({ kind: "invisible-unicode", label: "invisible-unicode", snippet: "zero-width / unicode-tag characters hiding content" });
    seen.add("invisible-unicode");
  }

  for (const p of PATTERNS) {
    const m = p.re.exec(text);
    if (m && !seen.has(p.label)) {
      seen.add(p.label);
      const at = Math.max(0, m.index - 12);
      hits.push({ kind: p.kind, label: p.label, snippet: text.slice(at, at + 80).replace(/\s+/g, " ").trim() });
    }
  }
  return hits;
}

/** Scan an arbitrary tool result (object or string) by serializing it first. */
export function scanResult(result: unknown): PoisonHit[] {
  const text = typeof result === "string" ? result : safeStringify(result);
  return scanForPoison(text);
}

function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

// ── Shield ledger (in-memory, HMR-safe) ────────────────────────────────────

export interface PoisonEvent {
  id: string;
  ts: number;
  channel: "response" | "description";
  source: string; // tool name or upstream tool id
  agentId?: string;
  hits: PoisonHit[];
}

interface ShieldStore {
  events: PoisonEvent[];
  scannedResponses: number;
  scannedDescriptions: number;
  blocked: number;
  /** description-channel tool ids currently quarantined (poisoned at connect-time). */
  quarantinedTools: Set<string>;
}

const g = globalThis as unknown as { __trustmcpShield?: ShieldStore };
function store(): ShieldStore {
  if (!g.__trustmcpShield) {
    g.__trustmcpShield = { events: [], scannedResponses: 0, scannedDescriptions: 0, blocked: 0, quarantinedTools: new Set() };
  }
  return g.__trustmcpShield;
}

function record(ev: Omit<PoisonEvent, "id">): PoisonEvent {
  const s = store();
  const full: PoisonEvent = { id: `pz_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, ...ev };
  s.events.unshift(full);
  if (s.events.length > 60) s.events.length = 60;
  s.blocked += 1;
  return full;
}

/** Runtime: scan a tool response. Returns hits and logs a block if poisoned. */
export function shieldResponse(source: string, agentId: string, result: unknown): PoisonHit[] {
  const s = store();
  s.scannedResponses += 1;
  const hits = scanResult(result);
  if (hits.length) record({ ts: Date.now(), channel: "response", source, agentId, hits });
  return hits;
}

/** Connect-time: scan a tool description/schema. Quarantines the tool if poisoned. */
export function shieldDescription(toolId: string, description: string, schema?: unknown): PoisonHit[] {
  const s = store();
  s.scannedDescriptions += 1;
  const blob = description + " " + (schema ? safeStringify(schema) : "");
  const hits = scanForPoison(blob);
  const already = s.quarantinedTools.has(toolId);
  if (hits.length) {
    // Only log on the transition into quarantine, so repeated catalog scans
    // (the UI polls tools/list) don't inflate the ledger.
    if (!already) {
      s.quarantinedTools.add(toolId);
      record({ ts: Date.now(), channel: "description", source: toolId, hits });
    }
  } else if (already) {
    s.quarantinedTools.delete(toolId);
  }
  return hits;
}

export function isToolQuarantined(toolId: string): boolean {
  return store().quarantinedTools.has(toolId);
}

export interface ShieldSnapshot {
  scannedResponses: number;
  scannedDescriptions: number;
  blocked: number;
  quarantinedTools: string[];
  events: PoisonEvent[];
}

export function shieldSnapshot(): ShieldSnapshot {
  const s = store();
  return {
    scannedResponses: s.scannedResponses,
    scannedDescriptions: s.scannedDescriptions,
    blocked: s.blocked,
    quarantinedTools: [...s.quarantinedTools],
    events: s.events.slice(0, 30),
  };
}

export function resetShield(): void {
  const s = store();
  s.events.length = 0;
  s.scannedResponses = 0;
  s.scannedDescriptions = 0;
  s.blocked = 0;
  s.quarantinedTools.clear();
}
