"use client";

import { useEffect, useState } from "react";
import { useGateway } from "./store";

function ago(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  return `${Math.round(s / 60)}m ago`;
}

export function ApprovalsPanel() {
  const g = useGateway();
  const [triggering, setTriggering] = useState(false);

  useEffect(() => {
    g.refreshApprovals();
    const id = setInterval(() => g.refreshApprovals(), 2000);
    return () => clearInterval(id);
  }, [g.refreshApprovals]);

  const snap = g.approvals;
  const pending = snap?.pending ?? [];
  const resolved = snap?.resolved ?? [];

  // Demo trigger: a fully-trusted agent attempts a high-stakes transfer. Trust
  // and guardrails pass — so it lands in the human-review queue, not a denial.
  async function trigger() {
    setTriggering(true);
    try {
      await g.gate("aaa-trusted-agent", "tool", "send_payment");
      await g.refreshApprovals();
    } finally {
      setTriggering(false);
    }
  }

  return (
    <section className="section" id="approvals">
      <div className="shell">
        <div className="between wrap" style={{ gap: 16 }}>
          <div>
            <span className="eyebrow"><span className="dot" /> HUMAN IN THE LOOP</span>
            <h2 className="h-sec">High-stakes approvals.</h2>
            <p className="sub" style={{ maxWidth: "56ch" }}>
              Trust and guardrails are automatic — but moving money or deleting data warrants a human, even
              for a AAA agent. These calls <em>pause</em> at the gateway (the agent gets a <code>202</code>),
              wait for sign-off here, then resume on the agent&rsquo;s retry. Approve to release, deny to block.
            </p>
          </div>
          <button className="btn btn-primary" onClick={trigger} disabled={triggering} type="button">
            {triggering ? "Requesting…" : "Trigger a high-stakes call"}
          </button>
        </div>

        <div className="row wrap gap-10 mt-24">
          <span className="pill" style={{ padding: "6px 12px" }}>
            <span className="dimmer mono" style={{ fontSize: 10, marginRight: 6 }}>Auto-approve threshold</span>
            <span className="mono" style={{ fontSize: 12 }}>RED tools + ≥ ${snap?.thresholdUsd ?? 10}</span>
          </span>
          <span className="pill" style={{ padding: "6px 12px" }}>
            <span className="dimmer mono" style={{ fontSize: 10, marginRight: 6 }}>Awaiting review</span>
            <span className="mono" style={{ fontSize: 12, color: pending.length ? "var(--amber)" : "var(--text-2)" }}>{pending.length}</span>
          </span>
        </div>

        <div className="guardrails-grid mt-24">
          {/* Pending queue */}
          <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div className="between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line-soft)" }}>
              <span className="label" style={{ margin: 0 }}>Pending approvals</span>
              {pending.length > 0 && <span className="live-dot" style={{ background: "var(--amber)" }} />}
            </div>
            <div style={{ maxHeight: 380, overflowY: "auto" }}>
              {pending.length === 0 && (
                <div className="center dim mono" style={{ height: 120, fontSize: 12, padding: "0 16px", textAlign: "center" }}>
                  no calls awaiting review — trigger one above
                </div>
              )}
              {pending.map((r) => (
                <div key={r.id} className="col gap-8" style={{ padding: "14px 16px", borderBottom: "1px solid var(--line-soft)" }}>
                  <div className="between">
                    <span className="mono" style={{ fontSize: 12, color: "var(--text-1)" }}>{r.tool}</span>
                    <span className="mono dimmer" style={{ fontSize: 10 }}>{ago(r.ts)}</span>
                  </div>
                  <span className="mono dim" style={{ fontSize: 11 }}>{r.agentId}</span>
                  <span style={{ fontSize: 12, color: "var(--amber)" }}>{r.reason}</span>
                  {r.argsPreview && r.argsPreview.trim() !== "{}" && r.argsPreview.trim() !== "" && (
                    <span className="code" style={{ fontSize: 10.5, padding: "6px 8px", margin: 0 }}>{r.argsPreview}</span>
                  )}
                  <div className="row gap-8" style={{ marginTop: 2 }}>
                    <button className="btn btn-primary btn-sm" onClick={() => g.resolveApproval(r.id, true)} type="button">Approve</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => g.resolveApproval(r.id, false)} type="button"
                      style={{ color: "var(--red)", borderColor: "var(--red-line)" }}>Deny</button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Resolved log */}
          <div className="panel" style={{ padding: 0, overflow: "hidden", maxHeight: 440 }}>
            <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line-soft)" }}>
              <span className="label" style={{ margin: 0 }}>Resolved</span>
            </div>
            <div style={{ maxHeight: 380, overflowY: "auto" }}>
              {resolved.length === 0 && (
                <div className="center dim mono" style={{ height: 120, fontSize: 12 }}>nothing resolved yet</div>
              )}
              {resolved.map((r) => (
                <div key={r.id} className="alert-row" style={{ gridTemplateColumns: "auto minmax(0, 1fr) auto" }}>
                  <span className="mono" style={{ fontSize: 10, color: r.status === "approved" ? "var(--green)" : "var(--red)" }}>
                    {r.status === "approved" ? "▸ APPROVED" : "■ DENIED"}
                  </span>
                  <span className="mono tcell" style={{ fontSize: 11, color: "var(--text-1)" }}>{r.agentId}</span>
                  <span className="mono dim" style={{ fontSize: 11 }}>{r.tool}</span>
                  <span className="dim" style={{ fontSize: 11, gridColumn: "1 / -1", marginTop: 2 }}>{r.reason}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
