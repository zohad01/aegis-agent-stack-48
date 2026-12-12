"""Aegis Verification Engine (Person 2 module).

Core guarantee: exactly ONE path to RELEASED — HELD -> CHALLENGING ->
VERIFIED -> RELEASED. There is no admin override and no shortcut method.
A failed, expired, or exhausted challenge leaves the payment BLOCKED.

Contract shapes (CONTRACTS.md) are emitted exactly:
VerificationState {session_id, instruction_id, status, challenge_step, updated_at}

Demo challenge answers are defaults for the seeded scenarios only and are
constructor-configurable. The callback step is simulated and labelled as such.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

# Policy: risk level -> ordered challenge ladder steps required.
POLICY = {
    "low": ["knowledge"],
    "medium": ["knowledge", "secret_phrase"],
    "high": ["knowledge", "secret_phrase", "callback"],
    "critical": ["knowledge", "secret_phrase", "callback"],
}

CHALLENGE_PROMPTS = {
    "knowledge": "Knowledge check: what is the internal codename of this quarter's finance project?",
    "secret_phrase": "Say the pre-agreed secret phrase for payment approvals.",
    "callback": "Simulated out-of-band callback: enter the 6-digit code sent to the known number on file.",
}

# Seeded-demo answers (change via constructor for anything beyond the demo).
DEMO_ANSWERS = {
    "knowledge": "blue ledger",
    "secret_phrase": "harbor light",
    "callback": "482913",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalise(text: str) -> str:
    return re.sub(r"\s+", " ", str(text).strip().lower())


@dataclass
class _Instruction:
    session_id: str
    instruction_id: str
    risk_level: str
    status: str = "HELD"
    challenge_step: int = 0
    attempts_on_step: int = 0
    challenge_id: str | None = None
    challenge_expires_at: float | None = None


@dataclass
class EvidenceLog:
    """Append-only hash-chained log; tampering with any entry breaks verify()."""
    entries: list[dict] = field(default_factory=list)

    def append(self, kind: str, payload: dict) -> dict:
        prev = self.entries[-1]["hash"] if self.entries else "GENESIS"
        entry = {"seq": len(self.entries), "kind": kind, "payload": payload,
                 "prev_hash": prev, "at": _now_iso()}
        entry["hash"] = hashlib.sha256(
            json.dumps(entry, sort_keys=True).encode()).hexdigest()
        self.entries.append(entry)
        return entry

    def verify(self) -> bool:
        prev = "GENESIS"
        for entry in self.entries:
            if entry["prev_hash"] != prev:
                return False
            body = {k: v for k, v in entry.items() if k != "hash"}
            if hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest() != entry["hash"]:
                return False
            prev = entry["hash"]
        return True


class VerificationEngine:
    def __init__(self, answers: dict | None = None, max_attempts: int = 3,
                 challenge_ttl_seconds: float = 120, clock=time.time):
        self.answers = {**DEMO_ANSWERS, **(answers or {})}
        self.max_attempts = max_attempts
        self.ttl = challenge_ttl_seconds
        self.clock = clock
        self._instructions: dict[str, _Instruction] = {}
        self.evidence = EvidenceLog()

    # -- state emission -------------------------------------------------
    def _state(self, ins: _Instruction) -> dict:
        return {"session_id": ins.session_id, "instruction_id": ins.instruction_id,
                "status": ins.status, "challenge_step": ins.challenge_step,
                "updated_at": _now_iso()}

    def _transition(self, ins: _Instruction, status: str, why: str) -> dict:
        ins.status = status
        state = self._state(ins)
        self.evidence.append("state_change", {**state, "why": why})
        return state

    # -- lifecycle ------------------------------------------------------
    def register(self, risk: dict) -> dict:
        """Register a PaymentInstruction + its RiskAssessment. Starts HELD."""
        level = risk.get("level", "critical")
        if level not in POLICY:
            raise ValueError(f"unknown risk level: {level}")
        ins = _Instruction(session_id=risk["session_id"],
                           instruction_id=risk["instruction_id"], risk_level=level)
        self._instructions[ins.instruction_id] = ins
        self.evidence.append("risk_assessment", json.loads(json.dumps(risk)))
        return self._transition(ins, "HELD", "payment instruction held pending verification")

    def start_verification(self, instruction_id: str) -> dict:
        ins = self._get(instruction_id)
        if ins.status != "HELD":
            return {**self._state(ins), "challenge": None,
                    "note": f"cannot start verification from {ins.status}"}
        return self._issue_challenge(ins)

    def answer(self, challenge_id: str, answer_text: str) -> dict:
        ins = next((i for i in self._instructions.values()
                    if i.challenge_id == challenge_id), None)
        if ins is None or ins.status != "CHALLENGING":
            return {"challenge_id": challenge_id, "accepted": False,
                    "note": "no active challenge with that id; payment state unchanged"}
        step = POLICY[ins.risk_level][ins.challenge_step]
        if self.clock() > (ins.challenge_expires_at or 0):
            self.evidence.append("challenge_expired", {"instruction_id": ins.instruction_id, "step": step})
            state = self._transition(ins, "BLOCKED", "challenge expired; payment stays blocked")
            return {"challenge_id": challenge_id, "accepted": False, **state}
        accepted = _normalise(answer_text) == _normalise(self.answers[step])
        self.evidence.append("challenge_answer",
                             {"instruction_id": ins.instruction_id, "step": step,
                              "accepted": accepted})
        if not accepted:
            ins.attempts_on_step += 1
            if ins.attempts_on_step >= self.max_attempts:
                state = self._transition(ins, "BLOCKED", "challenge attempts exhausted")
                return {"challenge_id": challenge_id, "accepted": False, **state}
            return {"challenge_id": challenge_id, "accepted": False,
                    "attempts_remaining": self.max_attempts - ins.attempts_on_step,
                    **self._state(ins)}
        ins.challenge_step += 1
        ins.attempts_on_step = 0
        if ins.challenge_step >= len(POLICY[ins.risk_level]):
            state = self._transition(ins, "VERIFIED", "all required challenges passed")
            return {"challenge_id": challenge_id, "accepted": True, **state}
        nxt = self._issue_challenge(ins)
        return {"challenge_id": challenge_id, "accepted": True, **nxt}

    def release(self, instruction_id: str) -> dict:
        """The ONLY release path: from VERIFIED. Anything else is refused."""
        ins = self._get(instruction_id)
        if ins.status != "VERIFIED":
            self.evidence.append("release_refused",
                                 {"instruction_id": instruction_id, "from_status": ins.status})
            return {**self._state(ins), "released": False,
                    "note": "release refused: verification has not passed"}
        state = self._transition(ins, "RELEASED", "verified identity; payment released")
        return {**state, "released": True}

    # -- internals --------------------------------------------------------
    def _issue_challenge(self, ins: _Instruction) -> dict:
        step = POLICY[ins.risk_level][ins.challenge_step]
        ins.challenge_id = str(uuid.uuid4())
        ins.challenge_expires_at = self.clock() + self.ttl
        state = self._transition(ins, "CHALLENGING", f"challenge issued: {step}")
        return {**state, "challenge": {
            "challenge_id": ins.challenge_id, "type": step,
            "prompt": CHALLENGE_PROMPTS[step],
            "simulated": step == "callback",
            "attempts_remaining": self.max_attempts,
            "expires_in_seconds": self.ttl}}

    def _get(self, instruction_id: str) -> _Instruction:
        if instruction_id not in self._instructions:
            raise KeyError(f"unknown instruction: {instruction_id}")
        return self._instructions[instruction_id]

    def state(self, instruction_id: str) -> dict:
        return self._state(self._get(instruction_id))

    def evidence_entries(self) -> list[dict]:
        return list(self.evidence.entries)
