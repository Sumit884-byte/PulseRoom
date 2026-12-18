import type {
  CompletedBreakRecord,
  PostureBaseline,
  SessionSample,
} from "../telemetry/types";
import { DEFAULT_BASELINE } from "../telemetry/TelemetryEngine";

const STORAGE_KEY = "pulseroom_local_state_v1";

export interface PersistedWellnessState {
  baseline: PostureBaseline;
  healthySecondsTotal: number;
  completedBreaks: CompletedBreakRecord[];
  lastSessionSamples: SessionSample[];
}

export function loadLocalState(): PersistedWellnessState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        baseline: { ...DEFAULT_BASELINE },
        healthySecondsTotal: 0,
        completedBreaks: [],
        lastSessionSamples: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedWellnessState>;
    return {
      baseline: parsed.baseline ?? { ...DEFAULT_BASELINE },
      healthySecondsTotal:
        typeof parsed.healthySecondsTotal === "number" && Number.isFinite(parsed.healthySecondsTotal)
          ? parsed.healthySecondsTotal
          : 0,
      completedBreaks: Array.isArray(parsed.completedBreaks) ? parsed.completedBreaks : [],
      lastSessionSamples: Array.isArray(parsed.lastSessionSamples)
        ? parsed.lastSessionSamples.slice(-180)
        : [],
    };
  } catch {
    return {
      baseline: { ...DEFAULT_BASELINE },
      healthySecondsTotal: 0,
      completedBreaks: [],
      lastSessionSamples: [],
    };
  }
}

export function saveLocalState(state: PersistedWellnessState): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...state,
        lastSessionSamples: state.lastSessionSamples.slice(-180),
        completedBreaks: state.completedBreaks.slice(0, 40),
      })
    );
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

export function clearLocalState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
