/**
 * Pure telemetry types for the PulseRoom biomechanical & ocular-fatigue engine.
 * Zero UI or framework dependencies so math logic remains independently testable.
 */

export type StrainAlert =
  | "NONE"
  | "LOW_BLINK_RATE"
  | "FORWARD_HEAD_SLOUCH"
  | "SUSTAINED_HEAD_TILT"
  | "HIGH_PERCLOS_DROWSINESS";

export type SensorScenario =
  | "balanced"
  | "slouch_low_blink"
  | "sustained_tilt"
  | "ocular_fatigue";

export type SensorMode = "simulated" | "camera";

export interface FaceLandmarkFrame {
  timestampMs: number;
  /** Degrees relative to camera horizon (+ = looking down / forward head). */
  headPitchDeg: number;
  /** Degrees of lateral head tilt (+ = tilting right ear toward shoulder). */
  headRollDeg: number;
  /** Degrees of yaw rotation (+ = turning right). */
  headYawDeg: number;
  /** Normalized vertical centroid of face bounding box (0 = top, 1 = bottom). */
  faceCenterY: number;
  /** Normalized bounding box height relative to frame height. */
  faceHeightRatio: number;
  /** Probability [0..1] that left eye is open. */
  leftEyeOpenProb: number;
  /** Probability [0..1] that right eye is open. */
  rightEyeOpenProb: number;
  /** Whether a face is currently detected in the frame. */
  faceDetected: boolean;
}

export interface PostureBaseline {
  calibratedAtMs: number;
  baselinePitchDeg: number;
  baselineRollDeg: number;
  baselineCenterY: number;
  baselineFaceHeightRatio: number;
}

export interface TelemetrySnapshot {
  timestampMs: number;
  /** Composite ergonomics score [0..100]. */
  postureScore: number;
  /** Pitch deviation from calibrated baseline (degrees). */
  headPitchDeg: number;
  /** Roll deviation from calibrated baseline (degrees). */
  headRollDeg: number;
  /** Yaw angle for wireframe visualization (degrees). */
  headYawDeg: number;
  /** Vertical drift percentage relative to calibrated baseline (+ = slumped lower). */
  verticalDriftPct: number;
  /** Rolling 60-second blinks per minute. */
  blinksPerMin: number;
  /** Total blinks counted in the current session. */
  totalBlinks: number;
  /** Percentage of frames over 60s with eyes >80% closed, excluding normal blinks. */
  perclosPct: number;
  /** Consecutive seconds where |headRollDeg| > 10°. */
  tiltDurationSec: number;
  /** Consecutive seconds where postureScore < 65. */
  lowPostureDurationSec: number;
  /** Current average eye-open probability [0..1]. */
  eyeOpenProb: number;
  /** True when the eye-blink hysteresis detector is currently in the CLOSED phase. */
  eyesClosed: boolean;
  /** True when a face is present in the sensor stream. */
  faceDetected: boolean;
  /** Active highest-priority alert flag. */
  strainAlert: StrainAlert;
  /** Human-readable alert flags active simultaneously. */
  activeAlerts: StrainAlert[];
}

export interface SessionSample {
  timestampMs: number;
  elapsedSec: number;
  postureScore: number;
  blinksPerMin: number;
  headPitchDeg: number;
  headRollDeg: number;
  perclosPct: number;
  strainAlert: StrainAlert;
}

export interface MicroBreakStep {
  title: string;
  instruction: string;
  durationSec: number;
  breathCue: string;
}

export interface MicroBreakPlan {
  id: string;
  createdAtMs: number;
  diagnosis: string;
  stretchTitle: string;
  steps: MicroBreakStep[];
  source: "gemini" | "offline-guide";
  model?: string;
  telemetryEcho: {
    postureScore: number;
    headPitchDeg: number;
    headRollDeg: number;
    verticalDriftPct: number;
    blinksPerMin: number;
    perclosPct: number;
    tiltDurationSec: number;
    lowPostureDurationSec: number;
    strainAlert: string;
  };
}

export interface CompletedBreakRecord {
  id: string;
  completedAtMs: number;
  stretchTitle: string;
  triggerAlert: StrainAlert;
  source: "gemini" | "offline-guide";
  durationSec: number;
}
