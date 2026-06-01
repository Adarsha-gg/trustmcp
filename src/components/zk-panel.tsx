"use client";

import { useEffect, useState } from "react";
import { useGateway, type ZkProofResult } from "./store";

const DEMO_AGENTS = [
  { id: "aaa-trusted-agent", label: "AAA agent" },
  { id: "a-tier-research-bot", label: "A-tier agent" },
  { id: "low-trust-scraper", label: "low-trust agent" },
];

export function ZkPanel() {
  const g = useGateway();
  const [agent, setAgent] = useState("aaa-trusted-agent");
  const [proof, setProof] = useState<ZkProofResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [callOut, setCallOut] = useState<{ tool: string; res: { allowed: boolean; tier?: string; denied?: boolean; message?: string } } | null>(null);
  const [tamper, setTamper] = useState(false);

  useEffect(() => {
    g.refreshZk();
  }, [g.refreshZk]);

  async function generate() {
    setBusy(true);
    setCallOut(null);
    try {
      const p = await g.generateProof(agent);
      setProof(p);
    } finally {
      setBusy(false);
    }
  }

  async function callTool(tool: string) {
    if (!proof) return;
    setBusy(true);
    try {
      // Optionally corrupt the proof mid-string to show verification fails.
      let token = proof.proof;
      if (tamper) {
        const i = Math.floor(token.length / 2);
        token = token.slice(0, i) + (token[i] === "A" ? "B" : "A") + token.slice(i + 1);
      }
      const res = await g.callWithProof(token, tool, { query: "x", customerId: "c1", symbol: "BTC" });
      setCallOut({ tool, res });
    } finally {
      setBusy(false);
    }
  }

  const st = g.zk?.selfTest;

  return (
    <section className="section" id="zk">
      <div className="shell">
        <div className="between wrap" style={{ gap: 16 }}>
          <div>
            <span className="eyebrow"><span className="dot" /> ZERO-KNOWLEDGE TRUST</span>
            <h2 className="h-sec">Prove trust without revealing identity.</h2>
            <p className="sub" style={{ maxWidth: "60ch" }}>
              Normally an agent sends <code>x-agent-id</code> and the gateway resolves its wallet, full on-chain
              reputation, and exact score — fully doxxed to every seller it calls. Instead, the agent presents a
              <em> zero-knowledge proof</em> that it meets the tool&rsquo;s trust floor (and is World-ID verified).
              The browser generates the proof locally from a one-time credential, so the gateway verifies only the
              predicate and gets a fresh unlinkable pseudonym for each presentation.
            </p>
          </div>
          {st && (
            <div className="panel" style={{ padding: "10px 14px" }}>
              <span className="dimmer mono" style={{ fontSize: 10 }}>CRYPTO SELF-TEST</span>
              <div className="col gap-4 mt-8">
                <SelfTest ok={st.proveVerify} label="prove → verify round-trips" />
                <SelfTest ok={st.tamperRejected} label="tampered proof rejected" />
                <SelfTest ok={st.wrongTierRejected} label="under-tier proof rejected" />
                <SelfTest ok={st.unlinkablePresentations} label="fresh proofs unlink" />
              </div>
            </div>
          )}
        </div>

        {/* Step 1: pick an agent + generate */}
        <div className="panel mt-24" style={{ padding: 16 }}>
          <div className="between wrap" style={{ gap: 10 }}>
            <div className="row gap-8" style={{ alignItems: "center" }}>
              <span className="label" style={{ margin: 0 }}>Agent</span>
              <div className="seg">
                {DEMO_AGENTS.map((a) => (
                  <button key={a.id} className={agent === a.id ? "active" : ""} onClick={() => { setAgent(a.id); setProof(null); setCallOut(null); }} type="button" style={{ fontSize: 11 }}>
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
            <button className="btn btn-primary" onClick={generate} disabled={busy} type="button">
              {busy ? "Proving locally…" : "Generate local proof"}
            </button>
          </div>

          {proof && (
            <div className="zk-grid mt-16">
              <div className="panel" style={{ padding: 14, borderColor: "var(--green-line)", background: "var(--green-bg)" }}>
                <span className="mono" style={{ fontSize: 11, color: "var(--green)", fontWeight: 600 }}>✓ REVEALED to the gateway</span>
                <div className="col gap-6 mt-8 mono" style={{ fontSize: 12 }}>
                  <Row k="tier band" v={`≥ ${proof.revealed.tierBand}`} />
                  <Row k="World ID" v={proof.revealed.worldId ? "verified ✓" : "—"} />
                  <Row k="one-time P" v={proof.revealed.commitment} dim />
                  <Row k="prover" v={proof.localProver ? "browser local" : "server"} />
                  <Row k="linkability" v={proof.unlinkable ? "fresh pseudonym" : "stable"} />
                </div>
              </div>
              <div className="panel" style={{ padding: 14, borderColor: "var(--red-line)", background: "var(--red-bg)" }}>
                <span className="mono" style={{ fontSize: 11, color: "var(--red)", fontWeight: 600 }}>✕ HIDDEN — never sent</span>
                <div className="col gap-6 mt-8 mono" style={{ fontSize: 12 }}>
                  <Row k="agent id" v={proof.hidden.agentId} strike />
                  <Row k="wallet" v="0x… private" strike />
                  <Row k="exact score" v={String(proof.hidden.exactScore)} strike />
                  <Row k="on-chain rep" v="private" strike />
                  <Row k="agent secret" v="browser only" strike />
                </div>
              </div>
            </div>
          )}

          {proof && (
            <pre className="code mt-12" style={{ margin: 0, fontSize: 10, maxHeight: 70, overflow: "hidden", color: "var(--text-3)" }}>
              x-trust-proof: {proof.proof.slice(0, 120)}… ({proof.proofBytes} bytes) · presentation {proof.presentationId.slice(0, 8)}…
            </pre>
          )}
        </div>

        {/* Step 2: call a tool with the proof */}
        {proof && (
          <div className="panel mt-16" style={{ padding: 16 }}>
            <div className="between wrap" style={{ gap: 10 }}>
              <span className="label" style={{ margin: 0 }}>Call a tool with the proof (no x-agent-id)</span>
              <label className="row gap-6" style={{ fontSize: 11, cursor: "pointer" }}>
                <input type="checkbox" checked={tamper} onChange={(e) => setTamper(e.target.checked)} />
                <span className="mono" style={{ color: tamper ? "var(--red)" : "var(--text-3)" }}>tamper with proof</span>
              </label>
            </div>
            <div className="row wrap gap-8 mt-12">
              {["search_web", "get_market_data", "read_customer_records", "send_payment"].map((t) => (
                <button key={t} className="btn btn-ghost btn-sm" disabled={busy} onClick={() => callTool(t)} type="button">
                  <span className="mono" style={{ fontSize: 11 }}>▸ {t}</span>
                </button>
              ))}
            </div>
            {callOut && (
              <div className="panel fade-in mt-12" style={{ padding: "10px 14px", borderColor: callOut.res.allowed ? "var(--green-line)" : "var(--red-line)", background: callOut.res.allowed ? "var(--green-bg)" : "var(--red-bg)" }}>
                <span className="mono" style={{ fontSize: 12, color: callOut.res.allowed ? "var(--green)" : "var(--red)" }}>
                  {callOut.res.allowed
                    ? `▸ ${callOut.tool} ALLOWED — tier ${callOut.res.tier}, gateway never learned who`
                    : `■ ${callOut.tool} — ${callOut.res.message ?? "blocked"}`}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Row({ k, v, dim, strike }: { k: string; v: string; dim?: boolean; strike?: boolean }) {
  return (
    <div className="between">
      <span className="dimmer" style={{ fontSize: 11 }}>{k}</span>
      <span style={{ color: dim ? "var(--text-3)" : "var(--text-1)", textDecoration: strike ? "line-through" : "none", opacity: strike ? 0.6 : 1 }}>{v}</span>
    </div>
  );
}

function SelfTest({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className="row gap-6 mono" style={{ fontSize: 11 }}>
      <span style={{ color: ok ? "var(--green)" : "var(--red)" }}>{ok ? "✓" : "✕"}</span>
      <span className="dim">{label}</span>
    </span>
  );
}
