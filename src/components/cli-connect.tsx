"use client";

import { useEffect, useState } from "react";

type OpTool = { name: string; description: string };

function CopyBtn({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-quiet btn-sm"
      type="button"
      style={{ flex: "none", padding: "4px 10px", fontSize: 11, whiteSpace: "nowrap" }}
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        });
      }}
    >
      {done ? "✓ Copied" : "Copy"}
    </button>
  );
}

export function CliConnect() {
  const [origin, setOrigin] = useState("https://your-trustmcp.app");
  const [tools, setTools] = useState<OpTool[]>([]);

  useEffect(() => {
    setOrigin(window.location.origin);
    fetch("/api/mcp/operator").then((r) => r.json()).then((d) => setTools(d.tools ?? [])).catch(() => {});
  }, []);

  const agentCmd = `claude mcp add --transport http trustmcp ${origin}/api/mcp \\
  --header "x-agent-id: $YOUR_AGENT_ID"`;

  const opCmd = `claude mcp add --transport http trustmcp-ops ${origin}/api/mcp/operator \\
  --header "x-operator-token: $TRUSTMCP_OPERATOR_TOKEN"`;

  const opJson = `{
  "mcpServers": {
    "trustmcp-ops": {
      "url": "${origin}/api/mcp/operator",
      "headers": { "x-operator-token": "YOUR_TOKEN" }
    }
  }
}`;

  return (
    <section className="section" id="cli">
      <div className="shell">
        <div>
          <span className="eyebrow"><span className="dot" /> NO DASHBOARD REQUIRED</span>
          <h2 className="h-sec">Run the whole thing from your CLI.</h2>
          <p className="sub" style={{ maxWidth: "60ch" }}>
            One command adds TrustMCP to Claude, Cursor, or any MCP client. Your agents call gated tools through
            it — and <em>you</em> operate the gateway by just talking to it: &ldquo;register my API&rdquo;,
            &ldquo;show the riskiest agents&rdquo;, &ldquo;approve that payment&rdquo;, &ldquo;flip the kill
            switch&rdquo;. No dashboard.
          </p>
        </div>

        <div className="cli-grid mt-24">
          {/* Agent gate */}
          <div className="panel" style={{ padding: 16 }}>
            <div className="between">
              <span className="label" style={{ margin: 0 }}>For your agents — call gated tools</span>
              <CopyBtn text={agentCmd} />
            </div>
            <pre className="code mt-12" style={{ margin: 0, fontSize: 11.5, whiteSpace: "pre-wrap" }}>{agentCmd}</pre>
            <p className="dim mono" style={{ fontSize: 10.5, marginTop: 8 }}>
              every tool call is trust-gated, guardrailed, and x402-priced before it runs
            </p>
          </div>

          {/* Operator console */}
          <div className="panel" style={{ padding: 16, borderColor: "var(--accent-line)" }}>
            <div className="between">
              <span className="label" style={{ margin: 0 }}>For you — operate the gateway</span>
              <CopyBtn text={opCmd} />
            </div>
            <pre className="code mt-12" style={{ margin: 0, fontSize: 11.5, whiteSpace: "pre-wrap" }}>{opCmd}</pre>
            <p className="dim mono" style={{ fontSize: 10.5, marginTop: 8 }}>
              {tools.length} operator tools — manage everything conversationally
            </p>
          </div>
        </div>

        {/* Operator tools the CLI exposes */}
        {tools.length > 0 && (
          <div className="panel mt-16" style={{ padding: 16 }}>
            <span className="label">Operator tools (call them from your client)</span>
            <div className="row wrap gap-8 mt-12">
              {tools.map((t) => (
                <span key={t.name} className="pill" style={{ padding: "4px 10px" }} title={t.description}>
                  <span className="mono" style={{ fontSize: 11, color: "var(--text-1)" }}>{t.name}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* mcp.json for non-Claude clients */}
        <div className="panel mt-16" style={{ padding: 0, overflow: "hidden" }}>
          <div className="between" style={{ padding: "10px 16px", borderBottom: "1px solid var(--line-soft)" }}>
            <span className="label" style={{ margin: 0 }}>Or drop into any client&rsquo;s mcp.json</span>
            <CopyBtn text={opJson} />
          </div>
          <pre className="code" style={{ margin: 0, fontSize: 11.5, borderRadius: 0, border: "none" }}>{opJson}</pre>
        </div>
      </div>
    </section>
  );
}
