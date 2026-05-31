"use client";

import { useEffect, useState } from "react";
import { useGateway } from "./store";

const RISK_COLOR: Record<string, string> = { GREEN: "var(--green)", YELLOW: "var(--amber)", RED: "var(--red)" };

export function McpUpstreamsPanel() {
  const g = useGateway();
  const [testAgent, setTestAgent] = useState("aaa-trusted-agent");
  const [testOut, setTestOut] = useState<{ tool: string; result: unknown } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ id: "", url: "", minScore: 50 });
  const [formErr, setFormErr] = useState<string | null>(null);

  useEffect(() => {
    g.refreshMcpUpstreams();
    const t = setInterval(() => g.refreshMcpUpstreams(), 5000);
    return () => clearInterval(t);
  }, [g.refreshMcpUpstreams]);

  const upstreams = g.mcpUpstreams?.upstreams ?? [];

  async function testCall(tool: string) {
    setBusy(tool);
    setTestOut(null);
    try {
      const result = await g.callProxiedTool(testAgent, tool, { text: "hello from a gated agent" });
      setTestOut({ tool, result });
    } finally {
      setBusy(null);
    }
  }

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setFormErr(null);
    const r = await g.registerMcpUpstream({ id: form.id.trim(), name: form.id.trim(), url: form.url.trim(), minScore: form.minScore, risk: "YELLOW" });
    if (!r.ok) setFormErr(r.error ?? "Failed");
    else setForm({ id: "", url: "", minScore: 50 });
  }

  return (
    <section className="section" id="mcp">
      <div className="shell">
        <div>
          <span className="eyebrow"><span className="dot" /> DROP-IN FOR ANY MCP SERVER</span>
          <h2 className="h-sec">Gate a real downstream MCP server.</h2>
          <p className="sub" style={{ maxWidth: "58ch" }}>
            Point TrustMCP at any MCP server and its tools appear in <em>this</em> gateway, namespaced and
            trust-gated. Calls run the full pipeline — trust → guardrails → approval → x402 — then forward to
            the real server over JSON-RPC. The downstream needs zero trust logic of its own.
          </p>
        </div>

        <div className="col gap-12 mt-24">
          {upstreams.map((u) => (
            <div key={u.id} className="panel" style={{ padding: 16 }}>
              <div className="between wrap" style={{ gap: 10 }}>
                <div className="col gap-4">
                  <div className="row gap-8">
                    <span className="live-dot" style={{ background: u.reachable ? "var(--green)" : "var(--red)" }} />
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{u.name}</span>
                    {u.builtin && <span className="pill" style={{ padding: "2px 8px", fontSize: 10 }}>built-in</span>}
                  </div>
                  <span className="mono dimmer" style={{ fontSize: 11 }}>{u.url}</span>
                </div>
                <div className="row gap-8">
                  <span className="pill" style={{ padding: "4px 10px" }}>
                    <span className="dimmer mono" style={{ fontSize: 10, marginRight: 5 }}>gate</span>
                    <span className="mono" style={{ fontSize: 11 }}>trust≥{u.minScore}</span>
                  </span>
                  <span className="mono" style={{ fontSize: 10, color: RISK_COLOR[u.risk] }}>{u.risk}</span>
                  {!u.builtin && (
                    <button className="btn btn-ghost btn-sm" onClick={() => g.removeMcpUpstream(u.id)} type="button">remove</button>
                  )}
                </div>
              </div>

              {u.tools.length > 0 ? (
                <div className="row wrap gap-8 mt-12">
                  {u.tools.map((t) => (
                    <button key={t.name} className="btn btn-ghost btn-sm" disabled={busy === t.name} onClick={() => testCall(t.name)} type="button"
                      title={`Gate ${testAgent} → forward to downstream`}>
                      <span className="mono" style={{ fontSize: 11 }}>{busy === t.name ? "…" : `▸ ${t.name}`}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <span className="dim mono mt-12" style={{ fontSize: 11, display: "block" }}>unreachable — no tools fetched</span>
              )}
            </div>
          ))}
        </div>

        {/* Test output + agent selector */}
        <div className="panel mt-16" style={{ padding: 16 }}>
          <div className="between wrap" style={{ gap: 10 }}>
            <span className="label" style={{ margin: 0 }}>Test a gated call as</span>
            <div className="seg">
              {["aaa-trusted-agent", "low-trust-scraper"].map((a) => (
                <button key={a} className={testAgent === a ? "active" : ""} onClick={() => setTestAgent(a)} type="button" style={{ fontSize: 11 }}>
                  {a === "aaa-trusted-agent" ? "AAA (96)" : "low-trust (38)"}
                </button>
              ))}
            </div>
          </div>
          {testOut ? (
            <pre className="code fade-in mt-12" style={{ margin: 0, fontSize: 11.5 }}>
              {JSON.stringify(testOut.result, null, 2)}
            </pre>
          ) : (
            <span className="dim mono mt-12" style={{ fontSize: 11, display: "block" }}>
              click a tool above — AAA forwards to the downstream, low-trust is blocked at the gate
            </span>
          )}
        </div>

        {/* Register any MCP URL */}
        <form className="panel mt-16" style={{ padding: 16 }} onSubmit={register}>
          <span className="label">Register any MCP server</span>
          <div className="row wrap gap-10 mt-12" style={{ alignItems: "flex-end" }}>
            <label className="col gap-6">
              <span className="dimmer mono" style={{ fontSize: 10 }}>id</span>
              <input className="pol-input" style={{ width: 110 }} value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="github" />
            </label>
            <label className="col gap-6" style={{ flex: 1, minWidth: 220 }}>
              <span className="dimmer mono" style={{ fontSize: 10 }}>url</span>
              <input className="pol-input" style={{ width: "100%" }} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://your-mcp-server.com/mcp" />
            </label>
            <label className="col gap-6">
              <span className="dimmer mono" style={{ fontSize: 10 }}>min score</span>
              <input className="pol-input" type="number" min={0} max={100} value={form.minScore} onChange={(e) => setForm({ ...form, minScore: Number(e.target.value) })} />
            </label>
            <button className="btn btn-primary btn-sm" type="submit">Register</button>
          </div>
          {formErr && <span className="mono mt-8" style={{ fontSize: 11, color: "var(--red)", display: "block" }}>{formErr}</span>}
        </form>
      </div>
    </section>
  );
}
