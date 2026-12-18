import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";
const MODEL = "gemini-helium";

const app = express();
app.use(express.json({ limit: "16kb" }));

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

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "pulseroom-coach",
    privacyMode: "telemetry-only-no-frames",
    hasApiKey: getGeminiClient() !== null,
  });
});

app.post("/api/coach/micro-break", async (req, res) => {
  const parsed = parseTelemetryPayload(req.body?.telemetry ?? req.body);
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error, code: "INVALID_TELEMETRY" });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets, or use the offline ergonomic guide.",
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
      res.status(502).json({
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
      res.status(502).json({
        error: "Coach returned an incomplete break plan. Please try again.",
        code: "MALFORMED_PLAN",
      });
      return;
    }

    // Normalize step durations so they strictly total 60 seconds.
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

    res.json({
      diagnosis: String(plan.diagnosis).slice(0, 280),
      stretchTitle: String(plan.stretchTitle).slice(0, 100),
      steps: sanitizedSteps,
      source: "gemini",
      model: MODEL,
      telemetryEcho: parsed,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown upstream error";
    const status = message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
      ? 429
      : message.includes("403") || message.includes("PERMISSION_DENIED") || message.includes("API_KEY_INVALID")
        ? 403
        : 502;

    res.status(status).json({
      error:
        status === 403
          ? "Gemini API authentication failed. Check GEMINI_API_KEY in Settings > Secrets."
          : status === 429
            ? "Gemini API quota was reached. Please wait briefly or review your key in Settings > Secrets."
            : `Unable to reach the AI coaching service: ${message}`,
      code: status === 403 ? "API_AUTH_ERROR" : status === 429 ? "RATE_LIMIT" : "UPSTREAM_ERROR",
    });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  const distDir = path.resolve(__dirname, "dist");

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`PulseRoom server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start PulseRoom server:", err);
  process.exit(1);
});
