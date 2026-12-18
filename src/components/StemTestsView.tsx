import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Play, XCircle } from "lucide-react";
import {
  runTelemetryUnitTests,
  type TelemetryTestResult,
} from "../core/telemetry/telemetryTests";

const ARCHITECTURE_DIAGRAM = `
+-------------------------------------------------------------------+
| React + Vite Web Client (src/)                                    |
|   Live Monitor  |  AI Micro-Break Coach  |  Session Analytics     |
|   • 100% On-Device HUD & Simulated Scenarios                      |
|   • Circular SVG Gauges & 4-4-6 Radial Breathing Orb              |
+------------------------------+------------------------------------+
                               |
          +--------------------+--------------------+
          |                                         |
          v                                         v
+-------------------------------+   +-------------------------------+
| Biomechanical Telemetry Core  |   | Express Coaching API          |
| (src/core/telemetry/)         |   | (server.ts)                   |
| • 3s Neutral Baseline Lock    |   | • POST /api/coach/micro-break |
| • Pitch/Roll & Slouch Score   |   | • Rejects any image/frame key |
| • Blink Hysteresis (.25/.65)  |   | • Gemini API (store: false)   |
| • 60s Rolling BPM & PERCLOS   |   | • Structured 60s JSON plan    |
+-------------------------------+   +-------------------------------+
          ^
          | In-memory numeric landmark frames only (never uploaded)
   Browser Webcam (local canvas) / Deterministic Synthetic Stream
`.trim();

export function StemTestsView() {
  const [results, setResults] = useState<TelemetryTestResult[]>(() =>
    runTelemetryUnitTests()
  );
  const [formulasOpen, setFormulasOpen] = useState(true);

  const passedCount = results.filter((r) => r.passed).length;

  const handleRunTests = () => {
    setResults(runTelemetryUnitTests());
  };

  return (
    <div className="space-y-6">
      {/* Verification Panel with Clean Green Check Badges */}
      <section className="glass-card rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-slate-100">
                Telemetry Math Verification Suite
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-mono bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 rounded-full tabular-nums">
                <CheckCircle2 className="w-3 h-3" />
                {passedCount}/{results.length} Passing
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Deterministic unit assertions covering blink hysteresis, rolling BPM, posture degradation, tilt timers, and PERCLOS drowsiness math.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunTests}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-400 text-slate-950 rounded-lg hover:bg-emerald-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Run All 5 Tests
          </button>
        </div>

        <div className="overflow-x-auto border border-slate-700/40 rounded-lg">
          <table className="w-full text-left text-xs min-w-[640px]">
            <thead className="bg-[#0B0F17]/90 border-b border-slate-700/40 font-mono text-[11px] text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Suite &amp; Test Case</th>
                <th className="px-4 py-2.5 font-medium">Expected</th>
                <th className="px-4 py-2.5 font-medium">Actual</th>
                <th className="px-4 py-2.5 font-medium text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/30">
              {results.map((t) => (
                <tr key={t.id} className="bg-[#101725]/60">
                  <td className="px-4 py-3 whitespace-nowrap">
                    {t.passed ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 font-mono text-[11px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 rounded-full">
                        <CheckCircle2 className="w-3 h-3" /> Passed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 font-mono text-[11px] bg-rose-500/15 border border-rose-500/35 text-rose-300 rounded-full">
                        <XCircle className="w-3 h-3" /> Failed
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-mono text-[11px] text-slate-500">{t.suite}</div>
                    <div className="text-slate-100 mt-0.5">{t.name}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-400 tabular-nums">
                    {t.expected}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-200 tabular-nums">
                    {t.actual}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-500 text-right tabular-nums whitespace-nowrap">
                    {t.durationMs.toFixed(2)} ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collapsible Biomechanical Formulas Card */}
      <section className="glass-card rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setFormulasOpen((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-800/20 transition-colors"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Biomechanical Formulas
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Posture geometry, 60-second sliding-window blink rate, and PERCLOS drowsiness math
            </p>
          </div>
          {formulasOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {formulasOpen && (
          <div className="px-5 pb-5 pt-2 border-t border-slate-700/40 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 bg-[#0B0F17]/80 border border-slate-700/35 rounded-lg space-y-2">
              <p className="font-semibold text-emerald-300">1. Posture Geometry Score</p>
              <p className="font-mono text-[11px] text-slate-300 leading-relaxed">
                score = clamp(100 - 1.9·max(0, |Δpitch| - 2.5) - 2.1·max(0, |Δroll| - 2.0) - 1.6·max(0, drift% - 2.0) - 1.2·max(0, zoom% - 4.0), 0, 100)
              </p>
              <p className="text-slate-400 leading-relaxed">
                Computed relative to your 3-second neutral calibration baseline. Flags forward-head slouch when score stays below 65 for ≥ 20s, or sustained tilt when |roll| &gt; 10° for ≥ 15s.
              </p>
            </div>

            <div className="p-4 bg-[#0B0F17]/80 border border-slate-700/35 rounded-lg space-y-2">
              <p className="font-semibold text-cyan-300">2. Blink Rate Sliding Window</p>
              <p className="font-mono text-[11px] text-slate-300 leading-relaxed">
                CLOSE: p_eye &lt; 0.25 → OPEN: p_eye &gt; 0.65 (duration ≥ 40ms)
                <br />
                BPM = blinks_in_60s / (windowMs / 60000)
              </p>
              <p className="text-slate-400 leading-relaxed">
                Two-threshold hysteresis prevents eyelid jitter from causing double counts. Rates below 10 BPM trigger the Digital Eye Strain alert.
              </p>
            </div>

            <div className="p-4 bg-[#0B0F17]/80 border border-slate-700/35 rounded-lg space-y-2">
              <p className="font-semibold text-sky-300">3. PERCLOS Drowsiness Metric</p>
              <p className="font-mono text-[11px] text-slate-300 leading-relaxed">
                PERCLOS = (frames with p_eye &lt; 0.20 ∧ t_closed &gt; 420ms) / N_60s × 100%
              </p>
              <p className="text-slate-400 leading-relaxed">
                Tracks the percentage of samples with eyelids &gt;80% closed while excluding brief normal blinks (≤ 420ms). Values ≥ 12% flag drowsiness risk.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Pure Web Platform Architecture Diagram */}
      <section className="glass-card rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">
          Privacy-First Web Platform Architecture
        </h3>
        <pre className="p-4 bg-[#0B0F17]/90 border border-slate-700/40 rounded-lg text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
          {ARCHITECTURE_DIAGRAM}
        </pre>
        <p className="text-xs text-slate-400 leading-relaxed">
          PulseRoom runs as a dedicated React + Vite + Express web platform engineered for students, researchers, and desk workers. Video analysis executes locally in browser memory, and the Express backend validates that only scalar telemetry fields reach the Gemini API (<code className="font-mono text-slate-200">store: false</code>).
        </p>
      </section>
    </div>
  );
}
