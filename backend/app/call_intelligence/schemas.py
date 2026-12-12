"""WHAT THIS FILE IS FOR: Defines the exact data shapes from CONTRACTS.md (TranscriptEvent, PaymentInstruction, RiskAssessment). Every output of this module is checked against these.
USED BY: every other file in this folder

Exact contract shapes from CONTRACTS.md (field-for-field, no extras).

Contract models use ``extra="forbid"`` so nothing outside CONTRACTS.md can leak
into payloads sent to the frontend or to ``VerificationEngine.register``.
Enrichment for the UI / evidence report lives in separate, non-contract
dataclasses (``Marker``, ``FlaggedSpeech``, ``AssessmentDetail``).
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Literal, Union

from pydantic import BaseModel, ConfigDict, Field, model_validator

RiskLevel = Literal["low", "medium", "high", "critical"]
Urgency = Literal["low", "medium", "high"]

# Level bands (inclusive lower bounds), documented in SIGNALS.md.
LEVEL_BANDS: tuple[tuple[int, RiskLevel], ...] = ((80, "critical"), (60, "high"), (30, "medium"), (0, "low"))


def level_for_score(score: int) -> RiskLevel:
    for floor, level in LEVEL_BANDS:
        if score >= floor:
            return level
    return "low"


class _Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")

    def to_contract(self) -> dict:
        """Plain JSON-safe dict with exactly the contract fields."""
        return self.model_dump(mode="json")


class TranscriptEvent(_Contract):
    event_id: str
    session_id: str
    speaker_id: str
    speaker_label: str
    text: str
    timestamp_ms: int = Field(ge=0)
    is_final: bool = True


class PaymentInstruction(_Contract):
    instruction_id: str
    session_id: str
    amount: Union[int, float] = Field(ge=0)
    currency: str = Field(min_length=3, max_length=3)
    beneficiary_name: str | None = None
    beneficiary_account_last4: str | None = Field(default=None, pattern=r"^\d{4}$")
    urgency: Urgency = "low"
    secrecy_requested: bool = False
    source_event_id: str


class RiskReason(_Contract):
    code: str
    label: str
    weight: int = Field(ge=0, le=100)


class RiskAssessment(_Contract):
    session_id: str
    instruction_id: str
    risk_score: int = Field(ge=0, le=100)
    level: RiskLevel
    reasons: list[RiskReason] = Field(default_factory=list)

    @model_validator(mode="after")
    def _level_matches_score(self) -> "RiskAssessment":
        expected = level_for_score(self.risk_score)
        if self.level != expected:
            raise ValueError(f"level {self.level!r} does not match risk_score "
                             f"{self.risk_score} (expected {expected!r})")
        return self


# ---------------------------------------------------------------------------
# Non-contract enrichment (UI highlighting + evidence report). Never sent to
# VerificationEngine.register; exposed via CallIntelligencePipeline.explain().
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class Marker:
    """A phrase in the transcript that supports a risk signal."""
    code: str
    speaker_id: str
    event_id: str
    match: str
    excerpt: str

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class FlaggedSpeech:
    """Spoken text that tried to instruct Aegis. Logged, never obeyed."""
    session_id: str
    event_id: str
    speaker_id: str
    speaker_label: str
    timestamp_ms: int
    patterns: tuple[str, ...]
    excerpt: str
    action: str = "ignored_and_logged"

    def to_dict(self) -> dict:
        d = asdict(self)
        d["patterns"] = list(self.patterns)
        return d


@dataclass
class AssessmentDetail:
    """Explainability bundle for one instruction (UI + evidence report)."""
    instruction: dict
    risk_assessment: dict
    category_scores: dict[str, dict] = field(default_factory=dict)
    markers: list[dict] = field(default_factory=list)
    flagged_speech: list[dict] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)
