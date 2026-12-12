# Aegis frontend (Product Experience)

React + Vite + Tailwind. Runs fully on mock data with no backend; switching to the real API changes no component props.

```bash
npm install
npm run dev            # http://localhost:5173 (mock data)
npm test               # unit tests: release guard, highlighter, engine port, routes
npm run build:demo     # dist-demo/index.html: one self-contained file, mock data
npm run test:e2e       # plays both scenarios in headless Chrome (needs build + build:demo)
```

## Screens and routes (hash routes, any static host)
| Route | Screen |
|---|---|
| `#start` | Scenario picker |
| `#impersonator`, `#genuine` | Call room: tiles + badges, Aegis tile, live transcript, payment ticket, freeze band, challenge sheet |
| `#impersonator-evidence` | Evidence report: outcome, reasons, steps, timeline, hash-chained ledger; print/PDF, JSON |

Press **P** in a call for presenter controls: fill the right or wrong answer, drop the stream for 5 s, restart.

## Mock vs live
| | How |
|---|---|
| Mock (default) | `src/api/mock/`: plays `scenarios/*.json` with the Call Intelligence mock risk values (82 → 95), and runs a browser port of `backend/app/verification/engine.py` (same policy, prompts, answers, 3 attempts, 120 s expiry, hash chain) |
| Live | `?mode=live&api=https://your-backend` or env `VITE_API_MODE=live VITE_API_BASE=/api`. Dev proxy maps `/api/*` to `localhost:8000/*` |

Other URL options: `speed=2` (mock playback speed), `autoverify=4000` (ms before Aegis starts verification; `-1` = manual), `presenter=1`, `host=sara`.

## What the frontend consumes
- **SSE** `GET /sessions/{id}/stream`, named events: `transcript`, `instruction`, `risk`, `verification`, plus optional `annotation` (highlight spans), `flagged` and `call_ended`. Unnamed `{type, payload}` messages also work.
- **HTTP**: `POST /sessions {scenario}`, `POST /instructions/{id}/verify`, `POST /challenges/{id}/answer {answer}`, `GET /sessions/{id}/evidence`.
- Verification state is merged from SSE *and* HTTP responses. The challenge object comes from the verify/answer responses.

## Safety rules enforced in the UI
- **Release guard** (`state/sessionReducer.js`): RELEASED is never shown unless a VERIFIED step is on record for that instruction. A stray RELEASED is refused on screen and logged. BLOCKED/RELEASED are final.
- **Transcript is untrusted**: it is rendered as React text nodes only, never as HTML.
- Typed answers are never stored or exported, only matched / not matched.
- **Calm language** throughout: "Unverified", "Verification not completed", "not an accusation".

## Requests for the team lead (no contract change needed)
1. `/challenges/{id}/answer` merges VERIFIED into the release response, so clients never get a separate VERIFIED state. The UI handles it: it records VERIFIED from `accepted: true` + `released: true`. A cleaner fix is to also emit `verification` SSE events for each `_transition`.
2. The `main.py` stream is still the stub. At the Saturday-evening checkpoint, emit `ci.stream_scenario(...)` events plus `engine.register()` results as `verification`.
3. When the client's challenge countdown ends, it POSTs an empty answer so the engine's own expiry check decides. A 1.5 s grace absorbs clock skew.
4. The total number of steps comes from the same POLICY table as the engine. If the policy changes, update `src/api/mock/verificationEngine.js`.

## Deploy
- `vercel.json` / `netlify.toml` build `dist/`. Set `VITE_API_MODE=live` and `VITE_API_BASE=<backend url>` for a live deploy, and allow that origin in the backend's CORS (it is `*` today).
- `dist-demo/index.html` is a single file on mock data and can be hosted anywhere.
