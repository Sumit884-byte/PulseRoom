/**
 * Runnable unit test suite verifying PulseRoom's biomechanical and ocular telemetry math.
 * Tests execute synchronously against TelemetryEngine using deterministic synthetic sequences.
 */
import { TelemetryEngine, computePostureScore } from "./TelemetryEngine";
import type { FaceLandmarkFrame } from "./types";

export interface TelemetryTestResult {
  id: string;
  suite: string;
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  durationMs: number;
}

function makeFrame(
  timestampMs: number,
  overrides: Partial<FaceLandmarkFrame> = {}
): FaceLandmarkFrame {
  return {
    timestampMs,
    headPitchDeg: 0,
    headRollDeg: 0,
    headYawDeg: 0,
    faceCenterY: 0.44,
    faceHeightRatio: 0.34,
    leftEyeOpenProb: 0.92,
    rightEyeOpenProb: 0.92,
    faceDetected: true,
    ...overrides,
  };
}

export function runTelemetryUnitTests(): TelemetryTestResult[] {
  const results: TelemetryTestResult[] = [];

  // Test 1: Blink hysteresis counts clean 0.92 -> 0.12 -> 0.88 transitions and ignores jitter
  {
    const start = performance.now();
    const engine = new TelemetryEngine();
    const seq = [
      // Blink 1 (200ms)
      { t: 0, p: 0.92 },
      { t: 100, p: 0.15 },
      { t: 220, p: 0.09 },
      { t: 320, p: 0.86 },
      // Jitter stays above 0.25 -> must NOT count
      { t: 600, p: 0.38 },
      { t: 700, p: 0.28 },
      { t: 800, p: 0.89 },
      // Blink 2 (180ms)
      { t: 1200, p: 0.18 },
      { t: 1380, p: 0.78 },
      // Incomplete reopen (0.52 < 0.65) -> still closed, must NOT count yet
      { t: 1800, p: 0.12 },
      { t: 1920, p: 0.52 },
      // Final reopen > 0.65 completes Blink 3
      { t: 2050, p: 0.84 },
    ];
    let last = engine.processFrame(makeFrame(seq[0].t, { leftEyeOpenProb: seq[0].p, rightEyeOpenProb: seq[0].p }));
    for (let i = 1; i < seq.length; i++) {
      last = engine.processFrame(
        makeFrame(seq[i].t, { leftEyeOpenProb: seq[i].p, rightEyeOpenProb: seq[i].p })
      );
    }
    const passed = last.totalBlinks === 3;
    results.push({
      id: "blink-hysteresis",
      suite: "OcularFatigueTest",
      name: "counts exact blinks with 0.25/0.65 hysteresis and rejects jitter",
      passed,
      expected: "3 blinks",
      actual: `${last.totalBlinks} blinks`,
      durationMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    });
  }

  // Test 2: Rolling 60s BPM flags Digital Eye Strain Risk when < 10 BPM
  {
    const start = performance.now();
    const engine = new TelemetryEngine();
    // Feed 60 seconds with only 6 blinks (1 every 10s)
    let snap = engine.processFrame(makeFrame(0));
    for (let s = 0; s <= 60; s += 1) {
      const baseMs = s * 1000;
      const shouldBlink = s > 0 && s % 10 === 0;
      if (shouldBlink) {
        engine.processFrame(makeFrame(baseMs, { leftEyeOpenProb: 0.1, rightEyeOpenProb: 0.1 }));
        snap = engine.processFrame(makeFrame(baseMs + 200, { leftEyeOpenProb: 0.9, rightEyeOpenProb: 0.9 }));
      } else {
        snap = engine.processFrame(makeFrame(baseMs + 500, { leftEyeOpenProb: 0.9, rightEyeOpenProb: 0.9 }));
      }
    }
    const passed = snap.blinksPerMin <= 6.5 && snap.activeAlerts.includes("LOW_BLINK_RATE");
    results.push({
      id: "bpm-window",
      suite: "OcularFatigueTest",
      name: "flags Digital Eye Strain Risk below 10 BPM on 60s window",
      passed,
      expected: "6.0 BPM · LOW_BLINK_RATE",
      actual: `${snap.blinksPerMin.toFixed(1)} BPM · ${snap.activeAlerts.includes("LOW_BLINK_RATE") ? "LOW_BLINK_RATE" : "NONE"}`,
      durationMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    });
  }

  // Test 3: Posture score drops monotonically with forward pitch and downward drift
  {
    const start = performance.now();
    const ideal = computePostureScore(0, 0, 0, 0);
    const mild = computePostureScore(7, 3, 4, 2);
    const slouch = computePostureScore(18, 9, 14, 10);
    const passed = ideal === 100 && mild > slouch && slouch < 65;
    results.push({
      id: "posture-score-math",
      suite: "PostureMathTest",
      name: "degrades posture score cleanly across neutral, mild, and slouch states",
      passed,
      expected: "100 > mild > slouch (< 65)",
      actual: `${ideal} > ${mild} > ${slouch}`,
      durationMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    });
  }

  // Test 4: Sustained head tilt > 10° for >= 15s triggers SUSTAINED_HEAD_TILT
  {
    const start = performance.now();
    const engine = new TelemetryEngine();
    let before = engine.processFrame(makeFrame(0, { headRollDeg: 13.5 }));
    for (let s = 1; s <= 14; s++) {
      before = engine.processFrame(makeFrame(s * 1000, { headRollDeg: 13.5 }));
    }
    const atThreshold = engine.processFrame(makeFrame(15_500, { headRollDeg: 13.5 }));
    const passed =
      !before.activeAlerts.includes("SUSTAINED_HEAD_TILT") &&
      atThreshold.activeAlerts.includes("SUSTAINED_HEAD_TILT");
    results.push({
      id: "sustained-tilt",
      suite: "PostureMathTest",
      name: "triggers sustained head tilt alert only after 15s beyond 10° roll",
      passed,
      expected: "14s: off · 15.5s: SUSTAINED_HEAD_TILT",
      actual: `14s: ${before.activeAlerts.includes("SUSTAINED_HEAD_TILT") ? "on" : "off"} · 15.5s: ${atThreshold.activeAlerts.includes("SUSTAINED_HEAD_TILT") ? "SUSTAINED_HEAD_TILT" : "off"}`,
      durationMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    });
  }

  // Test 5: PERCLOS excludes normal 200ms blinks and counts prolonged >80% closures
  {
    const start = performance.now();
    const normalEngine = new TelemetryEngine();
    for (let t = 0; t <= 10_000; t += 100) {
      const inBriefBlink = (t >= 2000 && t <= 2200) || (t >= 6000 && t <= 6200);
      normalEngine.processFrame(
        makeFrame(t, {
          leftEyeOpenProb: inBriefBlink ? 0.1 : 0.9,
          rightEyeOpenProb: inBriefBlink ? 0.1 : 0.9,
        })
      );
    }
    const normalSnap = normalEngine.processFrame(makeFrame(10_100));

    const drowsyEngine = new TelemetryEngine();
    for (let t = 0; t <= 10_000; t += 100) {
      const inLongClosure = (t >= 1000 && t <= 2600) || (t >= 6000 && t <= 7600);
      drowsyEngine.processFrame(
        makeFrame(t, {
          leftEyeOpenProb: inLongClosure ? 0.08 : 0.9,
          rightEyeOpenProb: inLongClosure ? 0.08 : 0.9,
        })
      );
    }
    const drowsySnap = drowsyEngine.processFrame(makeFrame(10_100));
    const passed = normalSnap.perclosPct === 0 && drowsySnap.perclosPct >= 15;
    results.push({
      id: "perclos-exclusion",
      suite: "PerclosTest",
      name: "excludes brief blinks from PERCLOS while capturing prolonged closures",
      passed,
      expected: "brief = 0.0% · prolonged >= 15.0%",
      actual: `brief = ${normalSnap.perclosPct.toFixed(1)}% · prolonged = ${drowsySnap.perclosPct.toFixed(1)}%`,
      durationMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    });
  }

  return results;
}
