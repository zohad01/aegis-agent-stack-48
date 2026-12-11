"""Aegis backend skeleton — mock endpoints in exact contract format.

Person 1 builds backend/app/call_intelligence/, Person 2 builds
backend/app/verification/. Replace mocks with real modules at the
Saturday checkpoints without changing endpoint shapes. See CONTRACTS.md.
"""
import asyncio
import json
import uuid
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

app = FastAPI(title="Aegis API")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)

sessions: dict[str, dict] = {}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@app.get("/health")
def health():
    return {"status": "ok", "service": "aegis-backend"}


@app.post("/sessions")
async def create_session(request: Request):
    body = await request.json() if await request.body() else {}
    session_id = str(uuid.uuid4())
    sessions[session_id] = {"scenario": body.get("scenario", "impersonator"), "events": []}
    return {"session_id": session_id, "created_at": now_iso()}


@app.post("/sessions/{session_id}/transcript-events")
async def add_transcript_event(session_id: str, request: Request):
    event = await request.json()
    event.setdefault("event_id", str(uuid.uuid4()))
    event["session_id"] = session_id
    sessions.setdefault(session_id, {"events": []})["events"].append(event)
    return {"accepted": True, "event_id": event["event_id"]}


@app.get("/sessions/{session_id}/stream")
async def stream(session_id: str):
    """SSE mock: emits one example of each contract type, then heartbeats."""
    async def gen():
        samples = [
            ("transcript", {"event_id": str(uuid.uuid4()), "session_id": session_id,
                            "speaker_id": "daniel", "speaker_label": "Daniel (CFO)",
                            "text": "I need 250,000 dollars wired urgently, keep this confidential.",
                            "timestamp_ms": 6000, "is_final": True}),
            ("risk", {"session_id": session_id, "instruction_id": "ins-1", "risk_score": 87,
                      "level": "critical",
                      "reasons": [{"code": "new_beneficiary", "label": "New beneficiary", "weight": 25},
                                  {"code": "urgency", "label": "Urgent pressure", "weight": 20},
                                  {"code": "secrecy", "label": "Secrecy requested", "weight": 22},
                                  {"code": "amount", "label": "Amount above threshold", "weight": 20}]}),
            ("verification", {"session_id": session_id, "instruction_id": "ins-1",
                              "status": "HELD", "challenge_step": 0, "updated_at": now_iso()}),
        ]
        for kind, payload in samples:
            yield f"event: {kind}\ndata: {json.dumps(payload)}\n\n"
            await asyncio.sleep(1)
        while True:
            yield ": heartbeat\n\n"
            await asyncio.sleep(15)

    return StreamingResponse(gen(), media_type="text/event-stream")


@app.post("/instructions/{instruction_id}/verify")
async def verify_instruction(instruction_id: str):
    return {"instruction_id": instruction_id, "status": "CHALLENGING", "challenge_step": 1,
            "challenge": {"type": "knowledge", "prompt": "Mock challenge — Verification Engine replaces this."}}


@app.post("/challenges/{challenge_id}/answer")
async def answer_challenge(challenge_id: str, request: Request):
    body = await request.json() if await request.body() else {}
    return {"challenge_id": challenge_id, "accepted": False,
            "note": "Mock — Verification Engine decides. Payment stays HELD."}


@app.get("/sessions/{session_id}/evidence")
def evidence(session_id: str):
    return {"session_id": session_id, "entries": [], "note": "Hash-chained log arrives with Verification Engine."}
