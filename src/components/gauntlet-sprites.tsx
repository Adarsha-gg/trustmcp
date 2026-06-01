"use client";

/* ============================================================
   TrustMCP — Gauntlet sprites (Bot / VaultRobot / PrizeCore / Icon)
   Drop into src/components/. Light/codebase theme; uses globals.css vars.
   ============================================================ */
import { useMemo } from "react";

export const BOT_TINTS: Record<string, { hi: string; mid: string; soft: string }> = {
  green:   { hi: "#37c98a", mid: "#2f9e63", soft: "rgba(47,158,99,0.16)" },
  amber:   { hi: "#ef9f37", mid: "#d6852a", soft: "rgba(214,133,42,0.16)" },
  red:     { hi: "#ef6a6d", mid: "#d6454a", soft: "rgba(214,69,74,0.16)" },
  neutral: { hi: "#b3ada5", mid: "#857c72", soft: "rgba(133,124,114,0.14)" },
  accent:  { hi: "#f0855a", mid: "#e0683a", soft: "rgba(224,104,58,0.16)" },
};

const ICON_PATHS: Record<string, string[]> = {
  fingerprint: ["M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4","M14 13.12c0 2.38 0 6.38-1 8.88","M17.29 21.02c.12-.6.43-2.3.5-3.02","M2 12a10 10 0 0 1 18-6","M2 16h.01","M21.8 16c.2-2 .131-5.354 0-6","M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2","M8.65 22c.21-.66.45-1.32.57-2","M9 6.8a6 6 0 0 1 9 5.2v2"],
  shield: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z","m9 12 2 2 4-4"],
  scroll: ["M19 17V5a2 2 0 0 0-2-2H4","M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3","M15 8h-5","M15 12h-5"],
  scan: ["M3 7V5a2 2 0 0 1 2-2h2","M17 3h2a2 2 0 0 1 2 2v2","M21 17v2a2 2 0 0 1-2 2h-2","M7 21H5a2 2 0 0 1-2-2v-2","M18.944 12.33a1 1 0 0 0 0-.66 7.5 7.5 0 0 0-13.888 0 1 1 0 0 0 0 .66 7.5 7.5 0 0 0 13.888 0"],
  "user-check": ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2","m16 11 2 2 4-4"],
  coins: ["M18.09 10.37A6 6 0 1 1 10.34 18","M7 6h1v4","m16.71 13.88.7.71-2.82 2.82"],
  play: ["M5 3.5v17a1 1 0 0 0 1.5.86l13.5-8.5a1 1 0 0 0 0-1.72L6.5 2.64A1 1 0 0 0 5 3.5z"],
  pause: ["M6 4h3v16H6z","M15 4h3v16h-3z"],
  bug: ["m8 2 1.88 1.88","M14.12 3.88 16 2","M9 7.13v-1a3.003 3.003 0 1 1 6 0v1","M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6","M12 20v-9","M6.53 9C4.6 8.8 3 7.1 3 5","M6 13H2","M3 21c0-2.1 1.7-3.9 3.8-4","M20.97 5c0 2.1-1.6 3.8-3.5 4","M22 13h-4","M17.2 17c2.1.1 3.8 1.9 3.8 4"],
  lock: ["M5 10h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z","M7 10V7a5 5 0 0 1 10 0v3"],
};

export function Icon({ name, size = 20, stroke = 2, style }: { name: string; size?: number; stroke?: number; style?: React.CSSProperties }) {
  const paths = ICON_PATHS[name];
  const solid = name === "play" || name === "pause";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={solid ? "currentColor" : "none"}
      stroke={solid ? "none" : "currentColor"} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
      {(paths || []).map((d, i) => <path key={i} d={d} />)}
      {name === "scan" && <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />}
      {name === "user-check" && <circle cx="9" cy="7" r="4" />}
      {name === "coins" && <circle cx="8" cy="8" r="6" />}
    </svg>
  );
}

export function Bot({ tint = "green", size = 58, glitch = false, blink = true }: { tint?: string; size?: number; glitch?: boolean; blink?: boolean }) {
  const t = BOT_TINTS[tint] || BOT_TINTS.green;
  const u = useMemo(() => "b" + Math.random().toString(36).slice(2, 8), []);
  return (
    <svg width={size} height={size * 1.16} viewBox="0 0 80 94" fill="none" style={{ overflow: "visible", filter: "drop-shadow(0 5px 7px rgba(60,40,20,0.16))" }}>
      <defs>
        <linearGradient id={u + "body"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3d3833" /><stop offset="1" stopColor="#272320" /></linearGradient>
        <linearGradient id={u + "core"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={t.hi} /><stop offset="1" stopColor={t.mid} /></linearGradient>
      </defs>
      <line x1="40" y1="11" x2="40" y2="3" stroke={t.mid} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="40" cy="3" r="3.4" fill={t.hi}>{blink && <animate attributeName="opacity" values="1;0.4;1" dur="1.8s" repeatCount="indefinite" />}</circle>
      <rect x="22" y="10" width="36" height="26" rx="9" fill={`url(#${u}body)`} stroke={t.mid} strokeWidth="1.5" />
      <rect x="27" y="16" width="26" height="13" rx="6" fill="#1b1815" />
      <g fill={t.hi}>
        <rect x="31.5" y="20" width="6.5" height="5.4" rx="2.6">{blink && <animate attributeName="height" values="5.4;5.4;0.8;5.4" dur="3.8s" repeatCount="indefinite" keyTimes="0;0.93;0.965;1" />}</rect>
        <rect x="42" y="20" width="6.5" height="5.4" rx="2.6">{blink && <animate attributeName="height" values="5.4;5.4;0.8;5.4" dur="3.8s" repeatCount="indefinite" keyTimes="0;0.93;0.965;1" />}</rect>
      </g>
      <rect x="36" y="35" width="8" height="5" fill="#2c2824" />
      <rect x="20" y="40" width="40" height="34" rx="11" fill={`url(#${u}body)`} stroke={t.mid} strokeWidth="1.5" />
      <line x1="26" y1="48" x2="54" y2="48" stroke="rgba(255,255,255,0.06)" strokeWidth="1.2" />
      <circle cx="40" cy="58" r="8.5" fill="#1b1815" stroke={t.mid} strokeWidth="1.2" />
      <circle cx="40" cy="58" r="4.4" fill={`url(#${u}core)`}><animate attributeName="r" values="4.4;5.4;4.4" dur="2s" repeatCount="indefinite" /></circle>
      <rect x="9" y="44" width="9" height="22" rx="4.5" fill={`url(#${u}body)`} stroke={t.mid} strokeWidth="1.2" />
      <rect x="62" y="44" width="9" height="22" rx="4.5" fill={`url(#${u}body)`} stroke={t.mid} strokeWidth="1.2" />
      <ellipse cx="40" cy="84" rx="20" ry="4.5" fill={t.soft}><animate attributeName="rx" values="20;23;20" dur="2s" repeatCount="indefinite" /></ellipse>
      <ellipse cx="40" cy="80" rx="15" ry="3.6" fill="#2c2824" stroke={t.mid} strokeWidth="1.2" />
      {glitch && (
        <g stroke={BOT_TINTS.red.hi} strokeWidth="1.6" opacity="0.85">
          <line x1="14" y1="30" x2="66" y2="30"><animate attributeName="opacity" values="0;0.85;0" dur="0.9s" repeatCount="indefinite" /></line>
          <line x1="18" y1="64" x2="62" y2="64"><animate attributeName="opacity" values="0.85;0;0.85" dur="0.7s" repeatCount="indefinite" /></line>
        </g>
      )}
    </svg>
  );
}

export function VaultRobot({ active = false, size = 200 }: { active?: boolean; size?: number }) {
  const c = active ? "#2f9e63" : "#e0683a";
  return (
    <svg width={size} height={size} viewBox="0 0 240 240" fill="none" style={{ filter: "drop-shadow(0 12px 30px rgba(70,45,25,0.18))", transition: "filter .5s var(--ease)" }}>
      <defs>
        <radialGradient id="gltVaultIris" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#fff" /><stop offset="0.5" stopColor={c} /><stop offset="1" stopColor="#2a2622" /></radialGradient>
        <linearGradient id="gltVaultPanel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#403a34" /><stop offset="1" stopColor="#2a2521" /></linearGradient>
      </defs>
      <path d="M120 14 L206 64 L206 176 L120 226 L34 176 L34 64 Z" fill="url(#gltVaultPanel)" stroke={c} strokeWidth="2.5" />
      <path d="M120 30 L192 72 L192 168 L120 210 L48 168 L48 72 Z" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="1.5" />
      <g fill={c}>
        <rect x="78" y="70" width="22" height="9" rx="4.5"><animate attributeName="opacity" values="1;0.55;1" dur="2.4s" repeatCount="indefinite" /></rect>
        <rect x="140" y="70" width="22" height="9" rx="4.5"><animate attributeName="opacity" values="1;0.55;1" dur="2.4s" repeatCount="indefinite" /></rect>
      </g>
      <circle cx="120" cy="138" r="46" fill="#211d1a" stroke={c} strokeWidth="2.5" />
      <g stroke={c} strokeWidth="2" opacity={active ? 0.95 : 0.5}>
        {[0,60,120,180,240,300].map((a) => {
          const x1 = 120 + 30*Math.cos(a*Math.PI/180), y1 = 138 + 30*Math.sin(a*Math.PI/180);
          const x2 = 120 + 44*Math.cos(a*Math.PI/180), y2 = 138 + 44*Math.sin(a*Math.PI/180);
          return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2} />;
        })}
      </g>
      <circle cx="120" cy="138" r={active ? 26 : 18} fill="url(#gltVaultIris)" style={{ transition: "r .45s var(--ease)" }}><animate attributeName="opacity" values="0.9;1;0.9" dur="1.8s" repeatCount="indefinite" /></circle>
      <circle cx="120" cy="138" r="8" fill="#fff" opacity={active ? 1 : 0.6} />
      <rect x="70" y="206" width="100" height="10" rx="5" fill="#2a2521" stroke={c} strokeWidth="1.5" />
    </svg>
  );
}

export function PrizeCore({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ filter: "drop-shadow(0 3px 8px rgba(47,158,99,0.4))" }}>
      <circle cx="32" cy="32" r="30" fill="none" stroke="#2f9e63" strokeWidth="1.5" opacity="0.55"><animateTransform attributeName="transform" type="rotate" from="0 32 32" to="360 32 32" dur="6s" repeatCount="indefinite" /></circle>
      <circle cx="32" cy="32" r="22" fill="none" stroke="#37c98a" strokeWidth="2" strokeDasharray="6 8" opacity="0.85"><animateTransform attributeName="transform" type="rotate" from="360 32 32" to="0 32 32" dur="4s" repeatCount="indefinite" /></circle>
      <circle cx="32" cy="32" r="13" fill="#fff" stroke="#37c98a" strokeWidth="2" />
      <circle cx="32" cy="32" r="7" fill="#37c98a"><animate attributeName="r" values="7;9;7" dur="1.3s" repeatCount="indefinite" /></circle>
      <circle cx="32" cy="32" r="3" fill="#fff" />
    </svg>
  );
}
