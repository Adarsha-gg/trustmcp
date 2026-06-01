import { evaluateAgent } from "@/lib/trust";
import {
  issuerPublicKeyPem,
  issueTrustCredential,
  zkSelfTest,
} from "@/lib/zk-trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Zero-knowledge trust proofs.
 *
 * GET  → issuer public key + a crypto self-test (prove/verify round-trip,
 *        tamper rejection) so the dashboard can show the primitives are real.
 * POST { agentId, commitment, presentationId? } → issuer signs a credential for
 *        a caller-generated one-time commitment. The browser/agent uses the
 *        credential to generate the Schnorr proof locally; the server no longer
 *        builds the proof.
 */

export async function GET() {
  return Response.json({
    issuerPublicKey: issuerPublicKeyPem().trim(),
    selfTest: zkSelfTest(),
  });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const { agentId, commitment, presentationId } = body as {
    agentId?: string;
    commitment?: string;
    presentationId?: string;
  };
  if (!agentId) return Response.json({ error: "agentId required" }, { status: 400 });
  if (!commitment || !/^[0-9a-fA-F]+$/.test(commitment)) {
    return Response.json({ error: "caller-generated commitment required" }, { status: 400 });
  }

  // The agent's true score/tier (known only to the agent + the trust authority).
  const trust = await evaluateAgent(agentId);
  const worldId = trust.score >= 80; // matches the passport's World-ID heuristic
  const credential = issueTrustCredential(commitment, trust.tier, worldId, presentationId);

  return Response.json({
    credential,
    mode: "client-side-prover",
    unlinkable: true,
    // What the credential DISCLOSES vs what the proof later HIDES — for the UI side-by-side.
    revealed: { tierBand: credential.band, worldId, commitment: `${credential.P.slice(0, 18)}…` },
    hidden: { agentId, wallet: "(never sent)", exactScore: trust.score, onchainReputation: "(never sent)" },
  });
}
