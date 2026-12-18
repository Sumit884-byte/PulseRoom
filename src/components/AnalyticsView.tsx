import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { formatAlertLabel } from "../core/telemetry/TelemetryEngine";
import type { CompletedBreakRecord, SessionSample } from "../core/telemetry/types";

interface AnalyticsViewProps {
  samples: SessionSample[];
  healthySecondsTotal: number;
  completedBreaks: CompletedBreakRecord[];
  alertsPrevented: number;
  onClearHistory: () => void;
}

export function AnalyticsView({
  samples,
  healthySecondsTotal,
  completedBreaks,
  alertsPrevented,
  onClearHistory,
}: AnalyticsViewProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const stats = useMemo(() => {
    if (samples.length === 0) {
      return {
        avgPosture: 0,
        avgBpm: 0,
        peakPerclos: 0,
        healthyPct: 0,
      };
    }
    const sumPosture = samples.reduce((a, s) => a + s.postureScore, 0);
    const sumBpm = samples.reduce((a, s) => a + s.blinksPerMin, 0);
    const peakPerclos = Math.max(...samples.map((s) => s.perclosPct));
    const healthyCount = samples.filter(
      (s) => s.postureScore >= 65 && s.blinksPerMin >= 10
    ).length;
    return {
      avgPosture: Math.round(sumPosture / samples.length),
      avgBpm: Number((sumBpm / samples.length).toFixed(1)),
      peakPerclos: Number(peakPerclos.toFixed(1)),
      healthyPct: Math.round((healthyCount / samples.length) * 100),
    };
  }, [samples]);

  // Chart dimensions
  const width = 940;
  const height = 310;
  const padL = 56;
  const padR = 56;
  const padT = 26;
  const padB = 40;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const points = useMemo(() => {
    if (samples.length === 0) return [];
    const denom = Math.max(1, samples.length - 1);
    return samples.map((s, i) => ({
      x: padL + (i / denom) * innerW,
      yPosture:
        padT + innerH - (Math.max(0, Math.min(100, s.postureScore)) / 100) * innerH,
      yBpm:
        padT + innerH - (Math.max(0, Math.min(30, s.blinksPerMin)) / 30) * innerH,
      sample: s,
    }));
  }, [samples, innerW, innerH]);

  const posturePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.yPosture.toFixed(1)}`)
    .join(" ");
  const bpmPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.yBpm.toFixed(1)}`)
    .join(" ");

  const postureArea =
    points.length > 1
      ? `${posturePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : "";
  const bpmArea =
    points.length > 1
      ? `${bpmPath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : "";

  const thresholdPostureY = padT + innerH - (65 / 100) * innerH;
  const thresholdBpmY = padT + innerH - (10 / 30) * innerH;
  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;

  return (
    <div className="space-y-6">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="glass-card rounded-xl p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Healthy Posture %
          </p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-emerald-400 mt-1.5">
            {stats.healthyPct}
            <span className="text-xs font-normal text-slate-500 ml-1">%</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {(healthySecondsTotal / 60).toFixed(1)} optimal min
          </p>
        </div>

        <div className="glass-card rounded-xl p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Avg Blink Rate
          </p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-cyan-300 mt-1.5">
            {stats.avgBpm.toFixed(1)}
            <span className="text-xs font-normal text-slate-500 ml-1">BPM</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Floor ≥ 10 BPM</p>
        </div>

        <div className="glass-card rounded-xl p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Strain Alerts Prevented
          </p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-emerald-300 mt-1.5">
            {alertsPrevented}
            <span className="text-xs font-normal text-slate-500 ml-1">resolved</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {completedBreaks.length} guided breaks done
          </p>
        </div>

        <div className="glass-card rounded-xl p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Avg Posture Score
          </p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-100 mt-1.5">
            {stats.avgPosture}
            <span className="text-xs font-normal text-slate-500 ml-1">/100</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Target ≥ 65</p>
        </div>

        <div className="glass-card rounded-xl p-4 col-span-2 lg:col-span-1">
          <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Peak PERCLOS
          </p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-100 mt-1.5">
            {stats.peakPerclos.toFixed(1)}
            <span className="text-xs font-normal text-slate-500 ml-1">%</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Alert ≥ 12.0%</p>
        </div>
      </div>

      {/* Dual-Axis Gradient Chart */}
      <section className="glass-card rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Posture Score &amp; Blink Rate Timeline
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Hover anywhere on the plot to inspect exact timestamps · Saved locally in browser storage
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono">
            <span className="inline-flex items-center gap-2 text-cyan-300">
              <span className="w-4 h-0.5 bg-cyan-400 inline-block" /> Posture (0–100)
            </span>
            <span className="inline-flex items-center gap-2 text-emerald-300">
              <span className="w-4 h-0.5 border-t-2 border-dashed border-emerald-400 inline-block" /> Blink Rate (BPM)
            </span>
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-slate-300 bg-[#0B0F17]/70 border border-slate-700/40 rounded-md hover:text-rose-300 hover:border-rose-500/40 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              Clear Data
            </button>
          </div>
        </div>

        {samples.length < 2 ? (
          <div className="h-[270px] flex flex-col items-center justify-center border border-dashed border-slate-700/50 rounded-lg text-center px-4">
            <p className="text-sm text-slate-300">Collecting session telemetry…</p>
            <p className="text-xs text-slate-500 mt-1">
              Keep Live Monitor running for a few seconds to render posture and blink-rate trends.
            </p>
          </div>
        ) : (
          <div className="relative w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-auto cursor-crosshair select-none min-w-[560px]"
              onMouseLeave={() => setHoverIdx(null)}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * width;
                const clamped = Math.max(padL, Math.min(width - padR, relX));
                const idx = Math.round(((clamped - padL) / innerW) * (points.length - 1));
                setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
              }}
            >
              <defs>
                <linearGradient id="postureAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.0" />
                </linearGradient>
                <linearGradient id="bpmAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Axis Titles */}
              <text
                x={14}
                y={height / 2}
                textAnchor="middle"
                transform={`rotate(-90 14 ${height / 2})`}
                className="fill-cyan-400/80 font-mono text-[10px]"
              >
                Posture Score (0–100)
              </text>
              <text
                x={width - 12}
                y={height / 2}
                textAnchor="middle"
                transform={`rotate(90 ${width - 12} ${height / 2})`}
                className="fill-emerald-400/80 font-mono text-[10px]"
              >
                Blink Rate (BPM)
              </text>

              {/* Gridlines & Left Axis */}
              {[0, 25, 50, 75, 100].map((v) => {
                const y = padT + innerH - (v / 100) * innerH;
                return (
                  <g key={v}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={width - padR}
                      y2={y}
                      stroke="rgba(148, 163, 184, 0.12)"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      {v}
                    </text>
                  </g>
                );
              })}

              {/* Right Axis (BPM 0..30) */}
              {[0, 10, 20, 30].map((bpm) => {
                const y = padT + innerH - (bpm / 30) * innerH;
                return (
                  <text
                    key={bpm}
                    x={width - padR + 8}
                    y={y + 4}
                    textAnchor="start"
                    className="fill-emerald-400/85 font-mono text-[10px]"
                  >
                    {bpm}
                  </text>
                );
              })}

              {/* Threshold Lines */}
              <line
                x1={padL}
                y1={thresholdPostureY}
                x2={width - padR}
                y2={thresholdPostureY}
                stroke="#F59E0B"
                strokeOpacity="0.45"
                strokeDasharray="4 5"
              />
              <text
                x={padL + 8}
                y={thresholdPostureY - 5}
                className="fill-amber-300/85 font-mono text-[9px]"
              >
                Posture Floor (65)
              </text>
              <line
                x1={padL}
                y1={thresholdBpmY}
                x2={width - padR}
                y2={thresholdBpmY}
                stroke="#10B981"
                strokeOpacity="0.35"
                strokeDasharray="2 5"
              />
              <text
                x={width - padR - 8}
                y={thresholdBpmY - 5}
                textAnchor="end"
                className="fill-emerald-300/80 font-mono text-[9px]"
              >
                Blink Floor (10 BPM)
              </text>

              {/* Smooth Area Fills & Lines */}
              <path d={bpmArea} fill="url(#bpmAreaGrad)" />
              <path d={postureArea} fill="url(#postureAreaGrad)" />
              <path
                d={posturePath}
                fill="none"
                stroke="#22D3EE"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path
                d={bpmPath}
                fill="none"
                stroke="#10B981"
                strokeWidth="1.9"
                strokeDasharray="5 4"
                strokeLinejoin="round"
              />

              {/* X-Axis Labels */}
              <text
                x={padL}
                y={height - 12}
                className="fill-slate-400 font-mono text-[10px]"
              >
                {samples[0].elapsedSec}s
              </text>
              <text
                x={width / 2}
                y={height - 12}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[10px]"
              >
                Elapsed Session Time (seconds)
              </text>
              <text
                x={width - padR}
                y={height - 12}
                textAnchor="end"
                className="fill-slate-400 font-mono text-[10px]"
              >
                {samples[samples.length - 1].elapsedSec}s
              </text>

              {/* Interactive Crosshair Tooltip */}
              {activePoint && (
                <g>
                  <line
                    x1={activePoint.x}
                    y1={padT}
                    x2={activePoint.x}
                    y2={padT + innerH}
                    stroke="#94A3B8"
                    strokeOpacity="0.5"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                  <circle
                    cx={activePoint.x}
                    cy={activePoint.yPosture}
                    r="4.5"
                    fill="#22D3EE"
                    stroke="#0B0F17"
                    strokeWidth="2"
                  />
                  <circle
                    cx={activePoint.x}
                    cy={activePoint.yBpm}
                    r="4.5"
                    fill="#10B981"
                    stroke="#0B0F17"
                    strokeWidth="2"
                  />
                </g>
              )}
            </svg>

            {activePoint && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2.5 bg-[#0B0F17]/90 border border-slate-700/45 rounded-lg text-xs font-mono tabular-nums text-slate-300">
                <span className="text-slate-400">t = {activePoint.sample.elapsedSec}s</span>
                <span className="text-cyan-300">
                  Posture: {activePoint.sample.postureScore}
                </span>
                <span className="text-emerald-300">
                  Blink: {activePoint.sample.blinksPerMin.toFixed(1)} BPM
                </span>
                <span>Pitch: {activePoint.sample.headPitchDeg.toFixed(1)}°</span>
                <span>Roll: {activePoint.sample.headRollDeg.toFixed(1)}°</span>
                <span>PERCLOS: {activePoint.sample.perclosPct.toFixed(1)}%</span>
                <span className="text-slate-400">
                  {formatAlertLabel(activePoint.sample.strainAlert)}
                </span>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
