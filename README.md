# 🛡️ Aegis — Guardian Agent Against Deepfake Impersonation Fraud

**Aegis verifies. It does not accuse.**

Aegis joins live calls where money moves, verifies participants, challenges suspicious ones
with checks an impersonator cannot pass, and **freezes payment instructions until identity is
proven**. Detectors guess if a face is fake; Aegis makes the person prove who they are —
and holds the money until they do.

Built for **Agent Stack 48** (lablab) by team **Code_Warriors**.
Tracks: Specialized AI Agents (primary), Human+Tech Week.

## The problem
Documented deepfake fraud losses reached **$3.7B**, with 89% in 2025–2026. Live deepfake
video calls average about **$14.5M lost per incident**; one company lost about **$25.6M**
after a single call with a deepfake CFO. Passive detectors warn after the fact. Aegis is
present in the call with authority to interrupt, challenge, and block.

## What is real vs simulated
- **Real:** risk scoring engine, challenge ladder, hold/release state machine (exactly one
  release path: verification passed), hash-chained evidence log.
- **Simulated:** call room participants, seeded transcripts, out-of-band callback.
- We never claim perfect deepfake detection — even a perfect deepfake fails verification.

## Run it
Backend:
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
Frontend:
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173

## Team & modules
| Role | Owns |
|---|---|
| Person 1 — Call Intelligence | `backend/app/call_intelligence/` |
| Person 2 — Team Lead & Verification Engine | `backend/app/verification/` |
| Person 3 — Product Experience | `frontend/` |
| Person 4 — Demo & Submission | scenarios, benchmark, video, submission |

**Read [CONTRACTS.md](CONTRACTS.md) before writing any code.** Formats and endpoints there are law.

## Sponsor integrations
- **Wellknown**: `wellknown.json` lists the Aegis MCP server (5 tools) for the Wellknown index; `backend/mcp_server.py` is the server other agents call.
- **BoxLite / Sandcovery**: `backend/Dockerfile` deploys the FastAPI backend as a container with HTTPS preview; frontend deploys on Vercel.
- **Native.Builder**: not used; the frontend is hand-built React.
