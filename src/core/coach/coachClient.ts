import type { MicroBreakPlan, TelemetrySnapshot } from "../telemetry/types";

export interface TelemetrySummaryPayload {
  postureScore: number;
  headPitchDeg: number;
  headRollDeg: number;
  verticalDriftPct: number;
  blinksPerMin: number;
  perclosPct: number;
  tiltDurationSec: number;
  lowPostureDurationSec: number;
  strainAlert: string;
}

/**
 * Strips all frame/image references and constructs the minimal numeric summary
 * transmitted to the Gemini micro-break endpoint.
 */
export function buildTelemetrySummary(snapshot: TelemetrySnapshot): TelemetrySummaryPayload {
  return {
    postureScore: Math.round(snapshot.postureScore),
    headPitchDeg: Number(snapshot.headPitchDeg.toFixed(1)),
    headRollDeg: Number(snapshot.headRollDeg.toFixed(1)),
    verticalDriftPct: Number(snapshot.verticalDriftPct.toFixed(1)),
    blinksPerMin: Number(snapshot.blinksPerMin.toFixed(1)),
    perclosPct: Number(snapshot.perclosPct.toFixed(1)),
    tiltDurationSec: Number(snapshot.tiltDurationSec.toFixed(1)),
    lowPostureDurationSec: Number(snapshot.lowPostureDurationSec.toFixed(1)),
    strainAlert: snapshot.strainAlert,
  };
}

export async function requestMicroBreakPlan(
  snapshot: TelemetrySnapshot
): Promise<MicroBreakPlan> {
  const telemetry = buildTelemetrySummary(snapshot);
  const response = await fetch("/api/coach/micro-break", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ telemetry }),
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new Error("Coach returned an unreadable response.");
  }

  if (!response.ok) {
    const message =
      typeof data.error === "string"
        ? data.error
        : `Coaching request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return {
    id: `brk-${Date.now()}`,
    createdAtMs: Date.now(),
    diagnosis: String(data.diagnosis ?? ""),
    stretchTitle: String(data.stretchTitle ?? "60-Second Posture & Eye Reset"),
    steps: Array.isArray(data.steps) ? (data.steps as MicroBreakPlan["steps"]) : [],
    source: "gemini",
    model: typeof data.model === "string" ? data.model : undefined,
    telemetryEcho: (data.telemetryEcho as TelemetrySummaryPayload) ?? telemetry,
  };
}

/**
 * Explicit offline guide used only when the user opts to proceed without the live LLM endpoint.
 */
export function buildOfflineGuidePlan(snapshot: TelemetrySnapshot): MicroBreakPlan {
  const telemetry = buildTelemetrySummary(snapshot);

  if (snapshot.strainAlert === "HIGH_PERCLOS_DROWSINESS") {
    return {
      id: `off-${Date.now()}`,
      createdAtMs: Date.now(),
      diagnosis: `PERCLOS reached ${telemetry.perclosPct}% over the 60-second window, indicating sustained eyelid closure and visual fatigue.`,
      stretchTitle: "Alertness Reset & Peripheral Gaze Sweep",
      source: "offline-guide",
      telemetryEcho: telemetry,
      steps: [
        {
          title: "Upright Spinal Extension",
          instruction: "Sit tall, slide your shoulder blades gently down, and draw the crown of your head upward.",
          durationSec: 15,
          breathCue: "Deep nasal inhale, crisp exhale",
        },
        {
          title: "Distant Horizon Focus",
          instruction: "Look at an object at least 20 feet away and perform five slow, complete blinks.",
          durationSec: 25,
          breathCue: "Relax brow and jaw",
        },
        {
          title: "Seated Shoulder Rolls",
          instruction: "Roll both shoulders backward in wide, unhurried circles to restore upper-back circulation.",
          durationSec: 20,
          breathCue: "Inhale rising, exhale dropping",
        },
      ],
    };
  }

  if (snapshot.strainAlert === "SUSTAINED_HEAD_TILT") {
    return {
      id: `off-${Date.now()}`,
      createdAtMs: Date.now(),
      diagnosis: `Lateral head roll stayed at ${telemetry.headRollDeg}° for ${telemetry.tiltDurationSec}s, creating asymmetric neck loading.`,
      stretchTitle: "Cervical Re-Centering & Ear-to-Shoulder Release",
      source: "offline-guide",
      telemetryEcho: telemetry,
      steps: [
        {
          title: "Level Gaze Alignment",
          instruction: "Return your head to neutral midline over your shoulders and soften your jaw muscles.",
          durationSec: 15,
          breathCue: "Steady even inhale and exhale",
        },
        {
          title: "Opposite-Side Neck Tilt",
          instruction: "Gently guide the tilted side upward by easing your opposite ear toward the shoulder without forcing.",
          durationSec: 25,
          breathCue: "Lengthen side of neck on exhale",
        },
        {
          title: "Gentle Chin Tuck",
          instruction: "Glide your chin straight back toward your spine, hold briefly, then release to neutral.",
          durationSec: 20,
          breathCue: "Slow nasal breathing",
        },
      ],
    };
  }

  if (snapshot.strainAlert === "LOW_BLINK_RATE") {
    return {
      id: `off-${Date.now()}`,
      createdAtMs: Date.now(),
      diagnosis: `Rolling blink rate dropped to ${telemetry.blinksPerMin} BPM (below the 10 BPM comfort floor), raising digital eye strain risk.`,
      stretchTitle: "20-20-20 Eye Reset & Soft Palming",
      source: "offline-guide",
      telemetryEcho: telemetry,
      steps: [
        {
          title: "Full Conscious Blinks",
          instruction: "Close your eyelids gently and completely six times to recoat the tear film evenly.",
          durationSec: 15,
          breathCue: "Exhale softly on each blink",
        },
        {
          title: "20-Foot Distant Gaze",
          instruction: "Shift your focus to a distant wall or window at least 20 feet away to relax ciliary muscles.",
          durationSec: 25,
          breathCue: "Inhale 4s, exhale 6s",
        },
        {
          title: "Warm Eye Palming",
          instruction: "Rest cupped palms lightly over closed eyes with zero pressure and keep shoulders dropped.",
          durationSec: 20,
          breathCue: "Unclench brow and temples",
        },
      ],
    };
  }

  return {
    id: `off-${Date.now()}`,
    createdAtMs: Date.now(),
    diagnosis: `Posture score measured ${telemetry.postureScore}/100 with ${telemetry.headPitchDeg}° pitch drift and ${telemetry.blinksPerMin} BPM.`,
    stretchTitle: "Chin Tucks & 20-20-20 Eye Reset",
    source: "offline-guide",
    telemetryEcho: telemetry,
    steps: [
      {
        title: "Thoracic Open & Reset",
        instruction: "Stack your ears over your shoulders, draw shoulder blades slightly back, and lengthen the back of your neck.",
        durationSec: 20,
        breathCue: "Slow inhale through nose",
      },
      {
        title: "Seated Chin Tucks",
        instruction: "Glide your chin horizontally backward for 3 seconds, release gently, and repeat three times.",
        durationSec: 20,
        breathCue: "Exhale smoothly as you glide back",
      },
      {
        title: "20-20-20 Eye Recovery",
        instruction: "Look 20 feet away and perform five slow, deliberate blinks while relaxing your forehead.",
        durationSec: 20,
        breathCue: "Steady 4-2-6 rhythm",
      },
    ],
  };
}
