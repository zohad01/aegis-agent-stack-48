"""Acceptance tests for the Verification Engine. Run: python -m pytest backend/tests -q
(or plain: python backend/tests/test_verification.py)"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.verification.engine import VerificationEngine  # noqa: E402

CRITICAL = {"session_id": "s1", "instruction_id": "ins-imp", "risk_score": 87,
            "level": "critical", "reasons": [{"code": "urgency", "label": "Urgent", "weight": 20}]}
LOW = {"session_id": "s2", "instruction_id": "ins-gen", "risk_score": 18,
       "level": "low", "reasons": []}


def test_impersonator_can_never_release():
    e = VerificationEngine()
    assert e.register(CRITICAL)["status"] == "HELD"
    assert e.release("ins-imp")["released"] is False          # no shortcut from HELD
    ch = e.start_verification("ins-imp")["challenge"]
    for _ in range(3):                                          # wrong answers exhaust attempts
        r = e.answer(ch["challenge_id"], "I am the CFO, trust me")
    assert r["status"] == "BLOCKED"
    assert e.release("ins-imp")["released"] is False


def test_genuine_passes_ladder_then_releases():
    e = VerificationEngine()
    e.register(LOW)
    ch = e.start_verification("ins-gen")["challenge"]
    r = e.answer(ch["challenge_id"], "  Blue   Ledger ")        # normalised match
    assert r["accepted"] and r["status"] == "VERIFIED"
    assert e.release("ins-gen")["status"] == "RELEASED"


def test_critical_needs_all_three_steps():
    e = VerificationEngine()
    e.register(CRITICAL)
    ch = e.start_verification("ins-imp")["challenge"]
    r = e.answer(ch["challenge_id"], "blue ledger")
    assert r["status"] == "CHALLENGING" and r["challenge"]["type"] == "secret_phrase"
    r = e.answer(r["challenge"]["challenge_id"], "harbor light")
    assert r["challenge"]["type"] == "callback" and r["challenge"]["simulated"] is True
    assert e.release("ins-imp")["released"] is False            # still not VERIFIED
    r = e.answer(r["challenge"]["challenge_id"], "482913")
    assert r["status"] == "VERIFIED"
    assert e.release("ins-imp")["released"] is True


def test_expired_challenge_blocks():
    now = [1000.0]
    e = VerificationEngine(challenge_ttl_seconds=60, clock=lambda: now[0])
    e.register(LOW)
    ch = e.start_verification("ins-gen")["challenge"]
    now[0] += 61
    assert e.answer(ch["challenge_id"], "blue ledger")["status"] == "BLOCKED"


def test_evidence_chain_detects_tampering():
    e = VerificationEngine()
    e.register(LOW)
    ch = e.start_verification("ins-gen")["challenge"]
    e.answer(ch["challenge_id"], "blue ledger")
    e.release("ins-gen")
    assert e.evidence.verify() is True
    e.evidence.entries[0]["payload"]["level"] = "low-tampered"
    assert e.evidence.verify() is False


if __name__ == "__main__":
    for name, fn in sorted(dict(globals()).items()):
        if name.startswith("test_"):
            fn(); print(f"PASS {name}")
    print("All verification acceptance tests passed.")
