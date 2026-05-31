"use client";

import { useState } from "react";
import { useGateway, type OnboardResult, type OnboardView } from "./store";

function viewFrom(r: OnboardResult): OnboardView | null {
  if (r.view) return r.view;
  if (r.handle) return r as unknown as OnboardView;
  return null;
}

export function OnboardingPanel() {
  const g = useGateway();
  const [handle, setHandle] = useState("nova-newcomer");
  const [view, setView] = useState<OnboardView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function run(tool: string, args: Record<string, unknown>) {
    setBusy(tool);
    setErr(null);
    try {
      const r = await g.onboardCall(tool, args);
      const v = viewFrom(r);
      if (v) setView(v);
      else setErr(r.error ?? "step failed");
    } finally {
      setBusy(null);
    }
  }

  const start = () => run("onboard_start", { handle, wallet: "0x" + handle.replace(/[^a-z0-9]/gi, "").slice(0, 8) });
  const proveKey = () => view && run("onboard_prove_key", { handle: view.handle, signature: "0xsig_" + view.nonce });
  const linkWorld = () => view && run("onboard_link_world_id", { handle: view.handle, proof: "worldid_zkproof_demo" });
  const sandbox = () => view && run("onboard_run_sandbox", { handle: view.handle });

  const scoreColor = !view ? "var(--text-3)" : view.score >= 80 ? "var(--green)" : view.score >= 65 ? "var(--amber)" : "var(--red)";

  return (
    <section className="section" id="onboard">
      <div className="shell">
        <div>
          <span className="eyebrow"><span className="dot" /> FROM UNKNOWN TO TRUSTED</span>
          <h2 className="h-sec">Onboard a new agent — from the CLI.</h2>
          <p className="sub" style={{ maxWidth: "60ch" }}>
            A brand-new agent has no reputation, so it&rsquo;s stuck behind the sandbox. This is the guided path:
            prove key ownership, link World ID, run a sandbox evaluation — and watch it graduate from
            &ldquo;unknown&rdquo; to a real tier, unlocking tools as its score climbs. Five MCP tools, zero dashboard.
          </p>
        </div>

        <div className="panel mt-24" style={{ padding: 16 }}>
          <div className="row wrap gap-10" style={{ alignItems: "flex-end" }}>
            <label className="col gap-6" style={{ flex: 1, minWidth: 200 }}>
              <span className="dimmer mono" style={{ fontSize: 10 }}>agent handle</span>
              <input className="pol-input" style={{ width: "100%" }} value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="my-new-agent" />
            </label>
            <button className="btn btn-primary" onClick={start} disabled={busy === "onboard_start" || !handle} type="button">
              {busy === "onboard_start" ? "Starting…" : "Start onboarding"}
            </button>
          </div>
          {err && <span className="mono mt-8" style={{ fontSize: 11, color: "var(--red)", display: "block" }}>{err}</span>}
        </div>

        {view && (
          <div className="onboard-grid mt-16">
            {/* Trust meter + steps */}
            <div className="panel" style={{ padding: 16 }}>
              <div className="between">
                <span className="label" style={{ margin: 0 }}>{view.handle}</span>
                {view.graduated
                  ? <span className="pill" style={{ padding: "2px 10px", color: "var(--green)", borderColor: "var(--green-line)", background: "var(--green-bg)" }}>GRADUATED</span>
                  : <span className="pill" style={{ padding: "2px 10px", color: "var(--amber)" }}>in progress</span>}
              </div>

              <div className="row gap-12 mt-12" style={{ alignItems: "baseline" }}>
                <span className="mono" style={{ fontSize: 34, fontWeight: 700, color: scoreColor }}>{view.score}</span>
                <span className="mono" style={{ fontSize: 14, color: scoreColor }}>{view.tier}</span>
                <span className="dimmer mono" style={{ fontSize: 10 }}>graduation floor 65</span>
              </div>
              <div className="meter-track mt-8" style={{ position: "relative" }}>
                <div style={{ position: "absolute", left: "65%", top: -2, bottom: -2, width: 1, background: "var(--line)" }} />
                <div className="meter-fill" style={{ width: `${view.score}%`, background: scoreColor, transition: "width .5s ease" }} />
              </div>

              <div className="col gap-8 mt-16">
                <StepRow done={view.steps.keyProven} label="Prove key ownership  (+12)" onClick={proveKey} busy={busy === "onboard_prove_key"} />
                <StepRow done={view.steps.worldIdLinked} label="Link World ID  (+22)" onClick={linkWorld} busy={busy === "onboard_link_world_id"} />
                <StepRow done={view.steps.sandboxRan} label="Run sandbox eval  (+14)" onClick={sandbox} busy={busy === "onboard_run_sandbox"} disabled={!view.steps.keyProven} />
              </div>
            </div>

            {/* Tools in reach */}
            <div className="panel" style={{ padding: 16 }}>
              <span className="label">Tools now in reach</span>
              <div className="row wrap gap-8 mt-12">
                {view.reach.reachable.length === 0 && <span className="dim mono" style={{ fontSize: 12 }}>none yet — keep onboarding</span>}
                {view.reach.reachable.map((t) => (
                  <span key={t} className="pill" style={{ padding: "3px 10px", color: "var(--green)", borderColor: "var(--green-line)", background: "var(--green-bg)" }}>
                    <span className="mono" style={{ fontSize: 11 }}>✓ {t}</span>
                  </span>
                ))}
              </div>
              {view.reach.locked.length > 0 && (
                <>
                  <span className="label mt-16" style={{ display: "block" }}>Still locked</span>
                  <div className="col gap-6 mt-8">
                    {view.reach.locked.map((l) => (
                      <div key={l.tool} className="between mono" style={{ fontSize: 11.5 }}>
                        <span className="dim">🔒 {l.tool}</span>
                        <span className="dimmer">needs {l.needs} (have {view.score})</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function StepRow({ done, label, onClick, busy, disabled }: { done: boolean; label: string; onClick: () => void; busy: boolean; disabled?: boolean }) {
  return (
    <div className="between" style={{ padding: "8px 10px", border: "1px solid var(--line-soft)", borderRadius: "var(--radius-sm)" }}>
      <span className="row gap-8" style={{ fontSize: 12.5 }}>
        <span style={{ color: done ? "var(--green)" : "var(--text-3)" }}>{done ? "✓" : "○"}</span>
        <span style={{ color: done ? "var(--text-3)" : "var(--text-1)" }}>{label}</span>
      </span>
      {!done && (
        <button className="btn btn-ghost btn-sm" onClick={onClick} disabled={busy || disabled} type="button" title={disabled ? "prove key first" : ""}>
          {busy ? "…" : "run"}
        </button>
      )}
    </div>
  );
}
