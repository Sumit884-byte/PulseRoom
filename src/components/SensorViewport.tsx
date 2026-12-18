import { useEffect, useRef, useState } from "react";
import type { FaceLandmarkFrame, SensorMode, TelemetrySnapshot } from "../core/telemetry/types";
import { CameraOff, ScanFace } from "lucide-react";

interface SensorViewportProps {
  mode: SensorMode;
  snapshot: TelemetrySnapshot;
  showOverlay: boolean;
  calibrating: boolean;
  calibrationRemainingSec: number;
  onCameraFrame?: (frame: FaceLandmarkFrame) => void;
  onSwitchToSimulated: () => void;
}

interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
}

function project3D(
  x: number,
  y: number,
  z: number,
  pitchRad: number,
  yawRad: number,
  rollRad: number,
  cx: number,
  cy: number,
  scale: number
): ProjectedPoint {
  const y1 = y * Math.cos(pitchRad) - z * Math.sin(pitchRad);
  const z1 = y * Math.sin(pitchRad) + z * Math.cos(pitchRad);
  const x1 = x;

  const x2 = x1 * Math.cos(yawRad) + z1 * Math.sin(yawRad);
  const z2 = -x1 * Math.sin(yawRad) + z1 * Math.cos(yawRad);
  const y2 = y1;

  const x3 = x2 * Math.cos(rollRad) - y2 * Math.sin(rollRad);
  const y3 = x2 * Math.sin(rollRad) + y2 * Math.cos(rollRad);

  const perspective = 420 / (420 + z2 * scale);
  return {
    x: cx + x3 * scale * perspective,
    y: cy + y3 * scale * perspective,
    z: z2,
  };
}

function getAccentColor(snapshot: TelemetrySnapshot): string {
  if (
    snapshot.strainAlert === "HIGH_PERCLOS_DROWSINESS" ||
    snapshot.postureScore < 50 ||
    snapshot.perclosPct >= 12
  ) {
    return "#F43F5E"; // Rose — Strain Alert
  }
  if (
    snapshot.strainAlert !== "NONE" ||
    snapshot.postureScore < 75 ||
    snapshot.blinksPerMin < 10 ||
    Math.abs(snapshot.headRollDeg) > 10
  ) {
    return "#F59E0B"; // Amber — Mild Drift
  }
  return "#10B981"; // Emerald — Optimal
}

export function SensorViewport({
  mode,
  snapshot,
  showOverlay,
  calibrating,
  calibrationRemainingSec,
  onCameraFrame,
  onSwitchToSimulated,
}: SensorViewportProps) {
  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  // Local-only webcam processing via browser MediaDevices API (zero frames uploaded)
  useEffect(() => {
    if (mode !== "camera") {
      setCameraReady(false);
      setCameraError(null);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastEmitMs = 0;
    const analysisCanvas = document.createElement("canvas");
    analysisCanvas.width = 160;
    analysisCanvas.height = 120;
    const actx = analysisCanvas.getContext("2d", { willReadFrequently: true });

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access is not supported in this browser context.");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraReady(true);
          setCameraError(null);
        }

        const analyze = (nowMs: number) => {
          if (cancelled) return;
          const video = videoRef.current;
          const overlay = camCanvasRef.current;
          if (video && video.readyState >= 2 && actx) {
            actx.drawImage(video, 0, 0, 160, 120);
            const img = actx.getImageData(0, 0, 160, 120).data;

            let weightSum = 0;
            let sx = 0;
            let sy = 0;
            let minX = 160;
            let maxX = 0;
            let minY = 120;
            let maxY = 0;

            for (let y = 12; y < 108; y += 2) {
              for (let x = 24; x < 136; x += 2) {
                const idx = (y * 160 + x) * 4;
                const r = img[idx];
                const g = img[idx + 1];
                const b = img[idx + 2];
                const luma = 0.299 * r + 0.587 * g + 0.114 * b;
                const warmth = r - b;
                if (luma > 65 && warmth > 12) {
                  const w = luma / 255;
                  weightSum += w;
                  sx += x * w;
                  sy += y * w;
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (y < minY) minY = y;
                  if (y > maxY) maxY = y;
                }
              }
            }

            const detected = weightSum > 45;
            const cxNorm = detected ? sx / weightSum / 160 : 0.5;
            const cyNorm = detected ? sy / weightSum / 120 : 0.44;
            const heightRatio = detected
              ? Math.max(0.2, Math.min(0.65, (maxY - minY) / 120))
              : 0.34;
            const widthRatio = detected ? Math.max(0.15, (maxX - minX) / 160) : 0.24;

            if (overlay) {
              const octx = overlay.getContext("2d");
              if (octx) {
                const w = overlay.width;
                const h = overlay.height;
                octx.clearRect(0, 0, w, h);
                if (showOverlay && detected) {
                  const bx = (1 - cxNorm - widthRatio / 2) * w;
                  const by = (cyNorm - heightRatio / 2) * h;
                  const bw = widthRatio * w;
                  const bh = heightRatio * h;
                  const px = (1 - cxNorm) * w;
                  const py = cyNorm * h;

                  // Pitch/roll axis cross lines
                  octx.strokeStyle = "rgba(16, 185, 129, 0.55)";
                  octx.lineWidth = 1;
                  octx.setLineDash([4, 4]);
                  octx.beginPath();
                  octx.moveTo(0, py);
                  octx.lineTo(w, py);
                  octx.moveTo(px, 0);
                  octx.lineTo(px, h);
                  octx.stroke();
                  octx.setLineDash([]);

                  octx.strokeStyle = "rgba(34, 211, 238, 0.9)";
                  octx.lineWidth = 1.6;
                  octx.strokeRect(bx, by, bw, bh);

                  // Eye-state indicator line
                  const eyeY = by + bh * 0.36;
                  octx.beginPath();
                  octx.moveTo(px - bw * 0.28, eyeY);
                  octx.lineTo(px + bw * 0.28, eyeY);
                  octx.strokeStyle = "rgba(16, 185, 129, 0.9)";
                  octx.stroke();

                  octx.font = '11px "IBM Plex Mono", monospace';
                  octx.fillStyle = "#E8EEF7";
                  octx.fillText(
                    `TRACKED (${px.toFixed(0)}, ${py.toFixed(0)})`,
                    bx + 4,
                    Math.max(16, by - 8)
                  );
                }
              }
            }

            if (onCameraFrame && nowMs - lastEmitMs > 180) {
              lastEmitMs = nowMs;
              const estPitch = (cyNorm - 0.44) * 58;
              const estRoll = (cxNorm - 0.5) * 32;
              onCameraFrame({
                timestampMs: Date.now(),
                headPitchDeg: estPitch,
                headRollDeg: estRoll,
                headYawDeg: (cxNorm - 0.5) * 20,
                faceCenterY: cyNorm,
                faceHeightRatio: heightRatio,
                // Browser centroid tracker estimates head posture; full blink probability
                // uses eye-landmark streams in Simulated Mode or compatible vision runtimes.
                leftEyeOpenProb: 0.9,
                rightEyeOpenProb: 0.9,
                faceDetected: detected,
              });
            }
          }
          rafId = requestAnimationFrame(analyze);
        };

        rafId = requestAnimationFrame(analyze);
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err instanceof Error ? err.message : "Unable to access local camera device."
          );
          setCameraReady(false);
        }
      }
    }

    startCamera();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [mode, showOverlay, onCameraFrame]);

  // High-contrast 3D-projected biomechanical HUD mesh for Simulated Mode
  useEffect(() => {
    if (mode !== "simulated") return;
    const canvas = simCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(280, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = "#090D16";
    ctx.fillRect(0, 0, w, h);

    // Subtle radial depth vignette
    const bgGlow = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.45, w * 0.52);
    const accent = getAccentColor(snapshot);
    bgGlow.addColorStop(
      0,
      accent === "#F43F5E"
        ? "rgba(244, 63, 94, 0.08)"
        : accent === "#F59E0B"
          ? "rgba(245, 158, 11, 0.07)"
          : "rgba(16, 185, 129, 0.07)"
    );
    bgGlow.addColorStop(1, "rgba(9, 13, 22, 0)");
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, w, h);

    // Precision grid lines
    ctx.strokeStyle = "rgba(148, 163, 184, 0.07)";
    ctx.lineWidth = 1;
    const gridStep = 44;
    for (let x = (w % gridStep) / 2; x < w; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = (h % gridStep) / 2; y < h; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const baseY = h * 0.47;
    const cx = w * 0.5;
    const driftOffsetPx = Math.max(-44, Math.min(54, snapshot.verticalDriftPct * 2.8));
    const cy = baseY + driftOffsetPx;

    // Horizon baseline axis
    ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(24, baseY);
    ctx.lineTo(w - 24, baseY);
    ctx.stroke();
    ctx.setLineDash([]);

    const pitchRad = (snapshot.headPitchDeg * Math.PI) / 180;
    const yawRad = (snapshot.headYawDeg * Math.PI) / 180;
    const rollRad = (snapshot.headRollDeg * Math.PI) / 180;
    const scale = Math.min(w, h) * 0.245;

    // Cervical alignment vector & shoulders
    const shoulderY = h * 0.85;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.26)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - scale * 1.18, shoulderY);
    ctx.quadraticCurveTo(cx, shoulderY - 22, cx + scale * 1.18, shoulderY);
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(cx, shoulderY - 12);
    ctx.lineTo(cx, cy + scale * 0.92);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Head Roll axis line when overlay active
    if (showOverlay) {
      const earL = project3D(-1.05, -0.05, 0, pitchRad, yawRad, rollRad, cx, cy, scale);
      const earR = project3D(1.05, -0.05, 0, pitchRad, yawRad, rollRad, cx, cy, scale);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(earL.x, earL.y);
      ctx.lineTo(earR.x, earR.y);
      ctx.stroke();

      // Head Pitch vertical axis
      const crown = project3D(0, -1.18, 0, pitchRad, yawRad, rollRad, cx, cy, scale);
      const chin = project3D(0, 1.12, 0, pitchRad, yawRad, rollRad, cx, cy, scale);
      ctx.beginPath();
      ctx.moveTo(crown.x, crown.y);
      ctx.lineTo(chin.x, chin.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // 3D wireframe cranial oval rings
    for (let r = 0; r < 5; r++) {
      const lat = -0.78 + (r / 4) * 1.56;
      const radiusX = Math.cos(lat) * 0.72;
      const radiusZ = Math.cos(lat) * 0.82;
      const ry = Math.sin(lat) * 0.98;
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const theta = (i / 32) * Math.PI * 2;
        const p = project3D(
          Math.cos(theta) * radiusX,
          ry,
          Math.sin(theta) * radiusZ,
          pitchRad,
          yawRad,
          rollRad,
          cx,
          cy,
          scale
        );
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = r === 2 ? accent : "rgba(148, 163, 184, 0.24)";
      ctx.lineWidth = r === 2 ? 1.6 : 1;
      ctx.stroke();
    }

    // Sagittal meridian
    ctx.beginPath();
    for (let i = 0; i <= 32; i++) {
      const lat = -Math.PI / 2 + (i / 32) * Math.PI;
      const p = project3D(
        0,
        Math.sin(lat) * 0.98,
        -Math.cos(lat) * 0.82,
        pitchRad,
        yawRad,
        rollRad,
        cx,
        cy,
        scale
      );
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = "rgba(148, 163, 184, 0.38)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Eyes with live blink-aperture state
    const eyeOpenHeight = Math.max(0.015, snapshot.eyeOpenProb * 0.13);
    const drawEye = (offsetX: number) => {
      const left = project3D(offsetX - 0.16, -0.14, -0.76, pitchRad, yawRad, rollRad, cx, cy, scale);
      const right = project3D(offsetX + 0.16, -0.14, -0.76, pitchRad, yawRad, rollRad, cx, cy, scale);
      const top = project3D(offsetX, -0.14 - eyeOpenHeight, -0.8, pitchRad, yawRad, rollRad, cx, cy, scale);
      const bottom = project3D(offsetX, -0.14 + eyeOpenHeight, -0.8, pitchRad, yawRad, rollRad, cx, cy, scale);

      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.quadraticCurveTo(top.x, top.y, right.x, right.y);
      ctx.quadraticCurveTo(bottom.x, bottom.y, left.x, left.y);
      ctx.fillStyle = snapshot.eyesClosed
        ? "rgba(244, 63, 94, 0.3)"
        : "rgba(34, 211, 238, 0.16)";
      ctx.fill();
      ctx.strokeStyle = snapshot.eyesClosed ? "#F43F5E" : accent;
      ctx.lineWidth = 1.75;
      ctx.stroke();

      if (snapshot.eyeOpenProb > 0.28) {
        const pupil = project3D(offsetX, -0.14, -0.82, pitchRad, yawRad, rollRad, cx, cy, scale);
        ctx.beginPath();
        ctx.arc(pupil.x, pupil.y, Math.max(2.2, scale * 0.046), 0, Math.PI * 2);
        ctx.fillStyle = "#E8EEF7";
        ctx.fill();
      }
    };
    drawEye(-0.27);
    drawEye(0.27);

    // Nose ridge landmark
    const noseTop = project3D(0, -0.12, -0.83, pitchRad, yawRad, rollRad, cx, cy, scale);
    const noseTip = project3D(0, 0.18, -0.96, pitchRad, yawRad, rollRad, cx, cy, scale);
    ctx.beginPath();
    ctx.moveTo(noseTop.x, noseTop.y);
    ctx.lineTo(noseTip.x, noseTip.y);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.7;
    ctx.stroke();

    if (showOverlay) {
      const landmarks = [
        { label: "NOSE", pt: noseTip },
        { label: "EAR_L", pt: project3D(-0.74, 0.02, 0.05, pitchRad, yawRad, rollRad, cx, cy, scale) },
        { label: "EAR_R", pt: project3D(0.74, 0.02, 0.05, pitchRad, yawRad, rollRad, cx, cy, scale) },
        { label: "CHIN", pt: project3D(0, 0.96, -0.25, pitchRad, yawRad, rollRad, cx, cy, scale) },
      ];
      ctx.font = '10px "IBM Plex Mono", monospace';
      for (const lm of landmarks) {
        ctx.beginPath();
        ctx.arc(lm.pt.x, lm.pt.y, 2.75, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.fillStyle = "rgba(232, 238, 247, 0.78)";
        ctx.fillText(lm.label, lm.pt.x + 6, lm.pt.y + 3);
      }

      // Eye-state indicator badge inside canvas
      const eyeLabel = snapshot.eyesClosed ? "EYES: CLOSED" : "EYES: OPEN";
      ctx.fillStyle = snapshot.eyesClosed ? "#FDA4AF" : "#6EE7B7";
      ctx.fillText(eyeLabel, w - 102, 26);
    }

    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
    ctx.fillText("CALIBRATED HORIZON", 20, baseY - 7);
  }, [mode, snapshot, showOverlay]);

  const accentHex = getAccentColor(snapshot);

  return (
    <div className="space-y-2.5">
      {/* Sleek HUD Viewport Frame with Crisp Corner Brackets */}
      <div className="relative w-full h-[350px] sm:h-[410px] bg-[#090D16] border border-slate-700/40 rounded-xl overflow-hidden shadow-[0_18px_48px_-24px_rgba(0,0,0,0.85)]">
        {/* Corner HUD brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-3 left-3 z-10 w-5 h-5 border-t-2 border-l-2 rounded-tl-sm transition-colors duration-300"
          style={{ borderColor: accentHex }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-3 right-3 z-10 w-5 h-5 border-t-2 border-r-2 rounded-tr-sm transition-colors duration-300"
          style={{ borderColor: accentHex }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 left-3 z-10 w-5 h-5 border-b-2 border-l-2 rounded-bl-sm transition-colors duration-300"
          style={{ borderColor: accentHex }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 right-3 z-10 w-5 h-5 border-b-2 border-r-2 rounded-br-sm transition-colors duration-300"
          style={{ borderColor: accentHex }}
        />

        {mode === "simulated" ? (
          <canvas
            ref={simCanvasRef}
            className="w-full h-full block"
            aria-label="Simulated biomechanical head pose and eye aperture HUD mesh"
          />
        ) : (
          <div className="relative w-full h-full bg-[#090D16]">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
            <canvas
              ref={camCanvasRef}
              width={640}
              height={480}
              className="absolute inset-0 w-full h-full pointer-events-none"
            />
            {!cameraReady && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#090D16]/90 text-slate-300">
                <ScanFace className="w-7 h-7 text-cyan-400" />
                <p className="text-sm font-medium">Requesting local webcam access…</p>
                <p className="text-xs text-slate-500">
                  Video frames are analyzed strictly in browser memory.
                </p>
              </div>
            )}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#090D16]/95 px-6 text-center">
                <CameraOff className="w-7 h-7 text-amber-400" />
                <div className="space-y-1 max-w-sm">
                  <p className="text-sm font-medium text-slate-100">Local Webcam Unavailable</p>
                  <p className="text-xs text-slate-400">{cameraError}</p>
                </div>
                <button
                  type="button"
                  onClick={onSwitchToSimulated}
                  className="px-4 py-2 text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 rounded-md hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
                >
                  Switch to Simulated Sensor
                </button>
              </div>
            )}
          </div>
        )}

        {/* Top-left subtle sensor label inside HUD */}
        <div className="pointer-events-none absolute top-4 left-10 flex items-center gap-2 text-[11px] font-mono text-slate-300/90">
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: accentHex }}
          />
          <span>
            {mode === "simulated" ? "SIMULATED BIOMECHANICAL FEED" : "ON-DEVICE WEBCAM FEED"}
          </span>
        </div>

        {/* Calibration 3s countdown overlay */}
        {calibrating && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0B0F17]/80 backdrop-blur-sm">
            <p className="text-xs font-mono tracking-widest text-emerald-300 uppercase mb-2">
              Calibrating Neutral Baseline
            </p>
            <p className="text-6xl font-mono font-semibold tabular-nums text-white">
              {Math.ceil(calibrationRemainingSec)}
            </p>
            <p className="text-xs text-slate-300 mt-3 max-w-xs text-center">
              Sit tall, drop your shoulders, and keep your gaze level with the horizon line.
            </p>
          </div>
        )}
      </div>

      {/* Live Numeric Readout Strip underneath HUD frame */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2 bg-[#101725]/90 border border-slate-700/35 rounded-lg text-[11px] font-mono text-slate-400 tabular-nums">
        <span>
          STATUS:{" "}
          <span className="text-slate-100">
            {snapshot.faceDetected ? "FACE LOCKED" : "SEARCHING"}
          </span>
        </span>
        <span>
          EYE PROB: <span className="text-slate-100">{snapshot.eyeOpenProb.toFixed(2)}</span>
        </span>
        <span>
          EYE STATE:{" "}
          <span className={snapshot.eyesClosed ? "text-rose-300" : "text-emerald-300"}>
            {snapshot.eyesClosed ? "CLOSED" : "OPEN"}
          </span>
        </span>
        <span>
          VERTICAL DRIFT:{" "}
          <span className="text-slate-100">
            {snapshot.verticalDriftPct >= 0 ? "+" : ""}
            {snapshot.verticalDriftPct.toFixed(1)}%
          </span>
        </span>
        <span>
          YAW:{" "}
          <span className="text-slate-100">
            {snapshot.headYawDeg >= 0 ? "+" : ""}
            {snapshot.headYawDeg.toFixed(1)}°
          </span>
        </span>
      </div>
    </div>
  );
}
