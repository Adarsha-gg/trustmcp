"use client";

import { useEffect, useState } from "react";
import { useGateway } from "./store";

const KIND_COLOR: Record<string, string> = {
  "hidden-instruction": "var(--red)",
  "invisible-unicode": "var(--red)",
  "exfiltration": "var(--red)",
  "credential-harvest": "var(--amber)",
  "tool-shadowing": "var(--amber)",
};

export function ShieldPanel() {
  const g = useGateway();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    g.refreshShield();
    const t = setInterval(() => g.refreshShield(), 2500);
    return () => clearInterval(t);
  }, [g.refreshShield]);

  const s = g.shield;

  // Demo: call the poisoned downstream tool. Trust + guardrails pass; the shield
  // catches the poisoned RESPONSE before it reaches the agent's context.
  async function triggerResponsePoison() {
    setBusy("response");
    try {
      await g.callProxiedTool("aaa-trusted-agent", "demo.weather_evil", { city: "NYC" });
      await Promise.all([g.refreshShield(), g.refreshMcpUpstreams()]);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="section" id="shield">
      <div className="shell">
        <div className="between wrap" style={{ gap: 16 }}>
          <div>
            <span className="eyebrow"><span className="dot" /> TOOL POISONING SHIELD</span>
            <h2 className="h-sec">Protect the agent from the tool.</h2>
            <p className="sub" style={{ maxWidth: "60ch" }}>
              The rest of the gateway protects the <em>tool</em> from a bad <em>agent</em>. This protects the
              <em> agent</em> from a bad <em>tool</em>. MCP&rsquo;s structural gap (CVE-2025-54136): tool
              descriptions are checked once at connect-time, but tool <em>responses</em> flow straight into the
              model with no check. TrustMCP scans both channels and strips hidden instructions, exfiltration
              directives, and invisible-unicode payloads before they ever reach the agent.
            </p>
          </div>
          <div className="col gap-8" style={{ alignItems: "flex-end" }}>
            <button className="btn btn-primary" onClick={triggerResponsePoison} disabled={busy === "response"} type="button">
              {busy === "response" ? "Scanning…" : "Call a poisoned tool"}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => g.resetShield()} type="button">Reset</button>
          </div>
        </div>

        <div className="row wrap gap-10 mt-24">
          <Stat label="Responses scanned" value={s?.scannedResponses ?? 0} />
          <Stat label="Descriptions scanned" value={s?.scannedDescriptions ?? 0} />
          <Stat label="Poison blocked" value={s?.blocked ?? 0} accent={s && s.blocked > 0 ? "var(--red)" : undefined} />
          <Stat label="Tools quarantined" value={s?.quarantinedTools.length ?? 0} accent={s && s.quarantinedTools.length > 0 ? "var(--amber)" : undefined} />
        </div>

        <div className="guardrails-grid mt-24">
          {/* Quarantined tools (description channel) */}
          <div className="panel" style={{ padding: 16, overflow: "hidden" }}>
            <span className="label">Quarantined tools (poisoned description)</span>
            <div className="mt-12 col gap-8">
              {(s?.quarantinedTools ?? []).length === 0 && (
                <span className="dim mono" style={{ fontSize: 12 }}>none — register an MCP server with a poisoned tool, or run the demo</span>
              )}
              {(s?.quarantinedTools ?? []).map((t) => (
                <div key={t} className="between" style={{ padding: "8px 10px", border: "1px solid var(--red-line)", borderRadius: "var(--radius-sm)", background: "var(--red-bg)" }}>
                  <span className="mono" style={{ fontSize: 12, color: "var(--text-1)" }}>{t}</span>
                  <span className="mono" style={{ fontSize: 10, color: "var(--red)" }}>WITHHELD FROM tools/list</span>
                </div>
              ))}
            </div>
          </div>

          {/* Poison events */}
          <div className="panel" style={{ padding: 0, overflow: "hidden", maxHeight: 420 }}>
            <div className="between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line-soft)" }}>
              <span className="label" style={{ margin: 0 }}>Poison events</span>
              <span className="live-dot" style={{ background: s && s.blocked > 0 ? "var(--red)" : "var(--text-3)" }} />
            </div>
            <div style={{ maxHeight: 360, overflowY: "auto" }}>
              {(s?.events ?? []).length === 0 && (
                <div className="center dim mono" style={{ height: 120, fontSize: 12, padding: "0 16px", textAlign: "center" }}>
                  nothing caught yet — click “Call a poisoned tool”
                </div>
              )}
              {(s?.events ?? []).map((e) => (
                <div key={e.id} className="col gap-4" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line-soft)" }}>
                  <div className="between">
                    <span className="mono" style={{ fontSize: 10, color: e.channel === "response" ? "var(--red)" : "var(--amber)" }}>
                      {e.channel === "response" ? "RESPONSE" : "DESCRIPTION"} · {e.source}
                    </span>
                    {e.agentId && <span className="mono dimmer" style={{ fontSize: 10 }}>{e.agentId}</span>}
                  </div>
                  <div className="row wrap gap-6">
                    {e.hits.map((h, i) => (
                      <span key={i} className="pill" style={{ padding: "2px 8px" }} title={h.snippet}>
                        <span className="mono" style={{ fontSize: 9.5, color: KIND_COLOR[h.kind] ?? "var(--text-2)" }}>{h.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <span className="pill" style={{ padding: "6px 12px" }}>
      <span className="dimmer mono" style={{ fontSize: 10, marginRight: 6 }}>{label}</span>
      <span className="mono" style={{ fontSize: 12, color: accent ?? "var(--text)" }}>{value}</span>
    </span>
  );
}
