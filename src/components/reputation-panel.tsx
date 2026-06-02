"use client";

import { useEffect, useState } from "react";
import { useGateway, type Verdict } from "./store";

const VERDICT_COLOR: Record<Verdict, string> = {
  BOOST: "var(--green)",
  NEUTRAL: "var(--text-2)",
  WATCH: "var(--amber)",
  PENALIZE: "var(--red)",
};

const KIND_COLOR: Record<string, string> = {
  injection: "var(--red)",
  abuse: "var(--red)",
  untrusted: "var(--amber)",
  reliable: "var(--green)",
  clean: "var(--green)",
};

function shortHash(h: string): string {
  if (!h || h === "0x0") return "genesis";
  return h.slice(0, 10) + "…" + h.slice(-6);
}

export function ReputationPanel() {
  const g = useGateway();
  const [committing, setCommitting] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    g.refreshReputation();
    const id = setInterval(() => g.refreshReputation(), 2500);
    return () => clearInterval(id);
  }, [g.refreshReputation]);

  const snap = g.reputation;
  const pending = snap?.pendingSignals ?? 0;

  async function commit() {
    setCommitting(true);
    try {
      const n = await g.commitWriteback();
      setFlash(n > 0 ? `Committed ${n} agent${n !== 1 ? "s" : ""} to the reputation graph` : "No pending signals to commit");
      setTimeout(() => setFlash(null), 3200);
    } finally {
      setCommitting(false);
    }
  }

  return (
    <section className="section" id="reputation">
      <div className="shell">
        <div className="between wrap" style={{ gap: 16 }}>
          <div>
            <span className="eyebrow"><span className="dot" /> CLOSING THE LOOP</span>
            <h2 className="h-sec">Reputation write-back.</h2>
            <p className="sub" style={{ maxWidth: "58ch" }}>
              Valiron <em>reads</em> reputation. TrustMCP <em>writes</em> it back. Every runtime decision —
              an injection caught, a budget drained, a paid call honored — becomes an ERC-8004 feedback signal,
              anchored in a tamper-evident hash chain ready to commit on-chain. The gateway becomes a data
              source for the trust graph it consumes.
            </p>
          </div>
          <button className="btn btn-primary" onClick={commit} disabled={committing} type="button">
            {committing ? "Committing…" : `Commit write-back${pending ? ` (${pending})` : ""}`}
          </button>
        </div>

        {flash && (
          <div className="panel fade-in mt-16" style={{ padding: "10px 14px", borderColor: "var(--green-line)", background: "var(--green-bg)" }}>
            <span className="mono" style={{ fontSize: 12, color: "var(--green)" }}>✓ {flash}</span>
          </div>
        )}

        <div className="row wrap gap-10 mt-24">
          <StatChip label="Signals pending" value={String(pending)} accent={pending > 0 ? "var(--amber)" : "var(--text-2)"} />
          <StatChip label="Batches committed" value={String(snap?.committed ?? 0)} />
          <StatChip label="Chain head" value={shortHash(snap?.chainHead ?? "0x0")} mono />
        </div>

        <div className="guardrails-grid mt-24">
          {/* Per-agent recommended reputation adjustments */}
          <div className="panel" style={{ padding: 16, overflow: "hidden" }}>
            <span className="label">Recommended trust adjustments</span>
            <div className="mt-12 col gap-12">
              {(snap?.agents ?? []).length === 0 && (
                <span className="dim mono" style={{ fontSize: 12 }}>no signals yet — run traffic or an attack wave</span>
              )}
              {(snap?.agents ?? []).map((a) => (
                <div key={a.agentId}>
                  <div className="between mono" style={{ fontSize: 11.5, marginBottom: 4 }}>
                    <span className="tcell" style={{ maxWidth: "52%" }}>{a.agentId}</span>
                    <span style={{ color: VERDICT_COLOR[a.verdict], fontWeight: 600 }}>
                      {a.verdict} · {a.delta > 0 ? "+" : ""}{a.delta}
                    </span>
                  </div>
                  <div className="meter-track" style={{ position: "relative" }}>
                    {/* center line = no change; fill grows left (penalize) or right (boost) */}
                    <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 1, background: "var(--line)" }} />
                    <div
                      className="meter-fill"
                      style={{
                        position: "absolute",
                        height: "100%",
                        left: a.delta >= 0 ? "50%" : `${50 + (a.delta / 40) * 50}%`,
                        width: `${(Math.abs(a.delta) / 40) * 50}%`,
                        background: a.delta >= 0 ? "var(--green)" : "var(--red)",
                      }}
                    />
                  </div>
                  <div className="between mono dimmer" style={{ fontSize: 10, marginTop: 3 }}>
                    <span>{a.good} good · {a.bad} bad{a.pending ? ` · ${a.pending} pending` : ""}</span>
                    <span>→ score {a.suggestedScore}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Committed write-back ledger (the hash chain) */}
          <div className="panel" style={{ padding: 0, overflow: "hidden", maxHeight: 420 }}>
            <div className="between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line-soft)" }}>
              <span className="label" style={{ margin: 0 }}>ERC-8004 write-back ledger</span>
              <span className="mono dimmer" style={{ fontSize: 10 }}>hash-chained</span>
            </div>
            <div style={{ maxHeight: 360, overflowY: "auto" }}>
              {(snap?.writeback ?? []).length === 0 && (
                <div className="center dim mono" style={{ height: 120, fontSize: 12, padding: "0 16px", textAlign: "center" }}>
                  nothing committed yet — generate signals, then “Commit write-back”
                </div>
              )}
              {(snap?.writeback ?? []).map((w) => (
                <div key={w.id} className="alert-row" style={{ gridTemplateColumns: "auto minmax(0, 1fr) auto" }}>
                  <span className="mono" style={{ fontSize: 10, color: VERDICT_COLOR[w.verdict] }}>{w.verdict}</span>
                  <span className="mono tcell" style={{ fontSize: 11, color: "var(--text-1)" }}>{w.agentId}</span>
                  <span className="mono" style={{ fontSize: 11, color: w.delta >= 0 ? "var(--green)" : "var(--red)" }}>
                    score {w.feedback.score}
                  </span>
                  <span className="mono dimmer" style={{ fontSize: 9.5, gridColumn: "1 / -1", marginTop: 2 }}>
                    {shortHash(w.previousHash)} → {shortHash(w.snapshotHash)} · {w.feedback.tag}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent raw signals strip */}
        <div className="panel mt-16" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--line-soft)" }}>
            <span className="label" style={{ margin: 0 }}>Behavioral signal feed</span>
          </div>
          <div className="row wrap gap-8" style={{ padding: 12 }}>
            {(snap?.signals ?? []).length === 0 && (
              <span className="dim mono" style={{ fontSize: 12 }}>no signals captured yet</span>
            )}
            {(snap?.signals ?? []).slice(0, 18).map((s) => (
              <span key={s.id} className="pill" style={{ padding: "4px 9px", borderColor: "var(--line)" }} title={s.note}>
                <span className="mono" style={{ fontSize: 9.5, color: KIND_COLOR[s.kind] ?? "var(--text-2)", marginRight: 5 }}>
                  {s.kind.toUpperCase()}
                </span>
                <span className="mono dimmer" style={{ fontSize: 9.5, marginRight: 5 }}>{s.agentId.slice(0, 14)}</span>
                <span className="mono" style={{ fontSize: 9.5, color: s.delta >= 0 ? "var(--green)" : "var(--red)" }}>
                  {s.delta > 0 ? "+" : ""}{s.delta}
                </span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function StatChip({ label, value, accent, mono }: { label: string; value: string; accent?: string; mono?: boolean }) {
  return (
    <span className="pill" style={{ padding: "6px 12px" }}>
      <span className="dimmer mono" style={{ fontSize: 10, marginRight: 6 }}>{label}</span>
      <span className={mono ? "mono" : "mono"} style={{ fontSize: 12, color: accent ?? "var(--text)" }}>{value}</span>
    </span>
  );
}
