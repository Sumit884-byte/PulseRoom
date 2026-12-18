import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BreathingOrb } from "./BreathingOrb";
import { buildTelemetrySummary } from "../core/coach/coachClient";
import { formatAlertLabel } from "../core/telemetry/TelemetryEngine";
import type {
  CompletedBreakRecord,
  MicroBreakPlan,
  TelemetrySnapshot,
} from "../core/telemetry/types";

interface CoachViewProps {
  snapshot: TelemetrySnapshot;
  plan: MicroBreakPlan | null;
  loading: boolean;
  error: string | null;
  completedBreaks: CompletedBreakRecord[];
  onGenerateGeminiBreak: () => void;
  onUseOfflineGuide: () => void;
  onCompleteBreak: (plan: MicroBreakPlan) => void;
}

function playStepChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(528, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore audio context blocks
  }
}

export function CoachView({
  snapshot,
  plan,
  loading,
  error,
  completedBreaks,
  onGenerateGeminiBreak,
  onUseOfflineGuide,
  onCompleteBreak,
}: CoachViewProps) {
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [showPayload, setShowPayload] = useState(false);
  const [recordedPlanId, setRecordedPlanId] = useState<string | null>(null);
  const lastStepIdxRef = useRef<number>(0);

  const totalSec = useMemo(() => {
    if (!plan || plan.steps.length === 0) return 60;
    return plan.steps.reduce((acc, s) => acc + s.durationSec, 0);
  }, [plan]);

  // Reset timer when a new plan arrives
  useEffect(() => {
    setRunning(false);
    setElapsedSec(0);
    lastStepIdxRef.current = 0;
  }, [plan?.id]);

  // Compute active step index and remaining time inside the current step
  const stepBounds = useMemo(() => {
    const steps = plan?.steps ?? [];
    let cursor = 0;
    return steps.map((step) => {
      const start = cursor;
      cursor += step.durationSec;
      return { start, end: cursor, step };
    });
  }, [plan]);

  const activeStepIdx = useMemo(() => {
    if (stepBounds.length === 0) return 0;
    const found = stepBounds.findIndex((b) => elapsedSec < b.end);
    return found === -1 ? stepBounds.length - 1 : found;
  }, [stepBounds, elapsedSec]);

  // Smooth countdown timer
  useEffect(() => {
    if (!running || !plan) return;
    let lastTs = performance.now();
    const interval = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setElapsedSec((prev) => {
        const next = Math.min(totalSec, prev + dt);
        if (next >= totalSec) {
          setRunning(false);
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [running, plan, totalSec]);

  // Trigger optional gentle chime when advancing steps or finishing
  useEffect(() => {
    if (!plan) return;
    if (activeStepIdx !== lastStepIdxRef.current) {
      lastStepIdxRef.current = activeStepIdx;
      if (chimeEnabled && running) playStepChime();
    }
    if (elapsedSec >= totalSec && recordedPlanId !== plan.id) {
      setRecordedPlanId(plan.id);
      if (chimeEnabled) playStepChime();
      onCompleteBreak(plan);
    }
  }, [activeStepIdx, elapsedSec, totalSec, plan, chimeEnabled, running, recordedPlanId, onCompleteBreak]);

  const livePayload = buildTelemetrySummary(snapshot);
  const completed = Boolean(plan && elapsedSec >= totalSec);

  const handleSkipStep = () => {
    if (!stepBounds.length) return;
    const nextIdx = activeStepIdx + 1;
    if (nextIdx < stepBounds.length) {
      setElapsedSec(stepBounds[nextIdx].start);
    } else {
      setElapsedSec(totalSec);
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Breathing Orb Stage */}
        <section className="lg:col-span-5 glass-card rounded-xl p-6 flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Guided Breathing Orb</h2>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                Inhale (4s) · Hold (4s) · Exhale (6s)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setChimeEnabled((v) => !v)}
              aria-label={chimeEnabled ? "Mute step chime" : "Enable step chime"}
              className="p-2 rounded-md border border-[#1E293B] bg-[#090D16] text-slate-300 hover:border-slate-600 transition-colors"
            >
              {chimeEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
            </button>
          </div>

          <BreathingOrb active={running} elapsedSec={elapsedSec} totalSec={totalSec} />

          {/* Current active step cue under orb */}
          <div className="w-full mt-4 text-center min-h-[44px]">
            {plan && stepBounds[activeStepIdx] ? (
              <>
                <p className="text-xs font-mono text-cyan-400">
                  Step {activeStepIdx + 1} of {plan.steps.length}
                </p>
                <p className="text-sm font-medium text-slate-100 mt-0.5">
                  {completed ? "Micro-break complete" : stepBounds[activeStepIdx].step.breathCue}
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-400">
                Generate a 60-second plan tailored to your live telemetry snapshot.
              </p>
            )}
          </div>

          {/* Timer Controls */}
          <div className="w-full grid grid-cols-3 gap-2 mt-5 pt-4 border-t border-[#1E293B]">
            <button
              type="button"
              disabled={!plan}
              onClick={() => {
                if (completed) {
                  setElapsedSec(0);
                  setRunning(true);
                } else {
                  setRunning((r) => !r);
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {running ? "Pause" : completed ? "Restart" : "Start"}
            </button>
            <button
              type="button"
              disabled={!plan || completed}
              onClick={handleSkipStep}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#090D16] border border-[#1E293B] text-slate-200 rounded-md hover:border-slate-600 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <SkipForward className="w-3.5 h-3.5" />
              Next Step
            </button>
            <button
              type="button"
              disabled={!plan}
              onClick={() => {
                setRunning(false);
                setElapsedSec(0);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#090D16] border border-[#1E293B] text-slate-200 rounded-md hover:border-slate-600 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </section>

        {/* Right: AI Diagnosis, Structured Steps, and Privacy Payload Inspector */}
        <section className="lg:col-span-7 space-y-5">
          {/* Action header */}
          <div className="glass-card rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  AI Ergonomics Coach
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Live Snapshot: Score {snapshot.postureScore} · {snapshot.blinksPerMin.toFixed(1)} BPM · {formatAlertLabel(snapshot.strainAlert)}
                </p>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={onGenerateGeminiBreak}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {loading ? "Generating…" : "Generate 60s Micro-Break"}
              </button>
            </div>

            {error && (
              <div className="p-4 bg-[#1B1317] border border-rose-500/40 rounded-md space-y-3">
                <p className="text-xs text-rose-200 leading-relaxed">{error}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onUseOfflineGuide}
                    className="px-3 py-1.5 text-xs font-medium bg-[#0E131D] border border-slate-600 text-slate-100 rounded hover:border-cyan-400 transition-colors whitespace-nowrap"
                  >
                    Use Offline Guide
                  </button>
                  <button
                    type="button"
                    onClick={onGenerateGeminiBreak}
                    className="px-3 py-1.5 text-xs font-medium text-rose-200 hover:text-white transition-colors whitespace-nowrap"
                  >
                    Retry AI Coach
                  </button>
                </div>
              </div>
            )}

            {/* Plan Display */}
            {plan ? (
              <div className="space-y-4 pt-2 border-t border-[#1E293B]">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                    <span className={plan.source === "gemini" ? "text-cyan-400" : "text-amber-400"}>
                      {plan.source === "gemini"
                        ? `Gemini (${plan.model ?? "live"})`
                        : "Offline Ergonomic Guide"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{totalSec}s total</span>
                    {completed && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <Check className="w-3 h-3" /> Logged
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-lg font-semibold text-slate-100 text-balance">
                    {plan.stretchTitle}
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {plan.diagnosis}
                  </p>
                </div>

                {/* 3 Timed Step Rows */}
                <div className="space-y-2.5">
                  {stepBounds.map(({ start, end, step }, idx) => {
                    const isCurrent = idx === activeStepIdx && !completed;
                    const isDone = elapsedSec >= end;
                    return (
                      <button
                        key={`${plan.id}-step-${idx}`}
                        type="button"
                        onClick={() => setElapsedSec(start)}
                        className={`w-full text-left p-4 rounded-lg border transition-all ${
                          isCurrent
                            ? "bg-emerald-500/12 border-emerald-400/60 shadow-[0_0_24px_-12px_rgba(16,185,129,0.5)]"
                            : isDone
                              ? "bg-[#0B0F17]/60 border-emerald-500/25 opacity-75"
                              : "bg-[#0B0F17]/55 border-slate-700/40 hover:border-slate-600"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono text-slate-500 tabular-nums">
                                0{idx + 1}
                              </span>
                              <span className="text-sm font-medium text-slate-100">
                                {step.title}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 leading-relaxed">
                              {step.instruction}
                            </p>
                            <p className="text-[11px] font-mono text-cyan-400/90 pt-0.5">
                              {step.breathCue}
                            </p>
                          </div>
                          <span className="text-xs font-mono tabular-nums text-slate-300 shrink-0">
                            {isDone ? "Done" : `${step.durationSec}s`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              !loading && (
                <div className="py-6 border-t border-[#1E293B] text-center space-y-2">
                  <p className="text-sm text-slate-300">No active break plan yet.</p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Click Generate 60s Micro-Break to synthesize a targeted neck, shoulder, or eye-reset routine from your current telemetry snapshot.
                  </p>
                  <button
                    type="button"
                    onClick={onUseOfflineGuide}
                    className="mt-2 px-3 py-1.5 text-xs text-slate-400 hover:text-cyan-300 transition-colors"
                  >
                    Or load the offline ergonomic guide immediately
                  </button>
                </div>
              )
            )}
          </div>

          {/* Transparent Privacy Payload Proof */}
          <div className="glass-card rounded-xl">
            <button
              type="button"
              onClick={() => setShowPayload((v) => !v)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Zero-Image Outbound Telemetry Payload
              </div>
              {showPayload ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {showPayload && (
              <div className="px-5 pb-4 border-t border-[#1E293B] pt-3">
                <p className="text-[11px] text-slate-400 mb-2">
                  Only these scalar values are transmitted when requesting AI coaching. Camera frames never leave your device, and server storage is disabled (<code className="font-mono text-slate-300">store: false</code>).
                </p>
                <pre className="p-3 bg-[#07090E] border border-[#1E293B] rounded text-[11px] font-mono text-cyan-200 overflow-x-auto tabular-nums">
                  {JSON.stringify(plan?.telemetryEcho ?? livePayload, null, 2)}
                </pre>
              </div>
            )}
          </div>

          {/* Completed Break History */}
          {completedBreaks.length > 0 && (
            <div className="bg-[#0E131D] border border-[#1E293B] rounded-lg p-5 space-y-3">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
                Recent Completed Breaks
              </h3>
              <div className="divide-y divide-[#1E293B]">
                {completedBreaks.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <p className="text-slate-200 font-medium">{item.stretchTitle}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {formatAlertLabel(item.triggerAlert)} · {item.source === "gemini" ? "Gemini" : "Offline"}
                      </p>
                    </div>
                    <span className="font-mono text-slate-400 tabular-nums shrink-0">
                      {item.durationSec}s
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
