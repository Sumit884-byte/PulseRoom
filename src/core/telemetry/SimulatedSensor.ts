/**
 * Deterministic synthetic sensor generator for live demos and automated testing without a webcam.
 * Produces smooth, realistic FaceLandmarkFrame streams for four ergonomic scenarios.
 */
import type { FaceLandmarkFrame, SensorScenario } from "./types";

interface BlinkPulse {
  startSec: number;
  durationSec: number;
}

export const SCENARIO_META: Record<
  SensorScenario,
  { label: string; summary: string; targetBpm: number }
> = {
  balanced: {
    label: "Balanced Ergonomics",
    summary: "Upright alignment, neutral head roll, healthy ~16 blinks per minute.",
    targetBpm: 16,
  },
  slouch_low_blink: {
    label: "Slouch & Low Blink",
    summary: "Forward-head pitch drift (+14°), downward slump, ~6 blinks per minute.",
    targetBpm: 6,
  },
  sustained_tilt: {
    label: "Sustained Head Tilt",
    summary: "Lateral neck roll drifts past +13.5° for over 15 seconds.",
    targetBpm: 13,
  },
  ocular_fatigue: {
    label: "Ocular Fatigue (PERCLOS)",
    summary: "Frequent prolonged eye closures (>650ms) pushing PERCLOS above 12%.",
    targetBpm: 8,
  },
};

export class SimulatedSensor {
  private scenario: SensorScenario = "balanced";
  private scenarioStartMs = 0;
  private activeBlink: BlinkPulse | null = null;
  private nextBlinkAtSec = 3.2;

  constructor(initialScenario: SensorScenario = "balanced", startMs = Date.now()) {
    this.scenario = initialScenario;
    this.scenarioStartMs = startMs;
    this.nextBlinkAtSec = 2.4;
  }

  setScenario(scenario: SensorScenario, nowMs: number): void {
    this.scenario = scenario;
    this.scenarioStartMs = nowMs;
    this.activeBlink = null;
    this.nextBlinkAtSec = this.getBlinkInterval(scenario, 0);
  }

  getScenario(): SensorScenario {
    return this.scenario;
  }

  private getBlinkInterval(scenario: SensorScenario, stepSec: number): number {
    // Deterministic pseudo-variation using trigonometric hash so streams are reproducible.
    const jitter = Math.sin(stepSec * 1.7 + 0.4) * 0.65;
    switch (scenario) {
      case "balanced":
        return 3.7 + jitter; // ~16 BPM
      case "slouch_low_blink":
        return 9.6 + jitter * 1.2; // ~6 BPM
      case "sustained_tilt":
        return 4.5 + jitter; // ~13 BPM
      case "ocular_fatigue":
        return 4.8 + jitter; // Slow closures
    }
  }

  nextFrame(nowMs: number): FaceLandmarkFrame {
    const tSec = Math.max(0, (nowMs - this.scenarioStartMs) / 1000);
    // Smooth transition ramp over 4.5 seconds when switching scenarios
    const ramp = Math.min(1, tSec / 4.5);
    const breathWave = Math.sin(tSec * 1.05);
    const microSway = Math.sin(tSec * 0.47) * 0.8;

    let pitch = 1.0 + breathWave * 0.9;
    let roll = 0.5 + microSway * 0.6;
    let yaw = Math.sin(tSec * 0.33) * 3.5;
    let centerY = 0.44 + breathWave * 0.005;
    let heightRatio = 0.34;

    if (this.scenario === "slouch_low_blink") {
      pitch = 1.0 + ramp * 14.2 + Math.sin(tSec * 0.6) * 1.4;
      roll = 0.5 + ramp * 3.2 + microSway * 0.8;
      centerY = 0.44 + ramp * 0.11 + breathWave * 0.006;
      heightRatio = 0.34 + ramp * 0.065;
    } else if (this.scenario === "sustained_tilt") {
      pitch = 2.0 + ramp * 3.8 + breathWave * 0.7;
      roll = 0.5 + ramp * 13.6 + Math.sin(tSec * 0.42) * 1.1;
      centerY = 0.44 + ramp * 0.02;
      yaw = -2.0 + Math.sin(tSec * 0.3) * 2.5;
    } else if (this.scenario === "ocular_fatigue") {
      pitch = 1.5 + ramp * 8.5 + breathWave * 1.4;
      roll = -1.2 + Math.sin(tSec * 0.28) * 3.2;
      centerY = 0.44 + ramp * 0.055;
      heightRatio = 0.34 + ramp * 0.025;
    }

    // Trigger deterministic blink pulses
    if (!this.activeBlink && tSec >= this.nextBlinkAtSec) {
      const durationSec =
        this.scenario === "ocular_fatigue"
          ? 0.92 + Math.abs(Math.sin(tSec)) * 0.55 // Prolonged closure > 420ms -> raises PERCLOS
          : 0.22; // Normal healthy blink
      this.activeBlink = { startSec: tSec, durationSec };
      this.nextBlinkAtSec = tSec + this.getBlinkInterval(this.scenario, tSec);
    }

    let eyeProb = 0.92;
    if (this.activeBlink) {
      const elapsed = tSec - this.activeBlink.startSec;
      const d = this.activeBlink.durationSec;
      if (elapsed >= d) {
        this.activeBlink = null;
        eyeProb = 0.93;
      } else {
        const phase = elapsed / d;
        // Smooth dip below 0.15 during middle of closure
        const dip = Math.sin(phase * Math.PI);
        eyeProb = Math.max(0.05, 0.92 - dip * 0.87);
      }
    } else if (this.scenario === "ocular_fatigue") {
      // Heavy eyelids baseline drift
      eyeProb = 0.72 + Math.sin(tSec * 0.8) * 0.06;
    }

    return {
      timestampMs: nowMs,
      headPitchDeg: pitch,
      headRollDeg: roll,
      headYawDeg: yaw,
      faceCenterY: centerY,
      faceHeightRatio: heightRatio,
      leftEyeOpenProb: eyeProb,
      rightEyeOpenProb: Math.max(0.04, Math.min(1, eyeProb - 0.02)),
      faceDetected: true,
    };
  }
}
