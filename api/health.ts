import type { IncomingMessage, ServerResponse } from "node:http";

type ApiResponse = ServerResponse & {
  status?: (code: number) => ApiResponse;
  json?: (body: unknown) => void;
};

function sendJson(res: ApiResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

export default function handler(_req: IncomingMessage, res: ApiResponse): void {
  const apiKey = process.env.GEMINI_API_KEY;
  const hasApiKey = Boolean(
    apiKey && apiKey !== "MY_GEMINI_API_KEY" && apiKey.trim().length > 0
  );

  sendJson(res, 200, {
    ok: true,
    service: "pulseroom-coach",
    runtime: "vercel-serverless",
    privacyMode: "telemetry-only-no-frames",
    hasApiKey,
  });
}
