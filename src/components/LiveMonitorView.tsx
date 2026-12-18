import { Layers, RotateCcw, SlidersHorizontal, Sparkles } from "lucide-react";
import { SensorViewport } from "./SensorViewport";
import {
  TELEMETRY_THRESHOLDS,
  formatAlertLabel,
} from "../core/telemetry/TelemetryEngine";
import { SCENARIO_META } from "../core/telemetry/SimulatedSensor";
import type {
  FaceLandmarkFrame,
  PostureBaseline,
  SensorScenario,
  SensorMode,
  TelemetrySnapshot,
} from "../core/telemetry/types";

interface LiveMonitorViewProps {
  snapshot: TelemetrySnapshot;
  sensorMode: SensorMode;
  scenario: SensorScenario;
  showOverlay: boolean;
  calibrating: boolean;
  calibrationRemainingSec: number;
  baseline: PostureBaseline;
  coachTriggerReady: boolean;
  healthyMinutes: number;
  onScenarioChange: (scenario: SensorScenario) => void;
  onSensorModeChange: (mode: SensorMode) => void;
  onToggleOverlay: () => void;
  onStartCalibration: () => void;
  onResetSession: () => void;
  onCameraFrame: (frame: FaceLandmarkFrame) => void;
  onOpenCoachBreak: () => void;
}

type SignalState = "optimal" | "drift" | "alert";

function toneFor(state: SignalState) {
  if (state === "alert") {
    return {
      label: "Strain Alert",
      stroke: "#F43F5E",
      glow: "rgba(244, 63, 94, 0.25)",
      text: "text-rose-300",
      badge: "bg-rose-500/15 border-rose-500/35 text-rose-300",
    };
  }
  if (state === "drift") {
    return {
      label: "Mild Drift",
      stroke: "#F59E0B",
      glow: "rgba(245, 158, 11, 0.24)",
      text: "text-amber-300",
      badge: "bg-amber-500/15 border-amber-500/35 text-amber-300",
    };
  }
  return {
    label: "Optimal",
    stroke: "#10B981",
    glow: "rgba(16, 185, 129, 0.24)",
    text: "text-emerald-300",
    badge: "bg-emerald-500/15 border-emerald-500/35 text-emerald-300",
  };
}

interface CircularGaugeProps {
  title: string;
  valueText: string;
  unitText: string;
  fraction: number;
  state: SignalState;
  subtitle: string;
  detail: string;
}

function CircularGauge({
  title,
  valueText,
  unitText,
  fraction,
  state,
  subtitle,
  detail,
}: CircularGaugeProps) {
  const tone = toneFor(state);
  const r = 48;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, fraction));
  const offset = c * (1 - clamped);

  return (
    <div className="glass-card rounded-xl p-5 flex items-center gap-5">
      <div className="relative w-[108px] h-[108px] shrink-0">
        <svg viewBox="0 0 120 120" className="w-full h-full">
          <defs>
            <filter id={`glow-${title.replace(/\s+/g, "")}`} x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="3.5" floodColor={tone.stroke} floodOpacity="0.45" />
            </filter>
          </defs>
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="9"
          />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke={tone.stroke}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            transform="rotate(-90 60 60)"
            className="gauge-ring"
            filter={`url(#glow-${title.replace(/\s+/g, "")})`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-mono font-semibold tabular-nums text-white leading-none">
            {valueText}
          </span>
          <span className="text-[10px] font-mono text-slate-400 mt-1 uppercase tracking-wider">
            {unitText}
          </span>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          <span
            className={`px-2 py-0.5 text-[10px] font-mono border rounded-full whitespace-nowrap ${tone.badge}`}
          >
            {tone.label}
          </span>
        </div>
        <p className="text-xs text-slate-300 font-mono tabular-nums">{subtitle}</p>
        <p className="text-[11px] text-slate-500 leading-snug">{detail}</p>
      </div>
    </div>
  );
}

export function LiveMonitorView({
  snapshot,
  sensorMode,
  scenario,
  showOverlay,
  calibrating,
  calibrationRemainingSec,
  baseline,
  coachTriggerReady,
  healthyMinutes,
  onScenarioChange,
  onSensorModeChange,
  onToggleOverlay,
  onStartCalibration,
  onResetSession,
  onCameraFrame,
  onOpenCoachBreak,
}: LiveMonitorViewProps) {
  const postureState: SignalState =
    snapshot.postureScore < 55 ||
    snapshot.lowPostureDurationSec >= TELEMETRY_THRESHOLDS.LOW_POSTURE_SUSTAIN_SEC
      ? "alert"
      : snapshot.postureScore < TELEMETRY_THRESHOLDS.LOW_POSTURE_SCORE + 10
        ? "drift"
        : "optimal";

  const blinkState: SignalState =
    snapshot.blinksPerMin < TELEMETRY_THRESHOLDS.LOW_BLINK_BPM
      ? "alert"
      : snapshot.blinksPerMin < 13
        ? "drift"
        : "optimal";

  const pitchState: SignalState =
    Math.abs(snapshot.headPitchDeg) > 12
      ? "alert"
      : Math.abs(snapshot.headPitchDeg) > 6
        ? "drift"
        : "optimal";

  const rollState: SignalState =
    snapshot.tiltDurationSec >= TELEMETRY_THRESHOLDS.TILT_SUSTAIN_SEC
      ? "alert"
      : Math.abs(snapshot.headRollDeg) > TELEMETRY_THRESHOLDS.TILT_ALERT_DEG
        ? "drift"
        : "optimal";

  const perclosState: SignalState =
    snapshot.perclosPct >= TELEMETRY_THRESHOLDS.PERCLOS_ALERT_PCT
      ? "alert"
      : snapshot.perclosPct >= 6
        ? "drift"
        : "optimal";

  return (
    <div className="space-y-6">
      {/* Contextual Strain Banner */}
      {coachTriggerReady && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35">
          <div className="space-y-0.5">
            <p className="text-xs font-mono text-rose-300">
              ▲ {formatAlertLabel(snapshot.strainAlert)}
            </p>
            <p className="text-sm text-slate-200">
              Launch a personalized 60-second AI reset using only your aggregated numeric telemetry.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCoachBreak}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-emerald-400 text-slate-950 rounded-lg hover:bg-emerald-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Generate 60s Micro-Break
          </button>
        </div>
      )}

      {/* Main Split Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Control Rail */}
        <aside className="lg:col-span-4 glass-card rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-700/40 pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-100">Session Scenarios</h2>
            </div>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {healthyMinutes.toFixed(1)}m optimal
            </span>
          </div>

          {sensorMode === "simulated" ? (
            <div className="space-y-2">
              {(Object.keys(SCENARIO_META) as SensorScenario[]).map((key) => {
                const item = SCENARIO_META[key];
                const active = scenario === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onScenarioChange(key)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors ${
                      active
                        ? "bg-emerald-500/12 border-emerald-400/50 text-slate-100"
                        : "bg-[#0B0F17]/65 border-slate-700/35 text-slate-400 hover:border-slate-600 hover:text-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium">{item.label}</span>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        ~{item.targetBpm} BPM
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      {item.summary}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="p-3.5 rounded-lg bg-[#0B0F17]/70 border border-slate-700/40 space-y-1.5 text-xs text-slate-300">
              <p className="font-medium text-emerald-300">Webcam Tracking Active</p>
              <p className="text-slate-400 leading-relaxed">
                Head centroid drift is estimated locally in your browser. Zero image bytes leave this device.
              </p>
            </div>
          )}

          {/* Quick Controls */}
          <div className="space-y-2.5 pt-2 border-t border-slate-700/40">
            <button
              type="button"
              onClick={onStartCalibration}
              disabled={calibrating}
              className="w-full px-4 py-2.5 text-xs font-medium bg-cyan-400 text-slate-950 rounded-lg hover:bg-cyan-300 disabled:opacity-60 transition-colors"
            >
              {calibrating
                ? `Calibrating… ${Math.ceil(calibrationRemainingSec)}s`
                : "Calibrate Baseline (3s)"}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleOverlay}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0B0F17]/70 border border-slate-700/40 text-slate-200 rounded-lg hover:border-slate-500 transition-colors whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-slate-400" />
                {showOverlay ? "Hide Overlay" : "Show Overlay"}
              </button>
              <button
                type="button"
                onClick={onResetSession}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0B0F17]/70 border border-slate-700/40 text-slate-200 rounded-lg hover:border-slate-500 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                Reset Window
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-700/40 text-[11px] font-mono text-slate-400 space-y-1.5">
            <div className="flex justify-between">
              <span>Baseline Pitch / Roll</span>
              <span className="tabular-nums text-slate-200">
                {baseline.baselinePitchDeg.toFixed(1)}° / {baseline.baselineRollDeg.toFixed(1)}°
              </span>
            </div>
            <div className="flex justify-between">
              <span>Calibration State</span>
              <span className="text-slate-200">
                {baseline.calibratedAtMs > 0 ? "Custom 3s Lock" : "Default Neutral"}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Session Blinks</span>
              <span className="tabular-nums text-slate-200">{snapshot.totalBlinks}</span>
            </div>
          </div>
        </aside>

        {/* Right HUD + Dual Circular Gauges */}
        <section className="lg:col-span-8 space-y-5">
          <SensorViewport
            mode={sensorMode}
            snapshot={snapshot}
            showOverlay={showOverlay}
            calibrating={calibrating}
            calibrationRemainingSec={calibrationRemainingSec}
            onCameraFrame={onCameraFrame}
            onSwitchToSimulated={() => onSensorModeChange("simulated")}
          />

          {/* Primary Animated Circular SVG Gauges */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <CircularGauge
              title="Posture Score"
              valueText={String(snapshot.postureScore)}
              unitText="/ 100"
              fraction={snapshot.postureScore / 100}
              state={postureState}
              subtitle={`Low posture: ${snapshot.lowPostureDurationSec.toFixed(0)}s / 20s`}
              detail="Target ≥ 65. Tracks pitch, roll, vertical slump, and forward-head proximity."
            />
            <CircularGauge
              title="Blink Rate"
              valueText={snapshot.blinksPerMin.toFixed(1)}
              unitText="BPM"
              fraction={snapshot.blinksPerMin / 22}
              state={blinkState}
              subtitle={`60s sliding window · Floor ${TELEMETRY_THRESHOLDS.LOW_BLINK_BPM} BPM`}
              detail="Hysteresis detector (< 0.25 closed → > 0.65 open) guards against eye strain."
            />
          </div>
        </section>
      </div>

      {/* Dedicated Live Telemetry Strip with Threshold Badges */}
      <section
        aria-label="Live Telemetry Strip"
        className="grid grid-cols-2 lg:grid-cols-4 gap-4"
      >
        {[
          {
            label: "Head Pitch",
            value: `${snapshot.headPitchDeg >= 0 ? "+" : ""}${snapshot.headPitchDeg.toFixed(1)}°`,
            threshold: "Neutral ≤ ±6°",
            state: pitchState,
          },
          {
            label: "Head Roll",
            value: `${snapshot.headRollDeg >= 0 ? "+" : ""}${snapshot.headRollDeg.toFixed(1)}°`,
            threshold: `Tilt >10°: ${snapshot.tiltDurationSec.toFixed(0)}s / 15s`,
            state: rollState,
          },
          {
            label: "Blinks / Min",
            value: `${snapshot.blinksPerMin.toFixed(1)} BPM`,
            threshold: "Healthy ≥ 10 BPM",
            state: blinkState,
          },
          {
            label: "PERCLOS (60s)",
            value: `${snapshot.perclosPct.toFixed(1)}%`,
            threshold: "Alert ≥ 12.0%",
            state: perclosState,
          },
        ].map((metric) => {
          const tone = toneFor(metric.state);
          return (
            <div
              key={metric.label}
              className="glass-card rounded-xl px-4 py-3.5 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  {metric.label}
                </span>
                <span
                  className={`px-2 py-0.5 text-[10px] font-mono border rounded-full whitespace-nowrap ${tone.badge}`}
                >
                  {tone.label}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-mono font-semibold tabular-nums text-white">
                  {metric.value}
                </span>
                <span className="text-[11px] font-mono text-slate-500 text-right tabular-nums">
                  {metric.threshold}
                </span>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
