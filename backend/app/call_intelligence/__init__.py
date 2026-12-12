"""WHAT THIS FILE IS FOR: Package entry point. Lets other code write `from app.call_intelligence import CallIntelligencePipeline`.
USED BY: main.py (Team Lead), tests, demo.py

Aegis Call Intelligence (Person 1).

Seeded transcript stream -> payment instruction extraction -> prompt-injection
guard -> deterministic risk scoring. 100% offline, no API keys.

    from app.call_intelligence import CallIntelligencePipeline
    pipe = CallIntelligencePipeline()
    instruction, risk = pipe.process_event(transcript_event_dict)
"""
from .extractor import LLMExtraction, PaymentExtractor
from .guard import PromptInjectionGuard, detect_injection
from .pipeline import CallIntelligencePipeline, EventResult
from .risk_scorer import CATEGORY_CAPS, SIGNALS, RiskScorer
from .schemas import (
    LEVEL_BANDS,
    AssessmentDetail,
    FlaggedSpeech,
    Marker,
    PaymentInstruction,
    RiskAssessment,
    RiskReason,
    TranscriptEvent,
    level_for_score,
)
from .transcript_stream import Scenario, TranscriptPlayer, load_scenario

__all__ = [
    "CATEGORY_CAPS",
    "LEVEL_BANDS",
    "SIGNALS",
    "AssessmentDetail",
    "CallIntelligencePipeline",
    "EventResult",
    "FlaggedSpeech",
    "LLMExtraction",
    "Marker",
    "PaymentExtractor",
    "PaymentInstruction",
    "PromptInjectionGuard",
    "RiskAssessment",
    "RiskReason",
    "RiskScorer",
    "Scenario",
    "TranscriptEvent",
    "TranscriptPlayer",
    "detect_injection",
    "level_for_score",
    "load_scenario",
]
