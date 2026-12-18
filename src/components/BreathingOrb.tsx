interface BreathingOrbProps {
  /** Whether the 60s guided break timer is actively running. */
  active: boolean;
  /** Elapsed seconds inside the 60s micro-break (0..60). */
  elapsedSec: number;
  /** Total break duration in seconds (60). */
  totalSec?: number;
}

/**
 * 14-second restorative respiratory cadence:
 * Inhale (4s) -> Hold (4s) -> Exhale (6s)
 */
export function getBreathPhase(elapsedSec: number): {
  label: string;
  phaseDuration: number;
  phaseRemaining: number;
  scale: number;
  glowOpacity: number;
  accentHex: string;
} {
  const cycle = elapsedSec % 14;
  if (cycle < 4) {
    const t = cycle / 4;
    const ease = 0.5 - 0.5 * Math.cos(t * Math.PI);
    return {
      label: "Inhale (4s)",
      phaseDuration: 4,
      phaseRemaining: Math.ceil(4 - cycle),
      scale: 0.72 + ease * 0.34,
      glowOpacity: 0.45 + ease * 0.45,
      accentHex: "#22D3EE",
    };
  }
  if (cycle < 8) {
    return {
      label: "Hold (4s)",
      phaseDuration: 4,
      phaseRemaining: Math.ceil(8 - cycle),
      scale: 1.06,
      glowOpacity: 0.9,
      accentHex: "#10B981",
    };
  }
  const t = (cycle - 8) / 6;
  const ease = 0.5 - 0.5 * Math.cos(t * Math.PI);
  return {
    label: "Exhale (6s)",
    phaseDuration: 6,
    phaseRemaining: Math.ceil(14 - cycle),
    scale: 1.06 - ease * 0.34,
    glowOpacity: 0.9 - ease * 0.45,
    accentHex: "#38BDF8",
  };
}

/**
 * Multi-layered glowing CSS/SVG radial Breathing Orb synced to
 * Inhale (4s) • Hold (4s) • Exhale (6s) with a circular SVG progress ring.
 */
export function BreathingOrb({
  active,
  elapsedSec,
  totalSec = 60,
}: BreathingOrbProps) {
  const phase = getBreathPhase(active ? elapsedSec : 0);
  const remaining = Math.max(0, Math.ceil(totalSec - elapsedSec));
  const complete = elapsedSec >= totalSec;

  const ringRadius = 128;
  const ringCirc = 2 * Math.PI * ringRadius;
  const progress = Math.max(0, Math.min(1, elapsedSec / totalSec));
  const dashOffset = ringCirc * (1 - progress);

  return (
    <div className="flex flex-col items-center gap-4 select-none">
      <div className="relative flex items-center justify-center w-[290px] h-[290px]">
        {/* Outer SVG Progress Ring */}
        <svg
          viewBox="0 0 290 290"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <linearGradient id="orbProgressGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="55%" stopColor="#22D3EE" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
          </defs>
          <circle
            cx="145"
            cy="145"
            r={ringRadius}
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="4"
          />
          <circle
            cx="145"
            cy="145"
            r={ringRadius}
            fill="none"
            stroke="url(#orbProgressGrad)"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={ringCirc}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 145 145)"
            className="gauge-ring"
          />
        </svg>

        {/* Layer 1: Wide Ambient Aura */}
        <div
          className="absolute rounded-full pointer-events-none transition-all duration-700 ease-out"
          style={{
            width: 215,
            height: 215,
            transform: `scale(${phase.scale * 1.06})`,
            opacity: active ? phase.glowOpacity * 0.55 : 0.35,
            background:
              "radial-gradient(circle, rgba(34,211,238,0.42) 0%, rgba(16,185,129,0.18) 48%, rgba(11,15,23,0) 74%)",
            filter: "blur(18px)",
          }}
        />

        {/* Layer 2: Translucent Harmonic Shell */}
        <div
          className="absolute rounded-full border border-cyan-300/25 pointer-events-none transition-all duration-500 ease-out"
          style={{
            width: 192,
            height: 192,
            transform: `scale(${phase.scale})`,
            opacity: active ? 0.65 : 0.4,
            background:
              "radial-gradient(circle at 35% 30%, rgba(165,243,252,0.22), rgba(14,116,144,0.12) 60%, rgba(15,23,42,0.05) 100%)",
          }}
        />

        {/* Layer 3: Inner Radial Core */}
        <div
          className="absolute rounded-full border border-emerald-200/35 pointer-events-none transition-all duration-500 ease-out"
          style={{
            width: 152,
            height: 152,
            transform: `scale(${phase.scale})`,
            opacity: active ? 0.96 : 0.8,
            boxShadow: `0 0 42px rgba(34, 211, 238, ${active ? phase.glowOpacity * 0.48 : 0.25}), inset 0 0 28px rgba(165, 243, 252, 0.35)`,
            background:
              "radial-gradient(circle at 34% 28%, rgba(207,250,254,0.92) 0%, rgba(34,211,238,0.68) 38%, rgba(16,185,129,0.42) 72%, rgba(15,23,42,0.24) 100%)",
          }}
        />

        {/* Center Readout */}
        <div className="relative z-10 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-[11px] font-mono uppercase tracking-widest text-slate-950 font-semibold">
            {complete ? "Complete" : active ? phase.label.split(" ")[0] : "Ready"}
          </span>
          <span className="text-4xl font-mono font-semibold tabular-nums text-white mt-0.5 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
            {remaining}s
          </span>
          {active && !complete && (
            <span className="text-[10px] font-mono text-cyan-50/90 tabular-nums mt-0.5">
              {phase.phaseRemaining}s in phase
            </span>
          )}
        </div>
      </div>

      {/* Explicit Phase Indicator Legend */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono">
        {["Inhale (4s)", "Hold (4s)", "Exhale (6s)"].map((label) => {
          const isCurrent = active && !complete && phase.label === label;
          return (
            <span
              key={label}
              className={`px-2.5 py-1 rounded-full border transition-colors ${
                isCurrent
                  ? "bg-emerald-500/18 border-emerald-400/50 text-emerald-200"
                  : "bg-[#0B0F17]/70 border-slate-700/40 text-slate-500"
              }`}
            >
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
