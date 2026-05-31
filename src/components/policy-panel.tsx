"use client";

import { useEffect, useMemo, useState } from "react";
import { useGateway, type PolicyState, type ToolPolicy } from "./store";

const RISK_COLOR: Record<string, string> = {
  GREEN: "var(--green)",
  YELLOW: "var(--amber)",
  RED: "var(--red)",
};

type ApprovalMode = "auto" | "always" | "never";
function toMode(v: boolean | null): ApprovalMode {
  return v === true ? "always" : v === false ? "never" : "auto";
}
function fromMode(m: ApprovalMode): boolean | null {
  return m === "always" ? true : m === "never" ? false : null;
}

export function PolicyPanel() {
  const g = useGateway();
  const [draft, setDraft] = useState<PolicyState | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    g.refreshPolicy();
  }, [g.refreshPolicy]);

  // Seed the editable draft from the loaded policy (once it arrives / changes).
  useEffect(() => {
    if (g.policy) setDraft(structuredClone(g.policy));
  }, [g.policy]);

  const dirty = useMemo(() => {
    if (!draft || !g.policy) return false;
    return JSON.stringify(draft.policy) !== JSON.stringify(g.policy.policy);
  }, [draft, g.policy]);

  if (!draft) {
    return (
      <section className="section" id="policy">
        <div className="shell"><span className="dim mono">loading policy…</span></div>
      </section>
    );
  }

  const p = draft.policy;

  function setTool(name: string, patch: Partial<ToolPolicy>) {
    setDraft((d) => {
      if (!d) return d;
      const next = structuredClone(d);
      next.policy.tools[name] = { ...next.policy.tools[name], ...patch };
      return next;
    });
  }
  function setGuard(patch: Partial<typeof p.guardrails>) {
    setDraft((d) => {
      if (!d) return d;
      const next = structuredClone(d);
      next.policy.guardrails = { ...next.policy.guardrails, ...patch };
      return next;
    });
  }
  function setQuota(tier: keyof typeof p.guardrails.tierQuotas, value: number) {
    setGuard({ tierQuotas: { ...p.guardrails.tierQuotas, [tier]: value } });
  }

  async function save() {
    await g.savePolicy({
      tools: p.tools,
      guardrails: p.guardrails,
      approvalThresholdUsd: p.approvalThresholdUsd,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2600);
  }

  return (
    <section className="section" id="policy">
      <div className="shell">
        <div className="between wrap" style={{ gap: 16 }}>
          <div>
            <span className="eyebrow"><span className="dot" /> POLICY AS CODE</span>
            <h2 className="h-sec">Tune the gateway, live.</h2>
            <p className="sub" style={{ maxWidth: "56ch" }}>
              Trust thresholds, prices, approval rules, and guardrail caps are one editable document —
              applied on the next call, no redeploy. This is the difference between a fixed demo and a
              product an operator actually runs.
            </p>
          </div>
          <div className="row gap-8">
            <button className="btn btn-ghost" onClick={() => g.resetPolicy()} type="button">Reset defaults</button>
            <button className="btn btn-primary" onClick={save} disabled={!dirty} type="button">
              {saved ? "✓ Applied" : dirty ? "Apply policy" : "No changes"}
            </button>
          </div>
        </div>

        {/* Per-tool rules */}
        <div className="panel mt-24" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line-soft)" }}>
            <span className="label" style={{ margin: 0 }}>Per-tool rules</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="policy-table">
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>Risk</th>
                  <th>Min score</th>
                  <th>Price ($)</th>
                  <th>Approval</th>
                </tr>
              </thead>
              <tbody>
                {draft.tools.map((t) => {
                  const tp = p.tools[t.name];
                  if (!tp) return null;
                  return (
                    <tr key={t.name}>
                      <td className="mono" style={{ color: "var(--text-1)" }}>{t.name}</td>
                      <td><span className="mono" style={{ fontSize: 10, color: RISK_COLOR[t.risk] }}>{t.risk}</span></td>
                      <td>
                        <input className="pol-input" type="number" min={0} max={100} value={tp.minScore}
                          onChange={(e) => setTool(t.name, { minScore: Number(e.target.value) })} />
                      </td>
                      <td>
                        <input className="pol-input" type="number" min={0} step={0.01} value={tp.basePrice}
                          onChange={(e) => setTool(t.name, { basePrice: Number(e.target.value) })} />
                      </td>
                      <td>
                        <select className="pol-input" value={toMode(tp.requiresApproval)}
                          onChange={(e) => setTool(t.name, { requiresApproval: fromMode(e.target.value as ApprovalMode) })}>
                          <option value="auto">auto</option>
                          <option value="always">always</option>
                          <option value="never">never</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Guardrail caps + approval threshold */}
        <div className="panel mt-16" style={{ padding: 16 }}>
          <span className="label">Guardrail caps & approval threshold</span>
          <div className="row wrap gap-16 mt-12">
            <Field label="Budget cap ($)" value={p.guardrails.budgetUsd} step={0.1}
              onChange={(v) => setGuard({ budgetUsd: v })} />
            <Field label="Velocity ($/min)" value={p.guardrails.velocityUsd} step={0.1}
              onChange={(v) => setGuard({ velocityUsd: v })} />
            <Field label="Burst max (RED/min)" value={p.guardrails.burstMax} step={1}
              onChange={(v) => setGuard({ burstMax: v })} />
            <Field label="Quarantine (min)" value={p.guardrails.quarantineMinutes} step={1}
              onChange={(v) => setGuard({ quarantineMinutes: v })} />
            <Field label="Quota window (min)" value={p.guardrails.quotaWindowMinutes} step={1}
              onChange={(v) => setGuard({ quotaWindowMinutes: v })} />
            <Field label="AAA quota" value={p.guardrails.tierQuotas.AAA ?? 120} step={1}
              onChange={(v) => setQuota("AAA", v)} />
            <Field label="BA quota" value={p.guardrails.tierQuotas.BA ?? 40} step={1}
              onChange={(v) => setQuota("BA", v)} />
            <Field label="C quota" value={p.guardrails.tierQuotas.C ?? 3} step={1}
              onChange={(v) => setQuota("C", v)} />
            <Field label="Approval threshold ($)" value={p.approvalThresholdUsd} step={1}
              onChange={(v) => setDraft((d) => (d ? { ...d, policy: { ...d.policy, approvalThresholdUsd: v } } : d))} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Field({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="col gap-6">
      <span className="dimmer mono" style={{ fontSize: 10 }}>{label}</span>
      <input className="pol-input" type="number" step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: 120 }} />
    </label>
  );
}
