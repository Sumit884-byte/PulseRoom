import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ShieldCheck } from "lucide-react";
import { LiveMonitorView } from "./components/LiveMonitorView";
import { CoachView } from "./components/CoachView";
import { AnalyticsView } from "./components/AnalyticsView";
import { StemTestsView } from "./components/StemTestsView";
import {
  DEFAULT_BASELINE,
  TELEMETRY_THRESHOLDS,
  TelemetryEngine,
  computeBaselineFromFrames,
} from "./core/telemetry/TelemetryEngine";
import { SimulatedSensor } from "./core/telemetry/SimulatedSensor";
import {
  buildOfflineGuidePlan,
  requestMicroBreakPlan,
} from "./core/coach/coachClient";
import {
  clearLocalState,
  loadLocalState,
  saveLocalState,
} from "./core/coach/sessionStore";
import type {
  CompletedBreakRecord,
  FaceLandmarkFrame,
  MicroBreakPlan,
  SensorMode,
  SensorScenario,
  SessionSample,
  TelemetrySnapshot,
} from "./core/telemetry/types";

type ActiveTab = "monitor" | "coach" | "analytics" | "stem";

const INITIAL_SNAPSHOT: TelemetrySnapshot = {
  timestampMs: Date.now(),
  postureScore: 96,
  headPitchDeg: 0.8,
  headRollDeg: 0.3,
  headYawDeg: 0,
  verticalDriftPct: 0.4,
  blinksPerMin: 16.0,
  totalBlinks: 0,
  perclosPct: 0,
  tiltDurationSec: 0,
  lowPostureDurationSec: 0,
  eyeOpenProb: 0.92,
  eyesClosed: false,
  faceDetected: true,
  strainAlert: "NONE",
  activeAlerts: [],
};

export default function App() {
  const persisted = useMemo(() => loadLocalState(), []);

  const [activeTab, setActiveTab] = useState<ActiveTab>("monitor");
  const [sensorMode, setSensorMode] = useState<SensorMode>("simulated");
  const [scenario, setScenario] = useState<SensorScenario>("balanced");
  const [showOverlay, setShowOverlay] = useState(true);

  const [snapshot, setSnapshot] = useState<TelemetrySnapshot>(INITIAL_SNAPSHOT);
  const [baseline, setBaseline] = useState(persisted.baseline ?? DEFAULT_BASELINE);
  const [samples, setSamples] = useState<SessionSample[]>(persisted.lastSessionSamples);
  const [healthySecondsTotal, setHealthySecondsTotal] = useState(
    persisted.healthySecondsTotal
  );
  const [completedBreaks, setCompletedBreaks] = useState<CompletedBreakRecord[]>(
    persisted.completedBreaks
  );
  const [alertsPrevented, setAlertsPrevented] = useState(
    () => persisted.completedBreaks.length
  );

  // 3-second calibration countdown state
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationRemainingSec, setCalibrationRemainingSec] = useState(0);
  const calibrationBufferRef = useRef<FaceLandmarkFrame[]>([]);
  const calibrationEndMsRef = useRef<number>(0);

  // AI Micro-Break Coach state
  const [plan, setPlan] = useState<MicroBreakPlan | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const engineRef = useRef<TelemetryEngine>(new TelemetryEngine(persisted.baseline));
  const simRef = useRef<SimulatedSensor>(new SimulatedSensor("balanced", Date.now()));
  const sessionStartMsRef = useRef<number>(Date.now());
  const lastSampledAtMsRef = useRef<number>(0);
  const hadActiveAlertRef = useRef<boolean>(false);

  const ingestFrame = useCallback((frame: FaceLandmarkFrame) => {
    const now = frame.timestampMs;

    if (calibrationEndMsRef.current > 0) {
      calibrationBufferRef.current.push(frame);
      const remaining = (calibrationEndMsRef.current - now) / 1000;
      if (remaining <= 0) {
        const nextBaseline = computeBaselineFromFrames(
          calibrationBufferRef.current,
          now
        );
        engineRef.current.setBaseline(nextBaseline);
        setBaseline(nextBaseline);
        setCalibrating(false);
        setCalibrationRemainingSec(0);
        calibrationEndMsRef.current = 0;
        calibrationBufferRef.current = [];
      } else {
        setCalibrationRemainingSec(remaining);
      }
    }

    const nextSnap = engineRef.current.processFrame(frame);
    setSnapshot(nextSnap);

    // Count when a strain alert resolves back to healthy alignment
    const hasAlert = nextSnap.activeAlerts.length > 0;
    if (hadActiveAlertRef.current && !hasAlert) {
      setAlertsPrevented((prev) => prev + 1);
    }
    hadActiveAlertRef.current = hasAlert;

    // 1Hz time-series sampling for Session Analytics
    if (now - lastSampledAtMsRef.current >= 1000) {
      const dtSec =
        lastSampledAtMsRef.current === 0 ? 1 : (now - lastSampledAtMsRef.current) / 1000;
      lastSampledAtMsRef.current = now;

      if (
        nextSnap.faceDetected &&
        nextSnap.postureScore >= TELEMETRY_THRESHOLDS.LOW_POSTURE_SCORE &&
        nextSnap.blinksPerMin >= TELEMETRY_THRESHOLDS.LOW_BLINK_BPM
      ) {
        setHealthySecondsTotal((prev) => prev + Math.min(2, dtSec));
      }

      const elapsedSec = Math.round((now - sessionStartMsRef.current) / 1000);
      setSamples((prev) => [
        ...prev.slice(-179),
        {
          timestampMs: now,
          elapsedSec,
          postureScore: nextSnap.postureScore,
          blinksPerMin: nextSnap.blinksPerMin,
          headPitchDeg: nextSnap.headPitchDeg,
          headRollDeg: nextSnap.headRollDeg,
          perclosPct: nextSnap.perclosPct,
          strainAlert: nextSnap.strainAlert,
        },
      ]);
    }
  }, []);

  // Simulated sensor loop (10Hz) for crisp HUD motion & blink hysteresis
  useEffect(() => {
    if (sensorMode !== "simulated") return;
    const id = window.setInterval(() => {
      const frame = simRef.current.nextFrame(Date.now());
      ingestFrame(frame);
    }, 100);
    return () => window.clearInterval(id);
  }, [sensorMode, ingestFrame]);

  // Persist local session state
  useEffect(() => {
    const id = window.setTimeout(() => {
      saveLocalState({
        baseline,
        healthySecondsTotal,
        completedBreaks,
        lastSessionSamples: samples,
      });
    }, 600);
    return () => window.clearTimeout(id);
  }, [baseline, healthySecondsTotal, completedBreaks, samples]);

  const handleScenarioChange = (next: SensorScenario) => {
    setScenario(next);
    simRef.current.setScenario(next, Date.now());
  };

  const handleStartCalibration = () => {
    setActiveTab("monitor");
    calibrationBufferRef.current = [];
    calibrationEndMsRef.current = Date.now() + 3000;
    setCalibrating(true);
    setCalibrationRemainingSec(3);
  };

  const handleResetSession = () => {
    engineRef.current.reset();
    sessionStartMsRef.current = Date.now();
    lastSampledAtMsRef.current = 0;
    hadActiveAlertRef.current = false;
    setSamples([]);
    setSnapshot(INITIAL_SNAPSHOT);
  };

  const handleGenerateMicroBreak = async () => {
    setActiveTab("coach");
    setCoachLoading(true);
    setCoachError(null);
    try {
      const nextPlan = await requestMicroBreakPlan(snapshot);
      setPlan(nextPlan);
    } catch (err) {
      setCoachError(
        err instanceof Error
          ? err.message
          : "Unable to generate AI micro-break right now."
      );
    } finally {
      setCoachLoading(false);
    }
  };

  const handleUseOfflineGuide = () => {
    setCoachError(null);
    setPlan(buildOfflineGuidePlan(snapshot));
  };

  const handleCompleteBreak = useCallback(
    (finishedPlan: MicroBreakPlan) => {
      const record: CompletedBreakRecord = {
        id: finishedPlan.id,
        completedAtMs: Date.now(),
        stretchTitle: finishedPlan.stretchTitle,
        triggerAlert: snapshot.strainAlert,
        source: finishedPlan.source,
        durationSec: finishedPlan.steps.reduce((acc, s) => acc + s.durationSec, 0),
      };
      setCompletedBreaks((prev) => {
        if (prev.some((b) => b.id === record.id)) return prev;
        setAlertsPrevented((count) => count + 1);
        return [record, ...prev].slice(0, 40);
      });
    },
    [snapshot.strainAlert]
  );

  const handleClearHistory = () => {
    clearLocalState();
    setSamples([]);
    setHealthySecondsTotal(0);
    setCompletedBreaks([]);
    setAlertsPrevented(0);
    sessionStartMsRef.current = Date.now();
    lastSampledAtMsRef.current = 0;
  };

  const coachTriggerReady =
    snapshot.activeAlerts.length > 0 ||
    snapshot.lowPostureDurationSec >= TELEMETRY_THRESHOLDS.LOW_POSTURE_SUSTAIN_SEC ||
    snapshot.tiltDurationSec >= TELEMETRY_THRESHOLDS.TILT_SUSTAIN_SEC ||
    snapshot.perclosPct >= TELEMETRY_THRESHOLDS.PERCLOS_ALERT_PCT;

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: "monitor", label: "Live Monitor" },
    { id: "coach", label: "AI Coach" },
    { id: "analytics", label: "Session Analytics" },
    { id: "stem", label: "STEM & Tests" },
  ];

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#E8EEF7] flex flex-col">
      {/* Compact Top Status Bar */}
      <header className="sticky top-0 z-30 bg-[#0B0F17]/92 backdrop-blur-md border-b border-slate-700/35">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Logo + Live Privacy Pill */}
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab("monitor")}
              className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <span className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center">
                <Activity className="w-4 h-4 text-emerald-400" />
              </span>
              PulseRoom
            </button>

            <span className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-mono text-emerald-300 whitespace-nowrap shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              100% On-Device Vision • Zero Frames Uploaded
            </span>
          </div>

          {/* Right Quick Actions: 3s Calibrate + Simulated/Webcam Toggle */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleStartCalibration}
              disabled={calibrating}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-cyan-400 text-slate-950 hover:bg-cyan-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {calibrating
                ? `Calibrating ${Math.ceil(calibrationRemainingSec)}s`
                : "3s Calibrate"}
            </button>

            <div
              role="group"
              aria-label="Sensor Mode"
              className="flex items-center p-0.5 rounded-lg bg-[#131B29] border border-slate-700/45 shrink-0"
            >
              <button
                type="button"
                onClick={() => setSensorMode("simulated")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sensorMode === "simulated"
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Simulated
              </button>
              <button
                type="button"
                onClick={() => setSensorMode("camera")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sensorMode === "camera"
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Webcam
              </button>
            </div>
          </div>
        </div>

        {/* Clean Primary Navigation Strip */}
        <div className="border-t border-slate-800/70 bg-[#0D131F]/80">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-4 overflow-x-auto">
            <nav className="flex items-center gap-6">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`py-2.5 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                      active
                        ? "border-emerald-400 text-white"
                        : "border-transparent text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <span className="xl:hidden inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300/90 whitespace-nowrap shrink-0 py-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              On-Device Only
            </span>
          </div>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 py-6">
        {activeTab === "monitor" && (
          <LiveMonitorView
            snapshot={snapshot}
            sensorMode={sensorMode}
            scenario={scenario}
            showOverlay={showOverlay}
            calibrating={calibrating}
            calibrationRemainingSec={calibrationRemainingSec}
            baseline={baseline}
            coachTriggerReady={coachTriggerReady}
            healthyMinutes={healthySecondsTotal / 60}
            onSensorModeChange={setSensorMode}
            onScenarioChange={handleScenarioChange}
            onToggleOverlay={() => setShowOverlay((v) => !v)}
            onStartCalibration={handleStartCalibration}
            onResetSession={handleResetSession}
            onCameraFrame={ingestFrame}
            onOpenCoachBreak={handleGenerateMicroBreak}
          />
        )}

        {activeTab === "coach" && (
          <CoachView
            snapshot={snapshot}
            plan={plan}
            loading={coachLoading}
            error={coachError}
            completedBreaks={completedBreaks}
            onGenerateGeminiBreak={handleGenerateMicroBreak}
            onUseOfflineGuide={handleUseOfflineGuide}
            onCompleteBreak={handleCompleteBreak}
          />
        )}

        {activeTab === "analytics" && (
          <AnalyticsView
            samples={samples}
            healthySecondsTotal={healthySecondsTotal}
            completedBreaks={completedBreaks}
            alertsPrevented={alertsPrevented}
            onClearHistory={handleClearHistory}
          />
        )}

        {activeTab === "stem" && <StemTestsView />}
      </main>

      <footer className="border-t border-slate-800/80 py-4 px-4 sm:px-6">
        <div className="max-w-[1320px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>PulseRoom · Privacy-first biomechanical &amp; ocular-fatigue web platform</span>
          <span>STEM For Tomorrow · Biology &amp; Healthcare + CS &amp; AI</span>
        </div>
      </footer>
    </div>
  );
}
