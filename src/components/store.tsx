"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { derivePresentationKey, presentationId, proveWithCredential } from "@/lib/zk-client";
import type { AgentPassport } from "@/lib/types";
import type { TrustCredential } from "@/lib/zk-trust";

export type Decision = {
  id: string;
  ts: number;
  agentId: string;
  tool: string;
  kind?: "tool" | "api";
  upstream?: string;
  allow: boolean;
  blockedBy?: string;
  score: number;
  tier: string;
  riskLevel: "GREEN" | "YELLOW" | "RED";
  route: string;
  price: number;
  reasons: string[];
  source: "live" | "mock" | "zk";
  payment?: { state: "required" | "settled"; amount: number; network: string; asset: string; txHash?: string };
};

export type { AgentPassport };

export type Upstream = {
  id: string;
  name: string;
  baseUrl: string;
  pricePerCall: number;
  minScore: number;
  description: string;
  builtin?: boolean;
};

export type Tool = { name: string; description: string; risk: "GREEN" | "YELLOW" | "RED"; minScore: number; basePrice: number };
export type Agent = { id: string; label: string; blurb: string; expected: string };
export type Mode = "auto" | "live" | "mock";
export type IncidentMode = "normal" | "fail_closed" | "read_only";

type TierQuota = Partial<Record<"AAA" | "AA" | "A" | "BAA" | "BA" | "B" | "CAA" | "CA" | "C", number>>;

export type GuardrailsSnapshot = {
  policy: {
    budgetUsd: number;
    velocityUsd: number;
    velocityWindowMs: number;
    quotaWindowMs: number;
    tierQuotas: TierQuota;
    burstMax: number;
    burstWindowMs: number;
    quarantineMs: number;
  };
  agents: { agentId: string; spend: number; budgetPct: number; callsInQuotaWindow: number; violations: number; quarantined: boolean }[];
  alerts: { id: string; ts: number; agentId: string; tool: string; type: string; message: string }[];
};

export type ApprovalRequest = {
  id: string; key: string; ts: number; agentId: string; tool: string;
  amountUsd: number | null; argsPreview: string; reason: string;
  status: "pending" | "approved" | "denied"; resolvedAt?: number;
};
export type ApprovalsSnapshot = { pending: ApprovalRequest[]; resolved: ApprovalRequest[]; thresholdUsd: number };

export type ToolPolicy = { minScore: number; basePrice: number; requiresApproval: boolean | null };
export type PolicyDoc = {
  tools: Record<string, ToolPolicy>;
  guardrails: {
    budgetUsd: number;
    velocityUsd: number;
    burstMax: number;
    quarantineMinutes: number;
    quotaWindowMinutes: number;
    tierQuotas: TierQuota;
  };
  approvalThresholdUsd: number;
};
export type PolicyState = { policy: PolicyDoc; tools: { name: string; risk: string; description: string }[] };
export type PolicyPatch = {
  tools?: Record<string, Partial<ToolPolicy>>;
  guardrails?: Partial<PolicyDoc["guardrails"]>;
  approvalThresholdUsd?: number;
};

export type McpUpstream = {
  id: string; name: string; url: string; minScore: number; pricePerCall: number;
  risk: string; builtin: boolean; reachable: boolean;
  tools: { name: string; description: string }[];
};
export type McpUpstreamsSnapshot = { upstreams: McpUpstream[] };

export type ZkInfo = {
  issuerPublicKey: string;
  selfTest: {
    proveVerify: boolean;
    tamperRejected: boolean;
    wrongTierRejected: boolean;
    unlinkablePresentations: boolean;
  };
};
export type ZkProofResult = {
  proof: string; ctx: string; presentationId: string; localProver: boolean; unlinkable: boolean;
  revealed: { tierBand: string; worldId: boolean; commitment: string };
  hidden: { agentId: string; wallet: string; exactScore: number; onchainReputation: string };
  proofBytes: number;
};
type ZkCredentialResult = {
  credential: TrustCredential;
  mode: string;
  unlinkable: boolean;
  revealed: ZkProofResult["revealed"];
  hidden: ZkProofResult["hidden"];
};

export type OnboardView = {
  handle: string; wallet: string | null; score: number; tier: string; graduated: boolean;
  steps: { keyProven: boolean; worldIdLinked: boolean; sandboxRan: boolean };
  nonce: string;
  checklist: { step: string; done: boolean; tool: string }[];
  reach: { reachable: string[]; locked: { tool: string; needs: number }[] };
};
export type OnboardResult = { ok?: boolean; error?: string; view?: OnboardView } & Partial<OnboardView>;

export type PoisonHit = { kind: string; label: string; snippet: string };
export type PoisonEvent = { id: string; ts: number; channel: "response" | "description"; source: string; agentId?: string; hits: PoisonHit[] };
export type ShieldSnapshot = {
  scannedResponses: number; scannedDescriptions: number; blocked: number;
  quarantinedTools: string[]; events: PoisonEvent[];
};
export type NewMcpUpstream = { id: string; name: string; url: string; minScore: number; risk: string };

export type Verdict = "BOOST" | "PENALIZE" | "WATCH" | "NEUTRAL";
export type ReputationSnapshot = {
  chainHead: string;
  committed: number;
  pendingSignals: number;
  agents: { agentId: string; delta: number; good: number; bad: number; pending: number; verdict: Verdict; suggestedScore: number }[];
  signals: { id: string; ts: number; agentId: string; tool: string; kind: string; delta: number; note: string }[];
  writeback: {
    id: string; agentId: string; delta: number; signals: number; verdict: Verdict;
    feedback: { agentId: string; score: number; tag: string; uri: string };
    snapshotHash: string; previousHash: string; committedAt: number;
  }[];
};

type Stats = { calls: number; allowed: number; blocked: number; paid: number; revenue: number };

export type GateResponse = {
  decision: Decision;
  paymentRequired?: boolean | Record<string, unknown>;
  settlement?: { amount: number; txHash: string } | null;
  http?: { status: number; bodyPreview: string };
  result?: unknown;
};

export type NewUpstream = { name: string; baseUrl: string; pricePerCall: number; minScore: number };

export interface GatewayStore {
  decisions: Decision[];
  stats: Stats;
  upstreams: Upstream[];
  tools: Tool[];
  agents: Agent[];
  mode: Mode;
  chain: string;
  operator: boolean;
  incident: IncidentMode;
  connected: boolean;
  streaming: boolean;
  guardrails: GuardrailsSnapshot | null;
  reputation: ReputationSnapshot | null;
  approvals: ApprovalsSnapshot | null;
  policy: PolicyState | null;
  mcpUpstreams: McpUpstreamsSnapshot | null;
  shield: ShieldSnapshot | null;
  zk: ZkInfo | null;
  attackBusy: boolean;
  lastAttack: { total: number; allowed: number; blocked: number } | null;
  setStreaming: (b: boolean) => void;
  setMode: (m: Mode) => void;
  setIncident: (m: IncidentMode) => void;
  gate: (agentId: string, kind: "tool" | "api", target: string) => Promise<GateResponse | null>;
  inspect: (agentId: string) => Promise<AgentPassport | null>;
  refreshGuardrails: () => Promise<void>;
  resetGuardrails: () => Promise<void>;
  refreshReputation: () => Promise<void>;
  commitWriteback: () => Promise<number>;
  refreshApprovals: () => Promise<void>;
  resolveApproval: (id: string, approve: boolean) => Promise<void>;
  refreshPolicy: () => Promise<void>;
  savePolicy: (patch: PolicyPatch) => Promise<void>;
  resetPolicy: () => Promise<void>;
  refreshMcpUpstreams: () => Promise<void>;
  registerMcpUpstream: (input: NewMcpUpstream) => Promise<{ ok: boolean; error?: string }>;
  removeMcpUpstream: (id: string) => Promise<void>;
  callProxiedTool: (agentId: string, tool: string, args: Record<string, unknown>) => Promise<unknown>;
  refreshShield: () => Promise<void>;
  resetShield: () => Promise<void>;
  refreshZk: () => Promise<void>;
  generateProof: (agentId: string) => Promise<ZkProofResult | null>;
  callWithProof: (proof: string, tool: string, args: Record<string, unknown>) => Promise<{ allowed: boolean; tier?: string; denied?: boolean; message?: string; result?: unknown }>;
  onboardCall: (tool: string, args: Record<string, unknown>) => Promise<OnboardResult>;
  addUpstream: (input: NewUpstream) => Promise<{ ok: boolean; error?: string }>;
  removeUpstream: (id: string) => Promise<void>;
  runSampleTraffic: () => Promise<void>;
  runAttackWave: () => Promise<void>;
}

const MAX_FEED = 60;
const Ctx = createContext<GatewayStore | null>(null);
export const useGateway = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useGateway must be used within GatewayProvider");
  return c;
};

function statsFrom(list: Decision[]): Stats {
  return list.reduce<Stats>(
    (s, d) => ({
      calls: s.calls + 1,
      allowed: s.allowed + (d.allow ? 1 : 0),
      blocked: s.blocked + (d.allow ? 0 : 1),
      paid: s.paid + (d.payment?.state === "settled" ? 1 : 0),
      revenue: s.revenue + (d.payment?.state === "settled" ? d.payment.amount : 0),
    }),
    { calls: 0, allowed: 0, blocked: 0, paid: 0, revenue: 0 },
  );
}

export function GatewayProvider({ children }: { children: React.ReactNode }) {
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [stats, setStats] = useState<Stats>({ calls: 0, allowed: 0, blocked: 0, paid: 0, revenue: 0 });
  const [upstreams, setUpstreams] = useState<Upstream[]>([]);
  const [tools, setTools] = useState<Tool[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [mode, setModeState] = useState<Mode>("auto");
  const [chain, setChain] = useState("ethereum");
  const [operator, setOperator] = useState(false);
  const [incident, setIncidentState] = useState<IncidentMode>("normal");
  const [connected, setConnected] = useState(false);
  const [streaming, setStreaming] = useState(true);
  const [guardrails, setGuardrails] = useState<GuardrailsSnapshot | null>(null);
  const [reputation, setReputation] = useState<ReputationSnapshot | null>(null);
  const [approvals, setApprovals] = useState<ApprovalsSnapshot | null>(null);
  const [policy, setPolicy] = useState<PolicyState | null>(null);
  const [mcpUpstreams, setMcpUpstreams] = useState<McpUpstreamsSnapshot | null>(null);
  const [shield, setShield] = useState<ShieldSnapshot | null>(null);
  const [zk, setZk] = useState<ZkInfo | null>(null);
  const [attackBusy, setAttackBusy] = useState(false);
  const [lastAttack, setLastAttack] = useState<{ total: number; allowed: number; blocked: number } | null>(null);

  const bump = useCallback((d: Decision) => {
    setStats((s) => ({
      calls: s.calls + 1,
      allowed: s.allowed + (d.allow ? 1 : 0),
      blocked: s.blocked + (d.allow ? 0 : 1),
      paid: s.paid + (d.payment?.state === "settled" ? 1 : 0),
      revenue: s.revenue + (d.payment?.state === "settled" ? d.payment.amount : 0),
    }));
  }, []);

  const loadConfig = useCallback(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((d) => {
        if (d.mode) setModeState(d.mode);
        if (d.chain) setChain(d.chain);
        if (d.incident) setIncidentState(d.incident);
        setOperator(!!d.operator);
      })
      .catch(() => {});
  }, []);

  const refreshGuardrails = useCallback(async () => {
    try {
      const r = await fetch("/api/guardrails");
      if (r.ok) setGuardrails(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const refreshReputation = useCallback(async () => {
    try {
      const r = await fetch("/api/reputation");
      if (r.ok) setReputation(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const refreshApprovals = useCallback(async () => {
    try {
      const r = await fetch("/api/approvals");
      if (r.ok) setApprovals(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const resolveApproval = useCallback(async (id: string, approve: boolean) => {
    try {
      const r = await fetch("/api/approvals", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: approve ? "approve" : "deny" }),
      });
      if (r.ok) setApprovals(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const refreshPolicy = useCallback(async () => {
    try {
      const r = await fetch("/api/policy");
      if (r.ok) setPolicy(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const savePolicy = useCallback(async (patch: PolicyPatch) => {
    try {
      const r = await fetch("/api/policy", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
      });
      if (r.ok) setPolicy(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const resetPolicyAction = useCallback(async () => {
    try {
      const r = await fetch("/api/policy", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reset" }),
      });
      if (r.ok) setPolicy(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const refreshMcpUpstreams = useCallback(async () => {
    try {
      const r = await fetch("/api/mcp-upstreams");
      if (r.ok) setMcpUpstreams(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const registerMcpUpstream = useCallback(async (input: NewMcpUpstream) => {
    const r = await fetch("/api/mcp-upstreams", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: d.error ?? "Failed to register" };
    setMcpUpstreams(d);
    return { ok: true };
  }, []);

  const removeMcpUpstream = useCallback(async (id: string) => {
    try {
      const r = await fetch(`/api/mcp-upstreams?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (r.ok) setMcpUpstreams(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const refreshShield = useCallback(async () => {
    try {
      const r = await fetch("/api/shield");
      if (r.ok) setShield(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const resetShield = useCallback(async () => {
    try {
      const r = await fetch("/api/shield", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reset" }) });
      if (r.ok) setShield(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  // Drive the ungated onboarding MCP endpoint (newcomers have no token yet).
  const onboardCall = useCallback(async (tool: string, args: Record<string, unknown>): Promise<OnboardResult> => {
    try {
      const r = await fetch("/api/mcp/onboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name: tool, arguments: args } }),
      });
      const d = await r.json().catch(() => ({}));
      const text = d?.result?.content?.[0]?.text;
      return text ? JSON.parse(text) : { ok: false, error: "no response" };
    } catch {
      return { ok: false, error: "request failed" };
    }
  }, []);

  const refreshZk = useCallback(async () => {
    try {
      const r = await fetch("/api/zk");
      if (r.ok) setZk(await r.json());
    } catch {
      /* ignore */
    }
  }, []);

  const generateProof = useCallback(async (agentId: string): Promise<ZkProofResult | null> => {
    try {
      const id = presentationId();
      const key = await derivePresentationKey(agentId, id);
      const r = await fetch("/api/zk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, commitment: key.P, presentationId: id }),
      });
      if (!r.ok) return null;
      const issued = (await r.json()) as ZkCredentialResult;
      const ctx = `client-${Date.now().toString(36)}-${id}`;
      const { encoded } = await proveWithCredential(key, issued.credential, ctx);
      return {
        proof: encoded,
        ctx,
        presentationId: id,
        localProver: issued.mode === "client-side-prover",
        unlinkable: issued.unlinkable,
        revealed: issued.revealed,
        hidden: issued.hidden,
        proofBytes: encoded.length,
      };
    } catch {
      return null;
    }
  }, []);

  // Call a tool presenting ONLY a ZK proof (no x-agent-id) — the gateway never
  // learns who the agent is.
  const callWithProof = useCallback(async (proof: string, tool: string, args: Record<string, unknown>) => {
    try {
      const r = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-trust-proof": proof },
        body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name: tool, arguments: args } }),
      });
      const d = await r.json().catch(() => ({}));
      const text = d?.result?.content?.[0]?.text;
      return text ? JSON.parse(text) : d;
    } catch {
      return { allowed: false, denied: true, message: "request failed" };
    }
  }, []);

  // Fire a proxied downstream-MCP tool through TrustMCP's own /api/mcp endpoint,
  // exercising the full gate -> guardrails -> forward path.
  const callProxiedTool = useCallback(async (agentId: string, tool: string, args: Record<string, unknown>) => {
    try {
      const r = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-agent-id": agentId },
        body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name: tool, arguments: args } }),
      });
      const d = await r.json().catch(() => ({}));
      const text = d?.result?.content?.[0]?.text;
      return text ? JSON.parse(text) : d;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("open", () => setConnected(true));
    es.addEventListener("snapshot", (e) => {
      const list = JSON.parse((e as MessageEvent).data) as Decision[];
      setDecisions(list);
      setStats(statsFrom(list));
    });
    es.addEventListener("decision", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as Decision;
      setDecisions((prev) => [d, ...prev].slice(0, MAX_FEED));
      bump(d);
    });
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, [bump]);

  const loadUpstreams = useCallback(() => {
    fetch("/api/upstreams").then((r) => r.json()).then((d) => setUpstreams(d.upstreams ?? [])).catch(() => {});
  }, []);

  useEffect(() => {
    loadConfig();
    fetch("/api/catalog").then((r) => r.json()).then((d) => { setTools(d.tools ?? []); setAgents(d.agents ?? []); }).catch(() => {});
    loadUpstreams();
    refreshGuardrails();
    refreshReputation();
    refreshApprovals();
    refreshPolicy();
    refreshMcpUpstreams();
    refreshShield();
    refreshZk();
  }, [loadConfig, loadUpstreams, refreshGuardrails, refreshReputation, refreshApprovals, refreshPolicy, refreshMcpUpstreams, refreshShield, refreshZk]);

  const setMode = useCallback(async (m: Mode) => {
    setModeState(m);
    await fetch("/api/config", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: m }),
    }).catch(() => {});
  }, []);

  const setIncident = useCallback(async (m: IncidentMode) => {
    setIncidentState(m);
    await fetch("/api/config", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ incident: m }),
    }).catch(() => {});
  }, []);

  const gate = useCallback(async (agentId: string, kind: "tool" | "api", target: string): Promise<GateResponse | null> => {
    try {
      const res = await fetch("/api/gate", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agentId, kind, target }),
      });
      if (!res.ok) return null;
      return (await res.json()) as GateResponse;
    } catch {
      return null;
    }
  }, []);

  const inspect = useCallback(async (agentId: string): Promise<AgentPassport | null> => {
    try {
      const res = await fetch("/api/inspect", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agentId }),
      });
      if (!res.ok) return null;
      return (await res.json()) as AgentPassport;
    } catch {
      return null;
    }
  }, []);

  const resetGuardrails = useCallback(async () => {
    await fetch("/api/guardrails", { method: "POST" }).catch(() => {});
    await refreshGuardrails();
  }, [refreshGuardrails]);

  const commitWriteback = useCallback(async (): Promise<number> => {
    try {
      const r = await fetch("/api/reputation", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const d = await r.json().catch(() => ({}));
      setReputation(d);
      return typeof d.justCommitted === "number" ? d.justCommitted : 0;
    } catch {
      return 0;
    }
  }, []);

  const addUpstream = useCallback(async (input: NewUpstream) => {
    const res = await fetch("/api/upstreams", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: d.error ?? "Failed to register" };
    loadUpstreams();
    return { ok: true };
  }, [loadUpstreams]);

  const removeUpstream = useCallback(async (id: string) => {
    await fetch(`/api/upstreams?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    loadUpstreams();
  }, [loadUpstreams]);

  const runSampleTraffic = useCallback(async () => {
    await fetch("/api/guardrails", { method: "POST" }).catch(() => {});
    await fetch("/api/simulate", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}),
    }).catch(() => {});
    await refreshGuardrails();
  }, [refreshGuardrails]);

  const runAttackWave = useCallback(async () => {
    setAttackBusy(true);
    try {
      const res = await fetch("/api/attack", { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (res.ok && typeof d.total === "number") {
        setLastAttack({ total: d.total, allowed: d.allowed, blocked: d.blocked });
      }
      await refreshGuardrails();
    } finally {
      setAttackBusy(false);
    }
  }, [refreshGuardrails]);

  const agentsRef = useRef(agents);
  const toolsRef = useRef(tools);
  const upstreamsRef = useRef(upstreams);
  const incidentRef = useRef(incident);
  agentsRef.current = agents;
  toolsRef.current = tools;
  upstreamsRef.current = upstreams;
  incidentRef.current = incident;

  useEffect(() => {
    if (!streaming || incidentRef.current !== "normal") return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!alive) return;
      const ags = agentsRef.current;
      const tls = toolsRef.current;
      const ups = upstreamsRef.current;
      if (ags.length && (tls.length || ups.length)) {
        const agent = ags[(Math.random() * ags.length) | 0];
        const useApi = ups.length > 0 && Math.random() < 0.3;
        if (useApi) {
          const u = ups[(Math.random() * ups.length) | 0];
          await gate(agent.id, "api", u.id);
        } else if (tls.length) {
          const t = tls[(Math.random() * tls.length) | 0];
          await gate(agent.id, "tool", t.name);
        }
      }
      if (alive) timer = setTimeout(tick, 1800 + Math.random() * 1600);
    };
    timer = setTimeout(tick, 1400);
    return () => { alive = false; clearTimeout(timer); };
  }, [streaming, gate, incident]);

  const store: GatewayStore = {
    decisions, stats, upstreams, tools, agents, mode, chain, operator, incident,
    connected, streaming, guardrails, reputation, approvals, policy, mcpUpstreams, shield, zk, attackBusy, lastAttack,
    setStreaming, setMode, setIncident, gate, inspect, refreshGuardrails, resetGuardrails,
    refreshReputation, commitWriteback, refreshApprovals, resolveApproval,
    refreshPolicy, savePolicy, resetPolicy: resetPolicyAction,
    refreshMcpUpstreams, registerMcpUpstream, removeMcpUpstream, callProxiedTool,
    refreshShield, resetShield,
    refreshZk, generateProof, callWithProof, onboardCall,
    addUpstream, removeUpstream, runSampleTraffic, runAttackWave,
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
