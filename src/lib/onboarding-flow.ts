import { createHash, randomBytes } from "node:crypto";
import { getToolPolicy } from "./policy";
import { TOOLS } from "./tools";
import { tierFromScore } from "./trust";
import type { MoodysTier } from "./types";

/**
 * Interactive agent onboarding — take a brand-new agent from "unknown" to
 * "trust-graded and ready to call tools" without leaving the CLI.
 *
 * Codex's `onboarding.ts#buildOnboardingPlan` describes *what* a newcomer should
 * do (a static checklist). This is the *interactive* counterpart: a stateful
 * flow where each completed signal actually raises the computed score, so the
 * agent watches itself graduate and unlock tools in real time. Live mode maps
 * these steps onto the real Valiron key-agent challenge + sandbox primitives.
 *
 * In-memory on a globalThis singleton (HMR-safe). Scores are deterministic per
 * handle so demos are reproducible.
 */

export interface OnboardSession {
  handle: string;
  wallet: string | null;
  createdAt: number;
  /** Challenge the agent signs to prove key ownership. */
  nonce: string;
  steps: { keyProven: boolean; worldIdLinked: boolean; sandboxRan: boolean };
  score: number;
  tier: MoodysTier;
  graduated: boolean;
}

interface OnboardStore {
  sessions: Map<string, OnboardSession>;
  order: string[];
}

const g = globalThis as unknown as { __trustmcpOnboardFlow?: OnboardStore };
function store(): OnboardStore {
  if (!g.__trustmcpOnboardFlow) g.__trustmcpOnboardFlow = { sessions: new Map(), order: [] };
  return g.__trustmcpOnboardFlow;
}

/** Deterministic base score for a handle (so onboarding is reproducible in demos). */
function baseScore(handle: string): number {
  const h = createHash("sha256").update("onboard:" + handle).digest();
  return 28 + (h[0] % 22); // 28–49: a plausible "unknown newcomer" starting point
}

const KEY_BONUS = 12;
const WORLD_ID_BONUS = 22;
const SANDBOX_BONUS = 14;
const GRADUATION_FLOOR = 65;

function recompute(s: OnboardSession): void {
  let score = baseScore(s.handle);
  if (s.steps.keyProven) score += KEY_BONUS;
  if (s.steps.worldIdLinked) score += WORLD_ID_BONUS;
  if (s.steps.sandboxRan) score += SANDBOX_BONUS;
  s.score = Math.min(100, score);
  s.tier = tierFromScore(s.score);
  s.graduated = s.steps.sandboxRan && s.score >= GRADUATION_FLOOR;
}

export interface Checklist {
  step: string;
  done: boolean;
  tool: string;
}
function checklist(s: OnboardSession): Checklist[] {
  return [
    { step: "Prove key ownership", done: s.steps.keyProven, tool: "onboard_prove_key" },
    { step: "Link World ID", done: s.steps.worldIdLinked, tool: "onboard_link_world_id" },
    { step: "Run sandbox evaluation", done: s.steps.sandboxRan, tool: "onboard_run_sandbox" },
  ];
}

/** Tools this score can now reach, vs still out of reach (with the gap). */
export function toolsInReach(score: number): { reachable: string[]; locked: { tool: string; needs: number }[] } {
  const reachable: string[] = [];
  const locked: { tool: string; needs: number }[] = [];
  for (const t of TOOLS) {
    const min = getToolPolicy(t.name, { minScore: t.minScore, basePrice: t.basePrice }).minScore;
    if (score >= min) reachable.push(t.name);
    else locked.push({ tool: t.name, needs: min });
  }
  return { reachable, locked };
}

function getSession(handle: string): OnboardSession | undefined {
  return store().sessions.get(handle.toLowerCase());
}

export interface OnboardView {
  handle: string;
  wallet: string | null;
  score: number;
  tier: MoodysTier;
  graduated: boolean;
  steps: OnboardSession["steps"];
  nonce: string;
  checklist: Checklist[];
  reach: ReturnType<typeof toolsInReach>;
}
function view(s: OnboardSession): OnboardView {
  return {
    handle: s.handle,
    wallet: s.wallet,
    score: s.score,
    tier: s.tier,
    graduated: s.graduated,
    steps: s.steps,
    nonce: s.nonce,
    checklist: checklist(s),
    reach: toolsInReach(s.score),
  };
}

export function startOnboard(handle: string, wallet?: string | null): OnboardView {
  const s = store();
  const key = handle.toLowerCase();
  let session = s.sessions.get(key);
  if (!session) {
    session = {
      handle,
      wallet: wallet ?? null,
      createdAt: Date.now(),
      nonce: "0x" + randomBytes(16).toString("hex"),
      steps: { keyProven: false, worldIdLinked: false, sandboxRan: false },
      score: 0,
      tier: "C",
      graduated: false,
    };
    s.sessions.set(key, session);
    s.order.unshift(key);
    if (s.order.length > 40) {
      for (const k of s.order.splice(40)) s.sessions.delete(k);
    }
  } else if (wallet) {
    session.wallet = wallet;
  }
  recompute(session);
  return view(session);
}

export type StepResult = { ok: boolean; error?: string; view?: OnboardView };

export function proveKey(handle: string, signature: string): StepResult {
  const session = getSession(handle);
  if (!session) return { ok: false, error: "Unknown handle — call onboard_start first" };
  // Demo-friendly: any non-trivial signature over the nonce counts. Live mode
  // does an EIP-191 recover against the wallet (Valiron key-agent challenge).
  if (!signature || signature.length < 8) return { ok: false, error: "Signature missing or too short" };
  session.steps.keyProven = true;
  recompute(session);
  return { ok: true, view: view(session) };
}

export function linkWorldId(handle: string, proof?: string): StepResult {
  const session = getSession(handle);
  if (!session) return { ok: false, error: "Unknown handle — call onboard_start first" };
  // Mock-friendly: a proof attaches World ID. Live mode verifies the Worldcoin
  // zero-knowledge proof of personhood.
  session.steps.worldIdLinked = true;
  void proof;
  recompute(session);
  return { ok: true, view: view(session) };
}

export function runSandbox(handle: string): StepResult {
  const session = getSession(handle);
  if (!session) return { ok: false, error: "Unknown handle — call onboard_start first" };
  if (!session.steps.keyProven) return { ok: false, error: "Prove key ownership before the sandbox can run" };
  session.steps.sandboxRan = true;
  recompute(session);
  return { ok: true, view: view(session) };
}

export function onboardStatus(handle: string): StepResult {
  const session = getSession(handle);
  if (!session) return { ok: false, error: "Unknown handle — call onboard_start first" };
  return { ok: true, view: view(session) };
}

export function listOnboardSessions(): OnboardView[] {
  const s = store();
  return s.order.map((k) => s.sessions.get(k)).filter(Boolean).map((x) => view(x as OnboardSession));
}

export function resetOnboarding(): void {
  const s = store();
  s.sessions.clear();
  s.order.length = 0;
}
