/**
 * Pure biomechanical and ocular telemetry engine for PulseRoom.
 * Zero UI dependencies. Processes FaceLandmarkFrame streams strictly in-memory
 * and emits lightweight TelemetrySnapshot objects without retaining image data.
 */
import type {
  FaceLandmarkFrame,
  PostureBaseline,
  StrainAlert,
  TelemetrySnapshot,
} from "./types";

export const TELEMETRY_THRESHOLDS = {
  BLINK_CLOSE_PROB: 0.25,
  BLINK_OPEN_PROB: 0.65,
  PERCLOS_CLOSED_PROB: 0.2, // Eyes >80% closed
  NORMAL_BLINK_MAX_MS: 420, // Brief blinks excluded from PERCLOS drowsiness
  WINDOW_MS: 60_000,
  LOW_BLINK_BPM: 10,
  TILT_ALERT_DEG: 10,
  TILT_SUSTAIN_SEC: 15,
  LOW_POSTURE_SCORE: 65,
  LOW_POSTURE_SUSTAIN_SEC: 20,
  PERCLOS_ALERT_PCT: 12,
} as const;

export const DEFAULT_BASELINE: PostureBaseline = {
  calibratedAtMs: 0,
  baselinePitchDeg: 0,
  baselineRollDeg: 0,
  baselineCenterY: 0.44,
  baselineFaceHeightRatio: 0.34,
};

interface EyeWindowSample {
  timestampMs: number;
  isProlongedClosed: boolean;
  isBlinkClosed: boolean;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Compute composite posture score [0..100] from baseline-relative biomechanics.
 */
export function computePostureScore(
  pitchDeltaDeg: number,
  rollDeltaDeg: number,
  verticalDriftPct: number,
  forwardZoomPct: number
): number {
  const pitchPenalty = Math.max(0, Math.abs(pitchDeltaDeg) - 2.5) * 1.9;
  const rollPenalty = Math.max(0, Math.abs(rollDeltaDeg) - 2.0) * 2.1;
  // Positive vertical drift indicates head sinking/slouching downward in frame.
  const driftPenalty = Math.max(0, verticalDriftPct - 2.0) * 1.6;
  // Larger face height ratio indicates leaning too close to screen (forward-head).
  const proximityPenalty = Math.max(0, forwardZoomPct - 4.0) * 1.2;

  const raw = 100 - pitchPenalty - rollPenalty - driftPenalty - proximityPenalty;
  return Math.round(clamp(raw, 0, 100));
}

/**
 * Average baseline from a 3-second calibration sample buffer.
 */
export function computeBaselineFromFrames(
  frames: FaceLandmarkFrame[],
  nowMs: number
): PostureBaseline {
  const valid = frames.filter((f) => f.faceDetected);
  if (valid.length === 0) {
    return { ...DEFAULT_BASELINE, calibratedAtMs: nowMs };
  }
  const sum = valid.reduce(
    (acc, f) => ({
      pitch: acc.pitch + f.headPitchDeg,
      roll: acc.roll + f.headRollDeg,
      y: acc.y + f.faceCenterY,
      h: acc.h + f.faceHeightRatio,
    }),
    { pitch: 0, roll: 0, y: 0, h: 0 }
  );
  const n = valid.length;
  return {
    calibratedAtMs: nowMs,
    baselinePitchDeg: sum.pitch / n,
    baselineRollDeg: sum.roll / n,
    baselineCenterY: sum.y / n,
    baselineFaceHeightRatio: sum.h / n,
  };
}

export class TelemetryEngine {
  private baseline: PostureBaseline;
  private blinkTimestampsMs: number[] = [];
  private eyeSamples: EyeWindowSample[] = [];
  private totalBlinks = 0;

  private eyesClosed = false;
  private closedStartMs: number | null = null;
  private tiltStartMs: number | null = null;
  private lowPostureStartMs: number | null = null;
  private streamStartMs: number | null = null;

  constructor(baseline: PostureBaseline = DEFAULT_BASELINE) {
    this.baseline = { ...baseline };
  }

  setBaseline(baseline: PostureBaseline): void {
    this.baseline = { ...baseline };
    this.tiltStartMs = null;
    this.lowPostureStartMs = null;
  }

  getBaseline(): PostureBaseline {
    return { ...this.baseline };
  }

  reset(): void {
    this.blinkTimestampsMs = [];
    this.eyeSamples = [];
    this.totalBlinks = 0;
    this.eyesClosed = false;
    this.closedStartMs = null;
    this.tiltStartMs = null;
    this.lowPostureStartMs = null;
    this.streamStartMs = null;
  }

  processFrame(frame: FaceLandmarkFrame): TelemetrySnapshot {
    const t = frame.timestampMs;
    if (this.streamStartMs === null) {
      this.streamStartMs = t;
    }

    const cutoff = t - TELEMETRY_THRESHOLDS.WINDOW_MS;
    const eyeOpenProb = clamp(
      (frame.leftEyeOpenProb + frame.rightEyeOpenProb) / 2,
      0,
      1
    );

    // 1. Blink detection hysteresis: closed < 0.25 -> reopened > 0.65
    if (frame.faceDetected) {
      if (!this.eyesClosed && eyeOpenProb < TELEMETRY_THRESHOLDS.BLINK_CLOSE_PROB) {
        this.eyesClosed = true;
        this.closedStartMs = t;
      } else if (this.eyesClosed && eyeOpenProb > TELEMETRY_THRESHOLDS.BLINK_OPEN_PROB) {
        const closedDuration = this.closedStartMs !== null ? t - this.closedStartMs : 0;
        // Count normal and slow blinks while ignoring single-sample noise bursts (< 40ms).
        if (closedDuration >= 40) {
          this.totalBlinks += 1;
          this.blinkTimestampsMs.push(t);
        }
        this.eyesClosed = false;
        this.closedStartMs = null;
      }
    }

    // Prune 60s rolling blink window.
    while (this.blinkTimestampsMs.length > 0 && this.blinkTimestampsMs[0] < cutoff) {
      this.blinkTimestampsMs.shift();
    }

    // 2. PERCLOS tracking (>80% closed, excluding normal brief blinks <= 420ms).
    const isDeepClosed = frame.faceDetected && eyeOpenProb < TELEMETRY_THRESHOLDS.PERCLOS_CLOSED_PROB;
    const closedElapsedMs =
      this.eyesClosed && this.closedStartMs !== null ? t - this.closedStartMs : 0;
    const isProlongedClosed =
      isDeepClosed && closedElapsedMs > TELEMETRY_THRESHOLDS.NORMAL_BLINK_MAX_MS;

    if (frame.faceDetected) {
      this.eyeSamples.push({
        timestampMs: t,
        isProlongedClosed,
        isBlinkClosed: isDeepClosed,
      });
    }
    while (this.eyeSamples.length > 0 && this.eyeSamples[0].timestampMs < cutoff) {
      this.eyeSamples.shift();
    }

    const perclosPct =
      this.eyeSamples.length === 0
        ? 0
        : round1(
            (this.eyeSamples.filter((s) => s.isProlongedClosed).length /
              this.eyeSamples.length) *
              100
          );

    // Extrapolate rolling BPM smoothly during the first 60s of a session (min 15s window).
    const elapsedWindowMs = Math.max(15_000, Math.min(TELEMETRY_THRESHOLDS.WINDOW_MS, t - this.streamStartMs));
    const blinksPerMin = round1(
      (this.blinkTimestampsMs.length / elapsedWindowMs) * TELEMETRY_THRESHOLDS.WINDOW_MS
    );

    // 3. Baseline-relative head biomechanics
    const pitchDeltaDeg = round1(frame.headPitchDeg - this.baseline.baselinePitchDeg);
    const rollDeltaDeg = round1(frame.headRollDeg - this.baseline.baselineRollDeg);
    const verticalDriftPct = round1(
      (frame.faceCenterY - this.baseline.baselineCenterY) * 100
    );
    const forwardZoomPct = round1(
      ((frame.faceHeightRatio - this.baseline.baselineFaceHeightRatio) /
        Math.max(0.1, this.baseline.baselineFaceHeightRatio)) *
        100
    );

    const postureScore = frame.faceDetected
      ? computePostureScore(pitchDeltaDeg, rollDeltaDeg, verticalDriftPct, forwardZoomPct)
      : 0;

    // 4. Sustained head tilt timer (|roll| > 10° for > 15s)
    if (frame.faceDetected && Math.abs(rollDeltaDeg) > TELEMETRY_THRESHOLDS.TILT_ALERT_DEG) {
      if (this.tiltStartMs === null) this.tiltStartMs = t;
    } else {
      this.tiltStartMs = null;
    }
    const tiltDurationSec =
      this.tiltStartMs !== null ? round1((t - this.tiltStartMs) / 1000) : 0;

    // 5. Low posture duration timer (score < 65 for >= 20s)
    if (frame.faceDetected && postureScore < TELEMETRY_THRESHOLDS.LOW_POSTURE_SCORE) {
      if (this.lowPostureStartMs === null) this.lowPostureStartMs = t;
    } else {
      this.lowPostureStartMs = null;
    }
    const lowPostureDurationSec =
      this.lowPostureStartMs !== null ? round1((t - this.lowPostureStartMs) / 1000) : 0;

    // 6. Alert prioritization
    const activeAlerts: StrainAlert[] = [];
    if (perclosPct >= TELEMETRY_THRESHOLDS.PERCLOS_ALERT_PCT) {
      activeAlerts.push("HIGH_PERCLOS_DROWSINESS");
    }
    if (tiltDurationSec >= TELEMETRY_THRESHOLDS.TILT_SUSTAIN_SEC) {
      activeAlerts.push("SUSTAINED_HEAD_TILT");
    }
    if (lowPostureDurationSec >= TELEMETRY_THRESHOLDS.LOW_POSTURE_SUSTAIN_SEC) {
      activeAlerts.push("FORWARD_HEAD_SLOUCH");
    }
    if (
      t - this.streamStartMs >= 12_000 &&
      blinksPerMin < TELEMETRY_THRESHOLDS.LOW_BLINK_BPM
    ) {
      activeAlerts.push("LOW_BLINK_RATE");
    }

    const strainAlert: StrainAlert = activeAlerts[0] ?? "NONE";

    return {
      timestampMs: t,
      postureScore,
      headPitchDeg: pitchDeltaDeg,
      headRollDeg: rollDeltaDeg,
      headYawDeg: round1(frame.headYawDeg),
      verticalDriftPct,
      blinksPerMin,
      totalBlinks: this.totalBlinks,
      perclosPct,
      tiltDurationSec,
      lowPostureDurationSec,
      eyeOpenProb: round1(eyeOpenProb * 100) / 100,
      eyesClosed: this.eyesClosed,
      faceDetected: frame.faceDetected,
      strainAlert,
      activeAlerts,
    };
  }
}

export function formatAlertLabel(alert: StrainAlert): string {
  switch (alert) {
    case "FORWARD_HEAD_SLOUCH":
      return "Forward-Head Slouch";
    case "SUSTAINED_HEAD_TILT":
      return "Sustained Head Tilt";
    case "LOW_BLINK_RATE":
      return "Digital Eye Strain Risk";
    case "HIGH_PERCLOS_DROWSINESS":
      return "Drowsiness Risk (PERCLOS)";
    default:
      return "Nominal";
  }
}
