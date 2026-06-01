import { createHash, generateKeyPairSync, randomBytes, sign as edSign, verify as edVerify, type KeyObject } from "node:crypto";
import type { MoodysTier } from "./types";

/**
 * Zero-knowledge trust proofs — privacy-preserving access to the gateway.
 *
 * Today an agent sends `x-agent-id`, and the gateway resolves its wallet, full
 * on-chain reputation, and exact score. The agent is fully doxxed to every
 * gateway and seller it touches. This module lets an agent instead prove
 * *"my Valiron trust ≥ the required tier (and I'm World-ID verified)"* without
 * revealing which agent it is, its wallet, or its exact score.
 *
 * Construction (real cryptography, no external deps — Node `crypto` only):
 *   - A trust authority (issuer) holds an Ed25519 key. It signs a credential
 *     binding an agent's public commitment `P` to a coarse tier *band* and a
 *     World-ID flag: cred = Ed25519.sign("P|band|worldId").
 *   - The agent holds a secret scalar `x` with public `P = g^x` in a prime-order
 *     subgroup of a 2048-bit safe-prime group (RFC 3526 group 14, g = 4).
 *   - To access a tool the agent presents `P`, `band`, `worldId`, the issuer
 *     signature, and a **non-interactive Schnorr proof of knowledge of `x`**
 *     (Fiat-Shamir). The gateway verifies the signature (authentic tier), the
 *     band predicate (meets the tool floor), and the Schnorr proof (the
 *     presenter actually owns the credential — no replaying someone's public P).
 *
 * What the verifier learns: the boolean predicate (tier ≥ X, World-ID y/n).
 * What it never learns: the agent id, wallet, or exact score. This is the same
 * selective-disclosure family as World ID's own ZK proof of personhood, which
 * already sits inside Valiron's trust stack.
 *
 * Honest scope: these are real ZK *primitives* (Schnorr/Fiat-Shamir + signed
 * credentials), not a full zk-SNARK circuit. Production-grade unlinkability
 * would use BBS+ / re-randomization; this demo gets practical unlinkability by
 * issuing one-time credentials over fresh agent-generated commitments.
 */

// RFC 3526 2048-bit MODP group (id 14) — a safe prime p = 2q + 1.
const P_HEX =
  "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74" +
  "020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F1437" +
  "4FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED" +
  "EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF05" +
  "98DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB" +
  "9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B" +
  "E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF695581718" +
  "3995497CEA956AE515D2261898FA051015728E5A8AACAA68FFFFFFFFFFFFFFFF";

const P = BigInt("0x" + P_HEX);
const Q = (P - 1n) / 2n; // prime subgroup order (safe prime)
const G = 4n; // 2^2 is a quadratic residue -> generates the order-q subgroup

function modpow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  base %= mod;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod;
    exp >>= 1n;
    base = (base * base) % mod;
  }
  return result;
}

function hashToScalar(...parts: string[]): bigint {
  const h = createHash("sha256").update(parts.join("|")).digest("hex");
  return BigInt("0x" + h) % Q;
}

function randScalar(): bigint {
  const v = BigInt("0x" + randomBytes(32).toString("hex")) % Q;
  return v === 0n ? 1n : v;
}

// ── Tier bands ──────────────────────────────────────────────────────────────

const TIER_ORDER: MoodysTier[] = ["C", "CA", "CAA", "B", "BA", "BAA", "A", "AA", "AAA"];
function tierRank(t: MoodysTier): number {
  return TIER_ORDER.indexOf(t);
}
/** Representative (floor) score for a tier band — used to synthesize a gate decision. */
export function bandFloorScore(band: MoodysTier): number {
  const floors: Record<MoodysTier, number> = {
    AAA: 95, AA: 88, A: 80, BAA: 70, BA: 60, B: 50, CAA: 35, CA: 20, C: 0,
  };
  return floors[band];
}

export function tierFromScore(score: number): MoodysTier {
  if (score >= 95) return "AAA";
  if (score >= 88) return "AA";
  if (score >= 80) return "A";
  if (score >= 70) return "BAA";
  if (score >= 60) return "BA";
  if (score >= 50) return "B";
  if (score >= 35) return "CAA";
  if (score >= 20) return "CA";
  return "C";
}

// ── Issuer (trust authority) — Ed25519, persisted across HMR ─────────────────

interface Issuer {
  publicKey: KeyObject;
  privateKey: KeyObject;
  publicPem: string;
}
const g = globalThis as unknown as { __trustmcpZkIssuer?: Issuer };
function issuer(): Issuer {
  if (!g.__trustmcpZkIssuer) {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    g.__trustmcpZkIssuer = {
      publicKey,
      privateKey,
      publicPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    };
  }
  return g.__trustmcpZkIssuer;
}

export function issuerPublicKeyPem(): string {
  return issuer().publicPem;
}

// ── Credential issuance + key material ───────────────────────────────────────

export interface AgentKey {
  /** secret scalar (hex) — never leaves the agent in a real deployment */
  x: string;
  /** public commitment P = g^x (hex) */
  P: string;
}

/** Deterministically derive an agent's keypair from a seed (so demos are stable). */
export function deriveAgentKey(seed: string): AgentKey {
  let x = BigInt("0x" + createHash("sha256").update("zk-agent:" + seed).digest("hex")) % Q;
  if (x === 0n) x = 1n;
  const Pp = modpow(G, x, P);
  return { x: x.toString(16), P: Pp.toString(16) };
}

/** One-time presentation key: fresh presentation ids make gateway pseudonyms unlinkable. */
export function derivePresentationKey(agentId: string, presentationId: string): AgentKey {
  return deriveAgentKey(`${agentId}:${presentationId}`);
}

function credMessage(P: string, band: MoodysTier, worldId: boolean): string {
  return `${P}|${band}|${worldId ? 1 : 0}`;
}

/** Issuer signs that commitment P holds tier `band` (+ optional World ID). */
export function issueCredential(P: string, band: MoodysTier, worldId: boolean): string {
  const sig = edSign(null, Buffer.from(credMessage(P, band, worldId)), issuer().privateKey);
  return sig.toString("base64");
}

export interface TrustCredential {
  P: string;
  band: MoodysTier;
  worldId: boolean;
  cred: string;
  presentationId?: string;
}

export function issueTrustCredential(
  P: string,
  band: MoodysTier,
  worldId: boolean,
  presentationId?: string,
): TrustCredential {
  return { P, band, worldId, cred: issueCredential(P, band, worldId), presentationId };
}

// ── Proof generation (agent side) ────────────────────────────────────────────

export interface TrustProof {
  P: string;
  band: MoodysTier;
  worldId: boolean;
  cred: string; // issuer Ed25519 signature (base64)
  R: string; // Schnorr commitment g^r (hex)
  s: string; // Schnorr response (hex)
  ctx: string; // context/nonce bound into the challenge
}

/**
 * Produce a trust proof. In a real deployment the agent does this locally with
 * its own secret; here the demo prover runs server-side, but the verification
 * the gateway performs is the real, trustless part.
 */
export function proveTrust(key: AgentKey, band: MoodysTier, worldId: boolean, ctx: string): TrustProof {
  return proveTrustWithCredential(key, issueTrustCredential(key.P, band, worldId), ctx);
}

export function proveTrustWithCredential(key: AgentKey, credential: TrustCredential, ctx: string): TrustProof {
  if (key.P !== credential.P) throw new Error("credential commitment does not match agent key");
  const x = BigInt("0x" + key.x);
  const r = randScalar();
  const R = modpow(G, r, P);
  const c = hashToScalar(G.toString(16), key.P, R.toString(16), ctx);
  const s = (r + c * x) % Q;
  return {
    P: key.P,
    band: credential.band,
    worldId: credential.worldId,
    cred: credential.cred,
    R: R.toString(16),
    s: s.toString(16),
    ctx,
  };
}

// ── Verification (gateway side) ──────────────────────────────────────────────

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  band?: MoodysTier;
  worldId?: boolean;
  /** Stable, identity-free pseudonym so guardrails can still track behaviour. */
  pseudonym?: string;
}

/**
 * Verify a trust proof against a required minimum score (and optional World ID).
 * Returns only the proven predicate — never the agent's identity or exact score.
 */
export function verifyTrustProof(
  proof: TrustProof,
  requiredMinScore: number,
  opts: { requireWorldId?: boolean } = {},
): VerifyResult {
  // 1. Issuer credential authentic? (binds P -> band -> worldId)
  let sigOk = false;
  try {
    sigOk = edVerify(
      null,
      Buffer.from(credMessage(proof.P, proof.band, proof.worldId)),
      issuer().publicKey,
      Buffer.from(proof.cred, "base64"),
    );
  } catch {
    sigOk = false;
  }
  if (!sigOk) return { ok: false, reason: "Issuer credential invalid or tampered" };

  // 2. Band predicate — proven tier meets the tool's floor.
  const requiredBand = tierFromScore(requiredMinScore);
  if (tierRank(proof.band) < tierRank(requiredBand)) {
    return { ok: false, reason: `Proven tier ${proof.band} below required ${requiredBand}` };
  }

  // 3. World ID predicate, if the tool demands a human-linked agent.
  if (opts.requireWorldId && !proof.worldId) {
    return { ok: false, reason: "World ID verification required but not proven" };
  }

  // 4. Schnorr proof of knowledge of x s.t. P = g^x — proves the presenter owns
  //    the credential (can't replay a public P without knowing x).
  let Pp: bigint, R: bigint, s: bigint;
  try {
    Pp = BigInt("0x" + proof.P);
    R = BigInt("0x" + proof.R);
    s = BigInt("0x" + proof.s);
  } catch {
    return { ok: false, reason: "Malformed proof encoding" };
  }
  if (Pp <= 1n || Pp >= P || R <= 1n || R >= P) return { ok: false, reason: "Proof values out of range" };
  const c = hashToScalar(G.toString(16), proof.P, proof.R, proof.ctx);
  const lhs = modpow(G, s, P); // g^s
  const rhs = (R * modpow(Pp, c, P)) % P; // R * P^c
  if (lhs !== rhs) return { ok: false, reason: "Schnorr proof invalid (knowledge of secret not shown)" };

  const pseudonym = "zk:" + createHash("sha256").update(proof.P).digest("hex").slice(0, 12);
  return { ok: true, band: proof.band, worldId: proof.worldId, pseudonym };
}

export function encodeProof(proof: TrustProof): string {
  return Buffer.from(JSON.stringify(proof)).toString("base64");
}
export function decodeProof(b64: string): TrustProof | null {
  try {
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8")) as TrustProof;
  } catch {
    return null;
  }
}

/** Self-test used by a route to prove the crypto round-trips + rejects tampering. */
export function zkSelfTest(): {
  proveVerify: boolean;
  tamperRejected: boolean;
  wrongTierRejected: boolean;
  unlinkablePresentations: boolean;
} {
  const key = deriveAgentKey("self-test-agent");
  const proof = proveTrust(key, "AA", true, "selftest-ctx");
  const good = verifyTrustProof(proof, 80); // AA ≥ A(80) -> ok
  const tampered = { ...proof, s: ((BigInt("0x" + proof.s) + 1n) % Q).toString(16) };
  const bad = verifyTrustProof(tampered, 80);
  const wrongTier = verifyTrustProof(proof, 95); // AA < AAA(95) -> reject
  const p1 = proveTrustWithCredential(
    derivePresentationKey("self-test-agent", "one"),
    issueTrustCredential(derivePresentationKey("self-test-agent", "one").P, "AA", true, "one"),
    "ctx-one",
  );
  const p2 = proveTrustWithCredential(
    derivePresentationKey("self-test-agent", "two"),
    issueTrustCredential(derivePresentationKey("self-test-agent", "two").P, "AA", true, "two"),
    "ctx-two",
  );
  const v1 = verifyTrustProof(p1, 80);
  const v2 = verifyTrustProof(p2, 80);
  return {
    proveVerify: good.ok,
    tamperRejected: !bad.ok,
    wrongTierRejected: !wrongTier.ok,
    unlinkablePresentations: Boolean(v1.ok && v2.ok && v1.pseudonym !== v2.pseudonym),
  };
}
