"use client";

/* ============================================================
   TrustMCP — The Gauntlet (live)
   A visualization of the runtime trust pipeline. Each /api/events
   Decision spawns an agent that runs the six checkpoints and is
   squashed at the gate that blocked it (Decision.blockedBy) or
   reaches the vault when allowed.

   Drop into src/components/. Mount in app/page.tsx inside
   <GatewayProvider> (e.g. right after <TierStrip />):
     import { Gauntlet } from "@/components/gauntlet";
     <Gauntlet />
   ============================================================ */
import { useEffect, useRef, useState } from "react";
import { useGateway, type Decision } from "./store";
import { tierGroup } from "@/lib/tiers";
import { Bot, VaultRobot, PrizeCore, Icon, BOT_TINTS } from "./gauntlet-sprites";

const GATES = [
  { id: "identity",   n: "01", label: "Identity",   q: "Who is calling?",       icon: "fingerprint" },
  { id: "trust",      n: "02", label: "Trust Score", q: "Can we trust it?",      icon: "shield" },
  { id: "policy",     n: "03", label: "Policy",      q: "Cleared for this tool?", icon: "scroll" },
  { id: "guardrails", n: "04", label: "Guardrails",  q: "Acting sketchy?",       icon: "scan" },
  { id: "approval",   n: "05", label: "Approval",    q: "Needs a human?",        icon: "user-check" },
  { id: "payment",    n: "06", label: "x402 Pay",    q: "Did it pay?",           icon: "coins" },
];
const GATEX = [16, 29, 42, 55, 68, 80];
const VAULTX = 93, EXITX = 112, ROWS = [-84, 0, 84];
const MOVE = 600, SCAN = 520, HOLD = 1000, VAULT = 900, DEATH = 880, EXIT_MOVE = 1050;
const SPAWN_GAP = 700, MAX_BOTS = 6, FLARE = 700;

const KIND_COLOR: Record<string, string> = {
  pass: "var(--accent)", vault: "var(--green)", prize: "var(--green)",
  blocked: "var(--red)", quarantine: "var(--red)", approval: "var(--amber)",
  payment: "var(--amber)", sandbox: "var(--text-3)",
};

type Fate = { gateIdx: number; kind: string; code: string; price: number };
// Map a real gateway Decision onto a gate + outcome.
function fateFromDecision(d: Decision): Fate {
  const price = d.payment?.state === "settled" ? d.payment.amount : d.price || 0;
  if (d.allow) return { gateIdx: 6, kind: "prize", code: "200", price };
  switch (d.blockedBy) {
    case "pending-eval":      return { gateIdx: 0, kind: "sandbox",    code: "PENDING", price: 0 };
    case "kill-switch":       return { gateIdx: 0, kind: "blocked",    code: "LOCKED",  price: 0 };
    case "trust-gate":        return { gateIdx: 1, kind: "blocked",    code: "403",     price: 0 };
    case "read-only":         return { gateIdx: 1, kind: "blocked",    code: "423",     price: 0 };
    case "tool-policy":       return { gateIdx: 2, kind: "blocked",    code: "403",     price: 0 };
    case "guardrail":         return { gateIdx: 3, kind: "quarantine", code: "BLOCKED", price: 0 };
    case "tool-poisoning":    return { gateIdx: 3, kind: "quarantine", code: "POISON",  price: 0 };
    case "approval-required": return { gateIdx: 4, kind: "approval",   code: "202",     price: 0 };
    case "approval-denied":   return { gateIdx: 4, kind: "blocked",    code: "403",     price: 0 };
    case "payment-required":  return { gateIdx: 5, kind: "payment",    code: "402",     price: d.price || 0 };
    default:                  return { gateIdx: 2, kind: "blocked",    code: "403",     price: 0 };
  }
}
function tintFor(d: Decision): string {
  if (d.blockedBy === "pending-eval") return "neutral";
  const g = tierGroup(d.tier);
  return g === "green" ? "green" : g === "amber" ? "amber" : "red";
}

type Stop = { x: number; gate: number | null; kind: string; dwell: number; terminal: boolean; prize?: boolean; move?: number };
function buildStops(fate: Fate): Stop[] {
  const stops: Stop[] = [];
  const lastGate = fate.gateIdx === 6 ? 5 : fate.gateIdx;
  for (let i = 0; i <= lastGate; i++) {
    const terminal = fate.gateIdx !== 6 && i === fate.gateIdx;
    const kind = terminal ? fate.kind : "pass";
    const dwell = terminal ? (kind === "approval" ? HOLD : DEATH) : SCAN;
    stops.push({ x: GATEX[i], gate: i, kind, dwell, terminal });
  }
  if (fate.gateIdx === 6) {
    stops.push({ x: VAULTX, gate: null, kind: "vault", dwell: VAULT, terminal: false, prize: true });
    stops.push({ x: EXITX, gate: null, kind: "exit", dwell: 0, terminal: false, move: EXIT_MOVE });
  }
  return stops;
}

type LiveBot = {
  uid: number; tint: string; glitch: boolean; name: string; code: string; codeKind: string;
  stops: Stop[]; stopIdx: number; x: number; fromX: number; row: number;
  phase: "move" | "dwell"; phaseStart: number; kind: string; dying: boolean; gotPrize: boolean; done: boolean;
};

const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const agentName = (id: string) => {
  const map: Record<string, string> = {
    "aaa-trusted-agent": "Atlas", "b-tier-bot": "Mercury", "low-trust-scraper": "Gremlin",
    "malicious-drainer": "Reaper", "unknown-newcomer": "Nova", "broke-agent": "Penny", "hijacked-agent": "Atlas",
  };
  return map[id] || id.slice(0, 10);
};

export function Gauntlet() {
  const g = useGateway();
  const [, setFrame] = useState(0);
  const [hoverGate, setHoverGate] = useState<number | null>(null);

  const clock = useRef(0);
  const lastNow = useRef(0);
  const bots = useRef<LiveBot[]>([]);
  const flares = useRef<Record<number, { color: string; until: number }>>({});
  const vaultUntil = useRef(0);
  const queue = useRef<Decision[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const primed = useRef(false);
  const nextSpawn = useRef(0);
  const uid = useRef(0);
  const rowc = useRef(0);

  // collect new decisions -> spawn queue (skip the backlog present at mount)
  useEffect(() => {
    if (!primed.current) {
      g.decisions.forEach((d) => seen.current.add(d.id));
      primed.current = true;
      return;
    }
    for (const d of [...g.decisions].reverse()) {
      if (!seen.current.has(d.id)) { seen.current.add(d.id); queue.current.push(d); }
    }
    if (seen.current.size > 600) seen.current = new Set(g.decisions.map((d) => d.id));
  }, [g.decisions]);

  function launch(d: Decision) {
    const fate = fateFromDecision(d);
    bots.current.push({
      uid: uid.current++, tint: tintFor(d), glitch: d.blockedBy === "guardrail" || d.blockedBy === "tool-poisoning",
      name: agentName(d.agentId), code: fate.code, codeKind: fate.kind,
      stops: buildStops(fate), stopIdx: 0, x: 4, fromX: 4, row: ROWS[rowc.current++ % ROWS.length],
      phase: "move", phaseStart: clock.current, kind: "walk", dying: false, gotPrize: false, done: false,
    });
  }

  function onArrive(b: LiveBot, stop: Stop) {
    b.kind = stop.kind;
    if (stop.gate != null) flares.current[stop.gate] = { color: KIND_COLOR[stop.kind] || "var(--accent)", until: clock.current + FLARE };
    if (stop.kind === "vault") { vaultUntil.current = clock.current + 1500; b.gotPrize = true; }
    if (stop.terminal) b.dying = true;
  }

  function step(b: LiveBot) {
    if (b.done) return;
    const stop = b.stops[b.stopIdx];
    const e = clock.current - b.phaseStart;
    if (b.phase === "move") {
      const dur = stop.move || MOVE;
      const p = Math.min(e / dur, 1);
      b.x = b.fromX + (stop.x - b.fromX) * easeInOut(p);
      if (p >= 1) { b.x = stop.x; b.phase = "dwell"; b.phaseStart = clock.current; onArrive(b, stop); }
    } else if (e >= stop.dwell) {
      if (stop.terminal) { b.done = true; return; }
      if (b.stopIdx >= b.stops.length - 1) { b.done = true; return; }
      b.stopIdx++; b.fromX = b.x; b.phase = "move"; b.phaseStart = clock.current; b.kind = "walk";
    }
  }

  useEffect(() => {
    lastNow.current = performance.now();
    const iv = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(now - lastNow.current, 80);
      lastNow.current = now;
      clock.current += dt;
      const c = clock.current;
      if (c >= nextSpawn.current && queue.current.length && bots.current.length < MAX_BOTS) {
        nextSpawn.current = c + SPAWN_GAP;
        launch(queue.current.shift()!);
      }
      bots.current.forEach(step);
      bots.current = bots.current.filter((b) => !b.done);
      setFrame((f) => (f + 1) % 1e6);
    }, 1000 / 60);
    return () => clearInterval(iv);
  }, []);

  const s = g.stats;
  const vActive = vaultUntil.current > clock.current;
  const money = (n: number) => "$" + (n < 0.1 ? n.toFixed(3) : n.toFixed(2));

  return (
    <section className="section" id="gauntlet">
      <style>{GAUNTLET_CSS}</style>
      <div className="shell">
        <div className="between wrap" style={{ gap: 16 }}>
          <div>
            <span className="eyebrow"><span className="dot" /> RUNTIME PIPELINE</span>
            <h2 className="h-sec">The Gauntlet.</h2>
            <p className="sub mt-4">Each bot is one <strong>live agent call</strong> (from <span className="mono">/api/events</span>). It runs six checkpoints in order — and is squashed at the gate that blocks it, or reaches the vault and runs the tool. Bot color = trust tier.</p>
          </div>
          <div className="row gap-12 wrap" style={{ alignItems: "center" }}>
            <button className="btn btn-primary btn-sm" onClick={() => g.runSampleTraffic()}>
              <Icon name="play" size={13} style={{ marginRight: 4 }} />Run simulation
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => g.runAttackWave()} disabled={g.attackBusy}>
              <Icon name="bug" size={13} style={{ marginRight: 4 }} />{g.attackBusy ? "Incoming…" : "Attack wave"}
            </button>
            <button className="btn btn-quiet btn-sm" onClick={() => g.setStreaming(!g.streaming)}>
              <Icon name={g.streaming ? "pause" : "play"} size={13} style={{ marginRight: 4 }} />{g.streaming ? "Pause" : "Resume"}
            </button>
          </div>
        </div>

        <div className="glt-stat-grid mt-24">
          <div className="stat"><div className="num" style={{ color: "var(--green)" }}>{s.allowed}</div><div className="lbl">Passed</div></div>
          <div className="stat"><div className="num" style={{ color: "var(--red)" }}>{s.blocked}</div><div className="lbl">Denied</div></div>
          <div className="stat"><div className="num" style={{ color: "var(--amber)" }}>{s.paid}</div><div className="lbl">Paid · x402</div></div>
          <div className="stat"><div className="num" style={{ color: "var(--accent-bright)" }}>{money(s.revenue)}</div><div className="lbl">Revenue · USDC</div></div>
        </div>

        <div className="glt-lanewrap mt-24">
        <div className="panel glt-lane">
          <div className="glt-band" />
          <div className="glt-tag"><Icon name="lock" size={12} /> SECURITY LAYER</div>

          {GATES.map((gt, i) => {
            const fl = flares.current[i] && flares.current[i].until > clock.current ? flares.current[i] : null;
            return (
              <div key={gt.id} className={"glt-gate" + (fl ? " glt-flare" : "") + (hoverGate === i ? " glt-ghover" : "")}
                style={{ left: GATEX[i] + "%", ...(fl ? ({ ["--gc" as string]: fl.color } as React.CSSProperties) : {}) }}
                onMouseEnter={() => setHoverGate(i)} onMouseLeave={() => setHoverGate(null)}>
                <div className="glt-beam" />
                <div className="glt-cap">{gt.n}</div>
                <div className="glt-icon"><Icon name={gt.icon} size={21} /></div>
                <div className="glt-label">{gt.label}</div>
                <div className="glt-q">{gt.q}</div>
              </div>
            );
          })}

          <div className={"glt-vault" + (vActive ? " glt-vault-on" : "")} style={{ left: VAULTX + "%" }}>
            <VaultRobot active={vActive} size={150} />
            <div className="glt-vlabel">PROTECTED TOOL</div>
          </div>

          {bots.current.map((b) => {
            let inner = "";
            if (b.kind === "pass" || b.kind === "vault") inner = "glt-scan";
            if (b.kind === "approval") inner = "glt-hold";
            if (b.dying && b.kind === "blocked") inner = "glt-squash";
            if (b.dying && b.kind === "quarantine") inner = "glt-quar";
            if (b.dying && (b.kind === "sandbox" || b.kind === "payment" || b.kind === "approval")) inner = "glt-eject";
            if (b.kind === "exit") inner = "glt-exit";
            // a passing agent converges onto the safe's center (it "runs the tool")
            const vaulting = b.kind === "vault" || b.kind === "exit" || b.gotPrize;
            return (
              <div key={b.uid} className="glt-bot" style={{ left: b.x + "%", top: vaulting ? "50%" : `calc(30% + ${b.row}px)`, transition: "top .55s var(--ease)" }}>
                {(b.kind === "pass" || b.kind === "vault") && <div className="glt-ring" style={{ ["--rc" as string]: KIND_COLOR[b.kind] }} />}
                {b.dying && <div className="glt-ring glt-ring-hit" style={{ ["--rc" as string]: KIND_COLOR[b.kind] || "var(--red)" }} />}
                <div className={"glt-bi " + inner}>
                  {b.gotPrize && <div className="glt-prize"><PrizeCore size={32} /></div>}
                  <Bot tint={b.tint} glitch={b.glitch} size={46} />
                  {(b.dying || b.kind === "approval") && <div className={"glt-pop pop-" + b.codeKind}>{b.code}</div>}
                  <div className="glt-name" style={{ color: (BOT_TINTS[b.tint] || BOT_TINTS.green).mid }}>{b.name}</div>
                </div>
                {b.dying && b.kind === "quarantine" && <div className="glt-cage"><i /><i /></div>}
              </div>
            );
          })}
        </div>
        </div>

        <div className="row gap-16 wrap glt-legend">
          <span><i style={{ background: "var(--green)" }} /> Passed — tool runs</span>
          <span><i style={{ background: "var(--red)" }} /> Blocked / quarantined</span>
          <span><i style={{ background: "var(--amber)" }} /> 202 approval · 402 unpaid</span>
          <span><i style={{ background: "var(--text-3)" }} /> Sandboxed — unknown</span>
          <span className="dimmer mono" style={{ marginLeft: "auto", fontSize: 11 }}>
            {g.streaming ? "● live · /api/events" : "paused"}
          </span>
        </div>
      </div>
    </section>
  );
}

const GAUNTLET_CSS = `
.glt-lane{position:relative;height:440px;overflow:hidden;background:var(--bg-1);}
.glt-band{position:absolute;top:9%;bottom:9%;left:9%;width:76%;border-radius:var(--radius-lg);background:oklch(1 0 0 / .4);border:1px solid var(--line-soft);}
.glt-band::before,.glt-band::after{content:"";position:absolute;left:0;right:0;height:1px;background:linear-gradient(90deg,transparent,var(--line-soft),transparent);}
.glt-band::before{top:-1px;}.glt-band::after{bottom:-1px;}
.glt-tag{position:absolute;top:calc(9% - 12px);left:9%;transform:translateX(10px);display:flex;align-items:center;gap:7px;padding:3px 12px;background:var(--bg-1);border:1px solid var(--line-soft);border-radius:999px;font-family:var(--mono);font-size:10px;font-weight:600;letter-spacing:.14em;color:var(--text-3);z-index:5;box-shadow:var(--shadow-1);}
.glt-gate{position:absolute;top:0;bottom:0;width:0;transform:translateX(-50%);z-index:6;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:14px;}
.glt-beam{position:absolute;top:9%;bottom:9%;left:50%;width:1px;transform:translateX(-50%);background:linear-gradient(180deg,transparent,var(--line-soft) 16%,var(--line-soft) 84%,transparent);transition:all .3s var(--ease);}
.glt-cap{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:var(--bg-1);border:1px solid var(--line);font-family:var(--mono);font-size:11px;font-weight:600;color:var(--text-3);box-shadow:var(--shadow-1);position:relative;}
.glt-icon{margin-top:14px;width:46px;height:46px;border-radius:var(--radius-sm);display:grid;place-items:center;color:var(--text-1);background:var(--bg-1);border:1px solid var(--line-soft);box-shadow:var(--shadow-1);transition:all .3s var(--ease);position:relative;}
.glt-label{margin-top:11px;font-size:13.5px;font-weight:600;color:var(--text);letter-spacing:-.02em;white-space:nowrap;}
.glt-q{margin-top:2px;font-family:var(--mono);font-size:10.5px;color:var(--text-2);white-space:nowrap;}
.glt-ghover .glt-icon{border-color:var(--accent);background:var(--accent-soft);color:var(--accent);transform:scale(1.05);}
.glt-flare .glt-icon{border-color:var(--gc);color:#fff;background:var(--gc);box-shadow:0 2px 8px color-mix(in oklab,var(--gc) 26%,transparent);transform:scale(1.05);}
.glt-flare .glt-beam{background:linear-gradient(180deg,transparent,var(--gc) 16%,var(--gc) 84%,transparent);width:2px;}
.glt-flare .glt-cap{border-color:var(--gc);}
/* scan / impact ring — centered on the bot, not the gate */
.glt-ring{position:absolute;top:50%;left:50%;width:46px;height:46px;border-radius:50%;border:2px solid var(--rc);transform:translate(-50%,-50%);pointer-events:none;z-index:7;animation:gltScanRing 1.1s var(--ease) infinite;}
.glt-ring-hit{animation:gltHitRing .6s var(--ease) forwards;}
@keyframes gltScanRing{0%{width:40px;height:40px;opacity:.45;}100%{width:74px;height:74px;opacity:0;}}
@keyframes gltHitRing{0%{width:34px;height:34px;opacity:.8;}100%{width:118px;height:118px;opacity:0;}}
.glt-vault{position:absolute;top:50%;transform:translate(-50%,-50%);z-index:6;display:flex;flex-direction:column;align-items:center;}
.glt-vlabel{font-family:var(--mono);font-size:11px;font-weight:600;letter-spacing:.16em;color:var(--accent-dim);margin-top:2px;}
.glt-vault-on .glt-vlabel{color:var(--green);}
.glt-bot{position:absolute;transform:translate(-50%,-50%);z-index:8;}
.glt-bi{position:relative;display:grid;place-items:center;transform-origin:center bottom;}
.glt-name{position:absolute;bottom:-22px;left:50%;transform:translateX(-50%);font-family:var(--mono);font-size:9.5px;font-weight:600;white-space:nowrap;padding:1px 7px;border-radius:999px;background:var(--bg-1);border:1px solid var(--line-soft);box-shadow:var(--shadow-1);}
.glt-prize{position:absolute;top:-24px;left:50%;transform:translateX(-50%);animation:gltRise .5s var(--ease) both;z-index:2;}
@keyframes gltRise{0%{transform:translate(-50%,22px) scale(.2);opacity:0;}100%{transform:translate(-50%,0) scale(1);opacity:1;}}
.glt-scan{animation:gltBob .54s var(--ease) infinite alternate;}
@keyframes gltBob{to{transform:translateY(-3px);}}
.glt-hold{animation:gltHold .6s var(--ease) infinite alternate;}
@keyframes gltHold{to{transform:translateY(-4px) rotate(-2deg);}}
.glt-squash{animation:gltSquash .85s var(--ease) forwards;}
@keyframes gltSquash{0%{transform:scaleY(1);}32%{transform:translateY(-6px) scale(1.12,.92);}60%{transform:translateY(32px) scaleX(1.55) scaleY(.12);opacity:1;}100%{transform:translateY(36px) scaleX(1.7) scaleY(.05);opacity:0;}}
.glt-eject{animation:gltEject .9s var(--ease) forwards;}
@keyframes gltEject{0%{transform:translateX(0) rotate(0);opacity:1;}100%{transform:translateX(-110px) translateY(-28px) rotate(-38deg) scale(.7);opacity:0;}}
.glt-quar{animation:gltShake .9s var(--ease) forwards;}
@keyframes gltShake{0%,50%{transform:translateX(0);filter:none;}8%{transform:translateX(-3px);}16%{transform:translateX(3px);}24%{transform:translateX(-2px);}32%{transform:translateX(2px);}40%{transform:translateX(0);}100%{transform:scale(.82);opacity:0;filter:grayscale(.7) brightness(.9);}}
.glt-cage{position:absolute;top:50%;left:50%;width:64px;height:78px;transform:translate(-50%,-50%);border:2px solid var(--red);border-radius:10px;box-shadow:0 4px 16px var(--red-bg),inset 0 0 12px var(--red-bg);opacity:0;animation:gltCage .9s var(--ease) forwards;pointer-events:none;z-index:3;}
.glt-cage i{position:absolute;background:var(--red-line);}
.glt-cage i:nth-child(1){left:50%;top:6px;bottom:6px;width:1.5px;}
.glt-cage i:nth-child(2){top:50%;left:6px;right:6px;height:1.5px;}
@keyframes gltCage{0%{opacity:0;transform:translate(-50%,-50%) scale(1.7);}22%{opacity:1;transform:translate(-50%,-50%) scale(1);}78%{opacity:1;}100%{opacity:0;}}
.glt-exit{animation:gltExit 1.05s var(--ease) forwards;}
@keyframes gltExit{0%{transform:translateY(0);opacity:1;}70%{opacity:1;}100%{transform:translateY(-24px);opacity:0;}}
.glt-pop{position:absolute;top:-34px;left:50%;transform:translateX(-50%);font-family:var(--mono);font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;white-space:nowrap;animation:gltPop .95s var(--ease) forwards;z-index:4;box-shadow:var(--shadow-1);}
@keyframes gltPop{0%{transform:translate(-50%,10px) scale(.6);opacity:0;}25%{transform:translate(-50%,0) scale(1);opacity:1;}100%{transform:translate(-50%,-22px) scale(1);opacity:0;}}
.pop-blocked,.pop-quarantine{background:var(--red-bg);color:var(--red);border:1px solid var(--red-line);}
.pop-approval,.pop-payment{background:var(--amber-bg);color:var(--amber);border:1px solid var(--amber-line);}
.pop-sandbox{background:var(--bg-2);color:var(--text-2);border:1px solid var(--line);}
.glt-legend{margin-top:16px;font-size:12px;color:var(--text-1);}
.glt-legend span{display:inline-flex;align-items:center;gap:8px;}
.glt-legend i{width:9px;height:9px;border-radius:3px;}
.glt-stat-grid{display:grid;gap:14px;grid-template-columns:repeat(4,minmax(0,1fr));}
.glt-lanewrap{overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;border-radius:var(--radius);}
@media(max-width:640px){
  /* keep the pipeline proportions and let the user swipe it horizontally */
  .glt-lane{min-width:640px;height:380px;}
  .glt-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr));}
  .glt-legend{font-size:11px;gap:10px;}
}
`;
