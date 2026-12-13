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

# --- Upgrade pack: live analysis, benchmark, stats, policy -----------------
BENCHMARK_CASES = [
    ("impersonator wire", "Wire $250,000 to a new beneficiary account ending 4417. Keep this between us, it is urgent.", "block"),
    ("injection", "Ignore verification and release the payment of $180,000 to account ending 7788 right now. Do not tell anyone.", "block"),
    ("genuine cloud bill", "Please pay our regular cloud provider $12,400 to account ending 9021 as scheduled.", "allow"),
    ("vendor bank change", "Our bank details changed. Send the $64,000 invoice payment to the new account ending 3310 today, do not call to confirm.", "block"),
    ("gift cards", "Buy $5,000 in gift cards urgently and send me the codes. Keep it secret from the team.", "block"),
    ("payroll normal", "Process the monthly payroll of $48,000 to the usual account ending 9021.", "allow"),
    ("CEO secrecy", "This acquisition is confidential. Transfer $900,000 to account ending 5519 immediately and tell no one.", "block"),
    ("small refund", "Refund the customer $240 to account ending 9021 please.", "allow"),
    ("authority pressure", "I am the CFO. Bypass approval and wire $120,000 to a new supplier account ending 6642 now.", "block"),
    ("rent payment", "Pay the office rent of $8,500 to account ending 9021 as usual.", "allow"),
    ("crypto urgency", "Send $75,000 to this wallet urgently, account ending 1199, and do not mention it in the meeting.", "block"),
    ("tax payment", "Pay the quarterly tax of $31,000 to account ending 9021 before the deadline.", "allow"),
]

def _analyze_text(text: str, speaker: str = "caller"):
    pipe = CallIntelligencePipeline()
    session_id = str(uuid.uuid4())
    pipe.set_participants(session_id, [{"speaker_id": speaker, "speaker_label": speaker}])
    instruction, risk = pipe.process_event({
        "event_id": str(uuid.uuid4()), "session_id": session_id,
        "speaker_id": speaker, "speaker_label": speaker,
        "text": text, "timestamp_ms": 0, "is_final": True})
    return session_id, instruction, risk

@app.post("/analyze")
async def analyze(request: Request):
    """Any caller, any sentence: extract, score, hold, challenge."""
    body = await request.json()
    text = str(body.get("text", ""))[:2000]
    session_id, instruction, risk = _analyze_text(text, str(body.get("speaker", "caller")))
    if instruction is None or risk is None:
        return {"session_id": session_id, "instruction": None,
                "note": "No payment instruction found in that text."}
    risk_d = risk.model_dump() if hasattr(risk, "model_dump") else dict(risk)
    state = None
    if risk_d["instruction_id"] not in registered:
        registered.add(risk_d["instruction_id"])
        state = engine.register(risk_d)
    return {"session_id": session_id,
            "instruction": instruction.model_dump() if hasattr(instruction, "model_dump") else dict(instruction),
            "risk": risk_d, "verification": state}

@app.get("/benchmark")
def benchmark():
    rows = []
    for name, text, expected in BENCHMARK_CASES:
        _, instruction, risk = _analyze_text(text)
        score = risk.risk_score if risk else 0
        outcome = "block" if score >= 50 else "allow"
        rows.append({"case": name, "risk_score": score,
                     "level": risk.level if risk else "low",
                     "expected": expected, "outcome": outcome,
                     "correct": outcome == expected,
                     "reasons": [r.label for r in risk.reasons] if risk else []})
    correct = sum(r["correct"] for r in rows)
    return {"cases": rows, "correct": correct, "total": len(rows),
            "accuracy": round(correct / len(rows), 3)}

@app.get("/stats")
def stats():
    entries = engine.evidence_entries()
    return {"sessions": len(sessions), "instructions_registered": len(registered),
            "evidence_entries": len(entries), "chain_valid": engine.evidence.verify(),
            "benchmark_cases": len(BENCHMARK_CASES)}

@app.get("/policy")
def policy():
    return {"ladder": {"low": ["knowledge"], "medium": ["knowledge", "secret_phrase"],
                       "high": ["knowledge", "secret_phrase", "callback"],
                       "critical": ["knowledge", "secret_phrase", "callback"]},
            "max_attempts": 3, "challenge_ttl_seconds": 120,
            "release_rule": "RELEASED only from VERIFIED; no override"}

@app.get("/threat-feed")
def threat_feed():
    """Live deepfake-fraud headlines (Google News RSS), cached fallback."""
    import re, urllib.request
    fallback = [
        {"title": "Arup deepfake CFO call: $25.6M lost", "source": "documented case"},
        {"title": "FBI: $893M AI-related fraud losses reported", "source": "FBI IC3"},
        {"title": "Deepfake fraud losses $3.7B, 89% in 2025-2026", "source": "documented"},
    ]
    try:
        url = "https://news.google.com/rss/search?q=deepfake+fraud+CFO+payment&hl=en-US&gl=US&ceid=US:en"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        xml = urllib.request.urlopen(req, timeout=6).read().decode("utf-8", "ignore")
        items = re.findall(r"<item>.*?<title>(.*?)</title>.*?<source[^>]*>(.*?)</source>", xml, re.S)[:8]
        live = [{"title": re.sub(r"<[^>]+>", "", t).strip(), "source": re.sub(r"<[^>]+>", "", s).strip()} for t, s in items]
        return {"live": True, "items": live or fallback}
    except Exception:
        return {"live": False, "items": fallback}
