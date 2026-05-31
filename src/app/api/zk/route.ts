import { evaluateAgent } from "@/lib/trust";
import {
  deriveAgentKey,
  encodeProof,
  issuerPublicKeyPem,
  proveTrust,
  zkSelfTest,
} from "@/lib/zk-trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Zero-knowledge trust proofs.
 *
 * GET  → issuer public key + a crypto self-test (prove/verify round-trip,
 *        tamper rejection) so the dashboard can show the primitives are real.
 * POST { agentId, ctx? } → simulate the *agent side*: derive the agent's tier
 *        band + World-ID flag and produce a proof bundle. In production the
 *        agent does this locally with its own secret; the trustless part is the
 *        gateway's verification of the resulting proof.
 */

export async function GET() {
  return Response.json({
    issuerPublicKey: issuerPublicKeyPem().trim(),
    selfTest: zkSelfTest(),
  });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const { agentId, ctx } = body as { agentId?: string; ctx?: string };
  if (!agentId) return Response.json({ error: "agentId required" }, { status: 400 });

  // The agent's true score/tier (known only to the agent + the trust authority).
  const trust = await evaluateAgent(agentId);
  const worldId = trust.score >= 80; // matches the passport's World-ID heuristic
  const nonce = ctx || `ctx-${Date.now().toString(36)}`;

  const key = deriveAgentKey(agentId);
  const proof = proveTrust(key, trust.tier, worldId, nonce);
  const encoded = encodeProof(proof);

  return Response.json({
    proof: encoded,
    ctx: nonce,
    // What the proof DISCLOSES vs what it HIDES — for the UI side-by-side.
    revealed: { tierBand: proof.band, worldId, commitment: `${proof.P.slice(0, 18)}…` },
    hidden: { agentId, wallet: "(never sent)", exactScore: trust.score, onchainReputation: "(never sent)" },
    proofBytes: encoded.length,
  });
}
