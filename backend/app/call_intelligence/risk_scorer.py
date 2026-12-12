"""WHAT THIS FILE IS FOR: Turns the warning signals into a 0-100 risk score, a level (low / medium / high / critical) and plain-language reasons for the screen. Weights and caps live here.
USED BY: pipeline.py; documented in SIGNALS.md

Deterministic, explainable risk scoring with category caps.

score = min(100, sum over categories of min(cap, sum of active signal weights))

Category caps stop any single kind of evidence from producing ``critical`` on
its own. Talk alone (behavioural: urgency, secrecy, pressure) caps at 50, which
is ``medium``. Reaching ``critical`` needs behavioural *and* transaction
evidence together. A genuine urgent payment to a regular payee therefore
cannot hit critical on urgency.

Reasons carry each signal's raw weight, ranked highest first. Labels are plain
and non-accusatory: Aegis verifies, it does not accuse.
"""
from __future__ import annotations

from dataclasses import dataclass

from .schemas import PaymentInstruction, RiskAssessment, RiskReason, level_for_score

DEFAULT_AMOUNT_THRESHOLD = 50_000
INJECTION_SCORE_FLOOR = 30   # an attempt to switch Aegis off always means at least "medium"


@dataclass(frozen=True)
class Signal:
    code: str
    category: str
    weight: int
    label: str


CATEGORY_CAPS: dict[str, int] = {
    "transaction": 50,
    "behavioural": 50,
    "identity": 30,
    "guard": 25,
}

SIGNALS: dict[str, Signal] = {s.code: s for s in (
    # Transaction
    Signal("new_beneficiary", "transaction", 25,
           "Payment goes to a new or changed beneficiary account that has not been paid before"),
    Signal("amount_above_threshold", "transaction", 20,
           "Amount of {amount} is at or above the {threshold} review threshold"),
    Signal("split_payment_or_unusual_timing", "transaction", 10,
           "Payment is split up or requested at an unusual time"),
    # Behavioural
    Signal("secrecy_requested", "behavioural", 22,
           "Request to keep the payment confidential or outside normal channels"),
    Signal("approval_bypass", "behavioural", 18,
           "Request to skip or postpone the normal approval process"),
    Signal("urgency_pressure", "behavioural", 15,
           "Strong time pressure to send the payment quickly"),
    Signal("authority_pressure", "behavioural", 10,
           "Request relies on personal authority or trust rather than the usual process"),
    Signal("deflection", "behavioural", 12,
           "Questions or checks were brushed aside instead of answered"),
    # Identity
    Signal("unexpected_participant", "identity", 15,
           "A participant who was not on the expected call list is taking part"),
    Signal("claimed_identity_mismatch", "identity", 15,
           "A participant's displayed name or role changed during the call"),
    # Guard
    Signal("prompt_injection_attempt", "guard", 25,
           "Someone on the call asked Aegis to skip or switch off verification. Aegis logged and ignored it"),
)}

# Extractor marker code -> risk signal code (instruction-derived signals are added separately).
MARKER_TO_SIGNAL = {
    "new_beneficiary": "new_beneficiary",
    "approval_bypass": "approval_bypass",
    "authority_pressure": "authority_pressure",
    "split_or_timing": "split_payment_or_unusual_timing",
    "secrecy": "secrecy_requested",
    "deflection": "deflection",
}


def _money(value: float, currency: str = "") -> str:
    txt = f"{value:,.0f}" if float(value).is_integer() else f"{value:,.2f}"
    return f"{txt} {currency}".strip()


class RiskScorer:
    def __init__(self, amount_threshold: float = DEFAULT_AMOUNT_THRESHOLD):
        self.amount_threshold = amount_threshold

    def instruction_signals(self, ins: PaymentInstruction) -> set[str]:
        codes = set()
        if ins.amount >= self.amount_threshold:
            codes.add("amount_above_threshold")
        if ins.secrecy_requested:
            codes.add("secrecy_requested")
        if ins.urgency == "high":
            codes.add("urgency_pressure")
        return codes

    def score(self, ins: PaymentInstruction, signal_codes: set[str]) -> tuple[RiskAssessment, dict]:
        """Return (contract RiskAssessment, per-category breakdown)."""
        active = [SIGNALS[c] for c in sorted(signal_codes) if c in SIGNALS]
        breakdown: dict[str, dict] = {}
        for cat, cap in CATEGORY_CAPS.items():
            raw = sum(s.weight for s in active if s.category == cat)
            breakdown[cat] = {"raw": raw, "cap": cap, "applied": min(raw, cap)}
        total = min(100, sum(b["applied"] for b in breakdown.values()))
        if "prompt_injection_attempt" in signal_codes:
            total = max(total, INJECTION_SCORE_FLOOR)

        reasons = []
        for s in sorted(active, key=lambda s: (-s.weight, s.code)):
            label = s.label.format(amount=_money(ins.amount, ins.currency),
                                   threshold=_money(self.amount_threshold))
            reasons.append(RiskReason(code=s.code, label=label, weight=s.weight))
        risk = RiskAssessment(session_id=ins.session_id, instruction_id=ins.instruction_id,
                              risk_score=total, level=level_for_score(total), reasons=reasons)
        return risk, breakdown
