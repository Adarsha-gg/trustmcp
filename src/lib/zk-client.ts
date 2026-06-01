"use client";

import type { MoodysTier } from "./types";
import type { AgentKey, TrustCredential, TrustProof } from "./zk-trust";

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
const Q = (P - 1n) / 2n;
const G = 4n;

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

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return hex(new Uint8Array(digest));
}

async function hashToScalar(...parts: string[]): Promise<bigint> {
  return BigInt("0x" + await sha256(parts.join("|"))) % Q;
}

function randScalar(): bigint {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const v = BigInt("0x" + hex(bytes)) % Q;
  return v === 0n ? 1n : v;
}

function b64(json: unknown): string {
  return btoa(JSON.stringify(json));
}

export function presentationId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return hex(bytes);
}

export async function derivePresentationKey(agentId: string, id: string): Promise<AgentKey> {
  let x = BigInt("0x" + await sha256("zk-agent:" + agentId + ":" + id)) % Q;
  if (x === 0n) x = 1n;
  const publicCommitment = modpow(G, x, P);
  return { x: x.toString(16), P: publicCommitment.toString(16) };
}

export async function proveWithCredential(
  key: AgentKey,
  credential: TrustCredential,
  ctx: string,
): Promise<{ proof: TrustProof; encoded: string }> {
  if (key.P !== credential.P) throw new Error("credential commitment does not match local key");
  const x = BigInt("0x" + key.x);
  const r = randScalar();
  const R = modpow(G, r, P);
  const c = await hashToScalar(G.toString(16), key.P, R.toString(16), ctx);
  const s = (r + c * x) % Q;
  const proof: TrustProof = {
    P: key.P,
    band: credential.band as MoodysTier,
    worldId: credential.worldId,
    cred: credential.cred,
    R: R.toString(16),
    s: s.toString(16),
    ctx,
  };
  return { proof, encoded: b64(proof) };
}
