import type { IncomingMessage, ServerResponse } from "node:http";
import { GoogleGenAI } from "@google/genai";

const MODEL = "gemini-helium";

type ApiRequest = IncomingMessage & {
  body?: unknown;
};

interface ValidatedTelemetry {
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

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim().length === 0) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function parseTelemetryPayload(raw: unknown): ValidatedTelemetry | { error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Telemetry payload must be a JSON object." };
  }
  const obj = raw as Record<string, unknown>;

  // Privacy guard: reject any image, video, or frame payload fields.
  const forbiddenKeys = ["image", "frame", "photo", "pixels", "base64", "video", "dataUrl"];
  for (const key of Object.keys(obj)) {
    if (forbiddenKeys.some((f) => key.toLowerCase().includes(f))) {
      return {
        error: "Privacy constraint violation: image or video frames are never accepted by this endpoint.",
      };
    }
  }

  return {
    postureScore: clampNumber(obj.postureScore, 0, 100, 72),
    headPitchDeg: clampNumber(obj.headPitchDeg, -45, 45, 0),
    headRollDeg: clampNumber(obj.headRollDeg, -45, 45, 0),
    verticalDriftPct: clampNumber(obj.verticalDriftPct, -50, 50, 0),
    blinksPerMin: clampNumber(obj.blinksPerMin, 0, 60, 12),
    perclosPct: clampNumber(obj.perclosPct, 0, 100, 2),
    tiltDurationSec: clampNumber(obj.tiltDurationSec, 0, 3600, 0),
    lowPostureDurationSec: clampNumber(obj.lowPostureDurationSec, 0, 3600, 0),
    strainAlert: typeof obj.strainAlert === "string" ? obj.strainAlert.slice(0, 64) : "NONE",
  };
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === "string") {
    return JSON.parse(req.body) as Record<string, unknown>;
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    totalBytes += buf.byteLength;
    if (totalBytes > 16_384) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

const MICRO_BREAK_SCHEMA = {
  type: "object",
  properties: {
    diagnosis: {
      type: "string",
      description: "One concise sentence explaining what biometric pattern triggered this micro-break.",
    },
    stretchTitle: {
      type: "string",
      description: "Short, practical title such as 'Chin Tucks & 20-20-20 Eye Reset'.",
    },
    steps: {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short action name (2-5 words)." },
          instruction: { type: "string", description: "Clear, safe ergonomic instruction (1-2 short sentences)." },
          durationSec: { type: "integer", description: "Seconds for this step. All 3 steps must sum to 60." },
          breathCue: { type: "string", description: "Short pacing cue such as 'Slow nasal inhale' or 'Relax jaw on exhale'." },
        },
        required: ["title", "instruction", "durationSec", "breathCue"],
      },
    },
  },
  required: ["diagnosis", "stretchTitle", "steps"],
} as const;

export default async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    sendJson(res, 405, { error: "Method not allowed. Use POST." });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
      sendJson(res, 413, { error: "Telemetry payload exceeds 16KB limit." });
      return;
    }
    sendJson(res, 400, { error: "Request body must be valid JSON." });
    return;
  }

  const parsed = parseTelemetryPayload(body.telemetry ?? body);
  if ("error" in parsed) {
    sendJson(res, 400, { error: parsed.error, code: "INVALID_TELEMETRY" });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    sendJson(res, 503, {
      error:
        "GEMINI_API_KEY is not configured in Vercel Environment Variables. Add it in Vercel Project Settings > Environment Variables and redeploy, or use the offline ergonomic guide.",
      code: "MISSING_API_KEY",
    });
    return;
  }

  const prompt = [
    "Generate a personalized 60-second ergonomics and ocular recovery micro-break based strictly on this aggregated numeric telemetry snapshot (no camera frames were captured or sent):",
    JSON.stringify(parsed, null, 2),
    "",
    "Constraints:",
    "- diagnosis: exactly 1 clear, calm sentence referencing the specific metric values that triggered concern (or reinforcing good habits if postureScore >= 75 and blinksPerMin >= 12).",
    "- stretchTitle: concise title matching the primary issue (neck/forward-head, head tilt asymmetry, digital eye strain, or drowsiness).",
    "- steps: exactly 3 safe, desk-friendly, seated steps whose durationSec values sum to exactly 60.",
  ].join("\n");

  const systemInstruction =
    "You are a calm, evidence-informed ergonomics and vision-hygiene specialist for PulseRoom. Avoid medical diagnosis claims; focus strictly on gentle, safe, seated desk resets, cervical alignment, breathing cadence, and the 20-20-20 eye rule. Keep phrasing concise and scannable.";

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: MICRO_BREAK_SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      sendJson(res, 502, {
        error: "Coach returned an empty response. Please try again.",
        code: "EMPTY_MODEL_OUTPUT",
      });
      return;
    }

    const plan = JSON.parse(rawText) as {
      diagnosis: string;
      stretchTitle: string;
      steps: Array<{ title: string; instruction: string; durationSec: number; breathCue: string }>;
    };

    if (!plan.diagnosis || !plan.stretchTitle || !Array.isArray(plan.steps) || plan.steps.length !== 3) {
      sendJson(res, 502, {
        error: "Coach returned an incomplete break plan. Please try again.",
        code: "MALFORMED_PLAN",
      });
      return;
    }

    const sanitizedSteps = plan.steps.map((step) => ({
      title: String(step.title || "Reset Step").slice(0, 80),
      instruction: String(step.instruction || "Move gently within a comfortable range.").slice(0, 260),
      durationSec: Math.max(10, Math.min(40, Math.round(Number(step.durationSec) || 20))),
      breathCue: String(step.breathCue || "Steady breathing").slice(0, 80),
    }));
    const total = sanitizedSteps.reduce((acc, s) => acc + s.durationSec, 0);
    if (total !== 60) {
      sanitizedSteps[2].durationSec = Math.max(10, sanitizedSteps[2].durationSec + (60 - total));
    }

    sendJson(res, 200, {
      diagnosis: String(plan.diagnosis).slice(0, 280),
      stretchTitle: String(plan.stretchTitle).slice(0, 100),
      steps: sanitizedSteps,
      source: "gemini",
      model: MODEL,
      telemetryEcho: parsed,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown upstream error";
    const status =
      message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
        ? 429
        : message.includes("403") ||
            message.includes("PERMISSION_DENIED") ||
            message.includes("API_KEY_INVALID")
          ? 403
          : 502;

    sendJson(res, status, {
      error:
        status === 403
          ? "Gemini API authentication failed. Verify GEMINI_API_KEY in Vercel Environment Variables."
          : status === 429
            ? "Gemini API quota was reached. Please wait briefly or review your key billing tier."
            : `Unable to reach the AI coaching service: ${message}`,
      code: status === 403 ? "API_AUTH_ERROR" : status === 429 ? "RATE_LIMIT" : "UPSTREAM_ERROR",
    });
  }
}
