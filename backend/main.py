"""Aegis backend — Call Intelligence + Verification Engine, fully wired.

SSE stream replays the seeded scenario through the real Call Intelligence
pipeline; every extracted payment is registered with the Verification
Engine (starts HELD) and its state is emitted as a verification event.
Release only from VERIFIED. See CONTRACTS.md.
"""
import asyncio
import json
import uuid
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from app.call_intelligence import CallIntelligencePipeline
from app.verification import VerificationEngine

engine = VerificationEngine()
registered: set[str] = set()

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
async def stream(session_id: str, request: Request):
    """SSE: real scenario replay -> transcript/instruction/risk/verification."""
    scenario = request.query_params.get(
        "scenario", sessions.get(session_id, {}).get("scenario", "impersonator"))
    speed = max(0.1, min(20.0, float(request.query_params.get("speed", "1"))))

    async def gen():
        pipe = CallIntelligencePipeline()
        try:
            async for kind, payload in pipe.stream_scenario(
                    scenario, session_id, time_scale=1.0 / speed):
                yield f"event: {kind}\ndata: {json.dumps(payload)}\n\n"
                if kind == "risk" and payload["instruction_id"] not in registered:
                    registered.add(payload["instruction_id"])
                    state = engine.register(payload)
                    yield f"event: verification\ndata: {json.dumps(state)}\n\n"
        except Exception as exc:  # unknown scenario etc: say so, stay held
            yield f"event: error\ndata: {json.dumps({'error': str(exc)})}\n\n"
        yield f"event: call_ended\ndata: {json.dumps({'session_id': session_id})}\n\n"
        while True:
            yield ": heartbeat\n\n"
            await asyncio.sleep(15)

    return StreamingResponse(gen(), media_type="text/event-stream")


@app.post("/sessions/{session_id}/risk-assessments")
async def register_risk(session_id: str, request: Request):
    """Call Intelligence posts each RiskAssessment here; payment starts HELD."""
    risk = await request.json()
    risk["session_id"] = session_id
    if risk.get("instruction_id") in registered:
        return engine.state(risk["instruction_id"])
    try:
        state = engine.register(risk)
        registered.add(risk["instruction_id"])
        return state
    except (KeyError, ValueError) as exc:
        return {"error": str(exc), "status": "HELD"}


@app.post("/instructions/{instruction_id}/verify")
async def verify_instruction(instruction_id: str):
    try:
        return engine.start_verification(instruction_id)
    except KeyError:
        return {"instruction_id": instruction_id, "status": "HELD",
                "note": "unknown instruction; register its RiskAssessment first"}


@app.post("/challenges/{challenge_id}/answer")
async def answer_challenge(challenge_id: str, request: Request):
    body = await request.json() if await request.body() else {}
    result = engine.answer(challenge_id, body.get("answer", ""))
    if result.get("status") == "VERIFIED":
        # The one release path, taken automatically once identity is proven.
        result = {**result, **engine.release(result["instruction_id"])}
    return result


@app.get("/sessions/{session_id}/evidence")
def evidence(session_id: str):
    return {"session_id": session_id, "entries": engine.evidence_entries(),
            "chain_valid": engine.evidence.verify()}
