# PulseRoom

**Privacy-first, real-time biomechanical posture, ocular-fatigue monitoring, and AI ergonomics coaching** — built for the **STEM For Tomorrow** hackathon (**Biology & Healthcare** + **Computer Science & Artificial Intelligence** tracks).

PulseRoom is a dedicated full-stack web platform (**React + Vite + Express**) designed for students, researchers, and everyday desk workers who spend hours focused on screens. All video and geometric analysis runs strictly in browser memory — **zero camera frames are ever stored or uploaded**.

---

## Problem Statement

Long study, research, and computer sessions create two quiet physiological risks:

1. **Forward-Head Posture & Cervical Strain:** As attention narrows, the head drifts forward and downward relative to the shoulders, increasing sustained load on the cervical spine and upper trapezius muscles.
2. **Digital Eye Strain & Drowsiness:** Intense screen focus suppresses spontaneous blinking (often dropping below 10 blinks per minute), drying the tear film and masking prolonged eyelid closures (PERCLOS).

Most ergonomics apps rely on blind timers or upload sensitive webcam video to remote servers. **PulseRoom** continuously measures real biomechanical and ocular metrics locally on-device and sends **only lightweight numeric telemetry** when the user requests a personalized 60-second AI micro-break.

---

## STEM Biomechanical & Ocular Math

### 1. Posture Geometry Score (`0–100`)
Measured relative to a user-calibrated **3-second neutral baseline** $(\text{pitch}_0, \text{roll}_0, y_0, h_0)$:

$$\text{Score} = \text{clamp}\!\Big(100 - 1.9\,\max(0, |\Delta\text{pitch}| - 2.5) - 2.1\,\max(0, |\Delta\text{roll}| - 2.0) - 1.6\,\max(0, \text{drift\%} - 2.0) - 1.2\,\max(0, \text{zoom\%} - 4.0),\; 0,\; 100\Big)$$

- **Forward-Head Slouch Alert:** `postureScore < 65` sustained for `>= 20 seconds`.
- **Sustained Head Tilt Alert:** `|headRollDeg| > 10°` sustained for `>= 15 seconds`.

### 2. Blink-Rate Sliding Window (Hysteresis Detector)
Using average eye-open probability $p_{\text{eye}} = (p_L + p_R)/2$:

- State transitions `OPEN → CLOSED` when $p_{\text{eye}} < 0.25$
- State transitions `CLOSED → OPEN` when $p_{\text{eye}} > 0.65$ (ignoring noise bursts $< 40\text{ms}$)
- **Rolling BPM:** blink count over the trailing 60-second sliding window.
- **Digital Eye Strain Risk:** flagged whenever `blinksPerMin < 10 BPM`.

### 3. PERCLOS (Percentage of Eyelid Closure)
$$\text{PERCLOS} = \frac{\text{frames with } p_{\text{eye}} < 0.20 \text{ and closure} > 420\text{ms}}{N_{60\text{s}}} \times 100\%$$

Normal brief blinks ($\le 420\text{ms}$) are explicitly excluded so healthy blinking never triggers false drowsiness warnings. Values $\ge 12\%$ raise a drowsiness alert.

---

## Architecture Diagram

```text
+-------------------------------------------------------------------+
| React + Vite Web Client (src/)                                    |
|   Live Monitor  |  AI Micro-Break Coach  |  Session Analytics     |
|   • 100% On-Device HUD & Simulated Scenarios                      |
|   • Circular SVG Gauges & 4-4-6 Radial Breathing Orb              |
+------------------------------+------------------------------------+
                               |
          +--------------------+--------------------+
          |                                         |
          v                                         v
+-------------------------------+   +-------------------------------+
| Biomechanical Telemetry Core  |   | Express Coaching API          |
| (src/core/telemetry/)         |   | (server.ts)                   |
| • 3s Neutral Baseline Lock    |   | • POST /api/coach/micro-break |
| • Pitch/Roll & Slouch Score   |   | • Rejects any image/frame key |
| • Blink Hysteresis (.25/.65)  |   | • Gemini API (store: false)   |
| • 60s Rolling BPM & PERCLOS   |   | • Structured 60s JSON plan    |
+-------------------------------+   +-------------------------------+
          ^
          | In-memory numeric landmark frames only (never uploaded)
   Browser Webcam (local canvas) / Deterministic Synthetic Stream
```

---

## Features

- **Top Status Bar:** PulseRoom brand mark, live **"100% On-Device Vision • Zero Frames Uploaded"** privacy pill, quick **"3s Calibrate"** button, and **"Simulated / Webcam"** mode toggle.
- **Live Monitor:** Sleek HUD frame with corner brackets, toggleable biomechanical landmark overlay (pitch/roll axis lines + eye-state indicators), animated circular SVG gauges for **Posture Score** and **Blink Rate (BPM)** shifting cleanly between Emerald (Optimal), Amber (Mild Drift), and Rose (Strain Alert), plus a **Live Telemetry Strip** with threshold badges.
- **AI Micro-Break Coach:** Multi-layered glowing CSS/SVG radial **Breathing Orb** synced to **Inhale (4s) • Hold (4s) • Exhale (6s)** with a circular SVG progress ring, AI-generated diagnosis, 3 interactive timed step cards, optional gentle chime cue, outbound numeric payload inspector, and an explicit offline ergonomic guide option.
- **Session Analytics:** Dual-axis smooth gradient line/area chart of Posture Score and Blink Rate with labeled axes, hover tooltip, threshold lines, and summary KPIs (**Healthy Posture %**, **Avg Blink Rate**, **Strain Alerts Prevented**, **Avg Posture Score**, **Peak PERCLOS**).
- **STEM & Tests:** Live verification panel showing green check badges for all 5 passing telemetry math tests, plus a collapsible **Biomechanical Formulas** reference card.

---

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Optional Gemini API Configuration
Set `GEMINI_API_KEY` in your server environment (or in **Settings > Secrets** when hosted in AI Studio) to enable live structured coaching via `POST /api/coach/micro-break`. Without a key, the app reports the missing key transparently and provides an explicit **Use Offline Guide** action so the 60-second Breathing Orb routine remains usable.

### Running the 5 Telemetry Verification Tests
Run the standalone deterministic test suite from your terminal:

```bash
npx tsx -e "import { runTelemetryUnitTests } from './src/core/telemetry/telemetryTests.ts'; const r = runTelemetryUnitTests(); console.table(r.map(({ suite, name, expected, actual, passed }) => ({ suite, passed, expected, actual, name }))); if (r.some(t => !t.passed)) process.exit(1);"
```

You can also click **Run All 5 Tests** directly inside the **STEM & Tests** tab of the web app.

### Build & Type Check
```bash
npm run lint
npm run build
```

---

## Acknowledgments

- **React, Vite, TypeScript, Tailwind CSS, and Lucide Icons** — Client-side web interface, interactive SVG gauges, charts, and CSS/SVG Breathing Orb.
- **Express & Node.js** — Lightweight backend API enforcing strict numeric-only payload validation and rejecting image/frame uploads.
- **Client-Side Browser Vision (`MediaDevices` + HTML5 Canvas)** — Local-only webcam centroid tracking and simulated 3D-projected biomechanical HUD visualization (zero frames leave the browser).
- **Google Gemini API (`@google/genai`)** — Structured JSON 60-second ergonomics micro-break generation using `ai.interactions.create` with `store: false` so user telemetry is never retained server-side.
- **AI Coding Tools** — Google AI Studio Build was used to assist in scaffolding, refactoring, and documenting the project architecture and verification suite.
