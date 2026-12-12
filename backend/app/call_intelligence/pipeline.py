"""WHAT THIS FILE IS FOR: The main front door. Connects the four parts: transcript -> extractor -> guard -> risk scorer. Team Lead calls `process_event()` from main.py.
USED BY: main.py (Team Lead), demo.py, tests

CallIntelligencePipeline: Streamer -> Extractor -> Guard -> Scorer.

    pipe = CallIntelligencePipeline()
    instruction, risk = pipe.process_event(event)   # TranscriptEvent or dict
    if risk: engine.register(risk.to_contract())    # -> HELD

All output is in exact CONTRACTS.md shapes. This module never calls the
Verification Engine and has no way to release or un-hold a payment.
"""
from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator, Callable, Iterable
from dataclasses import dataclass, field

from .extractor import LLMAssist, PaymentExtractor, find_spans
from .guard import INJECTION_PATTERNS, PromptInjectionGuard
from .risk_scorer import DEFAULT_AMOUNT_THRESHOLD, MARKER_TO_SIGNAL, RiskScorer
from .schemas import AssessmentDetail, FlaggedSpeech, PaymentInstruction, RiskAssessment, TranscriptEvent
from .transcript_stream import Scenario, TranscriptPlayer, load_scenario

log = logging.getLogger("aegis.call_intelligence.pipeline")


@dataclass
class _Session:
    roster: set[str] | None = None
    labels: dict[str, str] = field(default_factory=dict)
    session_signals: set[str] = field(default_factory=set)       # identity + guard
    signals: dict[str, set[str]] = field(default_factory=dict)   # instruction_id -> sticky codes
    risks: dict[str, RiskAssessment] = field(default_factory=dict)
    history: dict[str, list[dict]] = field(default_factory=dict)  # instruction_id -> risk snapshots
    annotations: dict[str, dict] = field(default_factory=dict)  # event_id -> highlight sidecar
    breakdowns: dict[str, dict] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)


@dataclass
class EventResult:
    """Everything one transcript event changed (for SSE fan-out)."""
    event: TranscriptEvent
    duplicate: bool = False
    flagged: FlaggedSpeech | None = None
    updates: list[tuple[PaymentInstruction, RiskAssessment]] = field(default_factory=list)
    new_instruction_ids: list[str] = field(default_factory=list)
    annotation: dict | None = None

    @property
    def primary(self) -> tuple[PaymentInstruction | None, RiskAssessment | None]:
        return self.updates[-1] if self.updates else (None, None)


class CallIntelligencePipeline:
    def __init__(self, *, amount_threshold: float = DEFAULT_AMOUNT_THRESHOLD,
                 llm_assist: LLMAssist | Callable[[str], dict] | None = None,
                 known_beneficiary_last4: Iterable[str] | None = None):
        self.extractor = PaymentExtractor(llm_assist=llm_assist)
        self.guard = PromptInjectionGuard()
        self.scorer = RiskScorer(amount_threshold=amount_threshold)
        self.known_last4 = set(known_beneficiary_last4) if known_beneficiary_last4 is not None else None
        self._sessions: dict[str, _Session] = {}

    # -- configuration ------------------------------------------------------
    def _session(self, session_id: str) -> _Session:
        return self._sessions.setdefault(session_id, _Session())

    def set_participants(self, session_id: str, participants: Iterable[dict | str]) -> None:
        """Expected roster; speakers outside it raise ``unexpected_participant``."""
        sess = self._session(session_id)
        sess.roster = set()
        for p in participants:
            pid = p if isinstance(p, str) else p["speaker_id"]
            sess.roster.add(pid)
            if not isinstance(p, str) and p.get("speaker_label"):
                sess.labels.setdefault(pid, p["speaker_label"])

    # -- core ---------------------------------------------------------------
    def process_event(self, event: TranscriptEvent | dict) -> tuple[PaymentInstruction | None, RiskAssessment | None]:
        """Returns the instruction + risk this event created or changed, else (None, None)."""
        return self.process_event_detailed(event).primary

    def process_event_detailed(self, event: TranscriptEvent | dict) -> EventResult:
        ev = event if isinstance(event, TranscriptEvent) else TranscriptEvent.model_validate(event)
        result = EventResult(event=ev)
        if not ev.is_final:                       # interim ASR text: wait for the final
            return result
        sess = self._session(ev.session_id)

        upd = self.extractor.ingest(ev)
        if upd.duplicate:
            result.duplicate = True
            return result

        result.annotation = self._annotate(sess, ev)

        # Session-level identity & guard signals (sticky).
        before = set(sess.session_signals)
        self._identity_checks(sess, ev)
        flagged = self.guard.inspect(ev)
        if flagged:
            result.flagged = flagged
            sess.session_signals.add("prompt_injection_attempt")
            sess.notes.append(f"Flagged speech at {ev.timestamp_ms} ms was logged and ignored; "
                              "it cannot change risk downward, policy, or hold state.")
        session_changed = sess.session_signals != before

        if upd.instruction is not None and upd.is_new:
            result.new_instruction_ids.append(upd.instruction.instruction_id)

        # Re-score: every instruction if a session signal changed, else the speaker's own.
        st = self.extractor.session(ev.session_id)
        targets = [i for i, owner in st.owner.items()
                   if session_changed or owner == ev.speaker_id]
        for ins_id in targets:
            ins = st.instructions[ins_id]
            risk, changed = self._rescore(sess, ins)
            if changed or (upd.instruction is not None and upd.instruction.instruction_id == ins_id):
                result.updates.append((ins, risk))
        return result

    @staticmethod
    def _annotate(sess: "_Session", ev: TranscriptEvent) -> dict:
        """UI sidecar (NOT a contract object): spans to highlight in the transcript."""
        text = ev.text[:2000]
        spans = find_spans(text)
        injection = False
        for pat in INJECTION_PATTERNS.values():
            for m in pat.finditer(text):
                injection = True
                spans.append({"kind": "injection", "start": m.start(), "end": m.end(), "text": m.group(0)})
        spans.sort(key=lambda s: (s["start"], -s["end"], s["kind"]))
        ann = {"event_id": ev.event_id, "session_id": ev.session_id, "spans": spans,
               "injection_flag": injection}
        sess.annotations[ev.event_id] = ann
        return ann

    def _identity_checks(self, sess: _Session, ev: TranscriptEvent) -> None:
        if sess.roster is not None and ev.speaker_id not in sess.roster:
            sess.session_signals.add("unexpected_participant")
        seen = sess.labels.setdefault(ev.speaker_id, ev.speaker_label)
        if seen.strip().lower() != ev.speaker_label.strip().lower():
            sess.session_signals.add("claimed_identity_mismatch")

    def _rescore(self, sess: _Session, ins: PaymentInstruction) -> tuple[RiskAssessment, bool]:
        ctx = self.extractor.owner_context(ins.session_id, ins.instruction_id)
        codes = set(self.scorer.instruction_signals(ins))
        codes |= {MARKER_TO_SIGNAL[c] for c in ctx.markers if c in MARKER_TO_SIGNAL}
        if self.extractor.account_changed(ins.session_id, ins.instruction_id):
            codes.add("new_beneficiary")
        if (self.known_last4 is not None and ins.beneficiary_account_last4
                and ins.beneficiary_account_last4 not in self.known_last4):
            codes.add("new_beneficiary")
        codes |= sess.session_signals
        # Sticky / monotonic: signals are never removed, so risk can only rise.
        sticky = sess.signals.setdefault(ins.instruction_id, set())
        sticky |= codes
        risk, breakdown = self.scorer.score(ins, sticky)
        prev = sess.risks.get(ins.instruction_id)
        if prev is not None and risk.risk_score < prev.risk_score:   # defence in depth
            log.error("Refusing to lower risk for %s (%s -> %s)", ins.instruction_id,
                      prev.risk_score, risk.risk_score)
            return prev, False
        changed = prev is None or prev.model_dump() != risk.model_dump()
        if changed:
            sess.history.setdefault(ins.instruction_id, []).append(risk.to_contract())
        sess.risks[ins.instruction_id] = risk
        sess.breakdowns[ins.instruction_id] = breakdown
        return risk, changed

    # -- read access --------------------------------------------------------
    def instructions(self, session_id: str) -> list[PaymentInstruction]:
        return self.extractor.instructions(session_id)

    def risk(self, session_id: str, instruction_id: str) -> RiskAssessment | None:
        return self._session(session_id).risks.get(instruction_id)

    def risk_history(self, session_id: str, instruction_id: str) -> list[dict]:
        """Every distinct RiskAssessment emitted for an instruction (risk meter timeline)."""
        return list(self._session(session_id).history.get(instruction_id, []))

    def annotations(self, session_id: str) -> list[dict]:
        return list(self._session(session_id).annotations.values())

    def flagged_speech(self, session_id: str) -> list[FlaggedSpeech]:
        return self.guard.flagged(session_id)

    def explain(self, session_id: str, instruction_id: str) -> dict:
        """Evidence-report bundle: contract payloads + markers + flagged speech."""
        sess = self._session(session_id)
        st = self.extractor.session(session_id)
        ins = st.instructions[instruction_id]
        ctx = self.extractor.owner_context(session_id, instruction_id)
        markers = [m.to_dict() for ms in ctx.markers.values() for m in ms
                   if m.code != "payment_intent"]
        return AssessmentDetail(
            instruction=ins.to_contract(),
            risk_assessment=sess.risks[instruction_id].to_contract(),
            category_scores=sess.breakdowns.get(instruction_id, {}),
            markers=sorted(markers, key=lambda m: m["event_id"]),
            flagged_speech=[f.to_dict() for f in self.guard.flagged(session_id)],
            notes=list(sess.notes),
        ).to_dict()

    # -- scenarios ----------------------------------------------------------
    def _prepare(self, scenario: str | Scenario, session_id: str) -> Scenario:
        sc = scenario if isinstance(scenario, Scenario) else load_scenario(scenario)
        if sc.participants:
            self.set_participants(session_id, sc.participants)
        return sc

    def run_scenario(self, scenario_id: str | Scenario, session_id: str) -> dict:
        """Instant replay of a whole scenario (tests, benchmark, evidence)."""
        sc = self._prepare(scenario_id, session_id)
        events, first_ts, latency = [], None, []
        for ev in TranscriptPlayer(sc, session_id, time_scale=0).replay():
            t0 = time.perf_counter()
            res = self.process_event_detailed(ev)
            latency.append((time.perf_counter() - t0) * 1000)
            events.append(ev.to_contract())
            if res.new_instruction_ids and first_ts is None:
                first_ts = ev.timestamp_ms
        instructions = self.instructions(session_id)
        latest = instructions[-1] if instructions else None
        risk = self.risk(session_id, latest.instruction_id) if latest else None
        return {
            "scenario_id": sc.scenario_id,
            "session_id": session_id,
            "events": events,
            "instruction": latest.to_contract() if latest else None,
            "risk_assessment": risk.to_contract() if risk else None,
            "instructions": [i.to_contract() for i in instructions],
            "risk_assessments": [r.to_contract() for i in instructions
                                 if (r := self.risk(session_id, i.instruction_id))],
            "risk_progression": self.risk_history(session_id, latest.instruction_id) if latest else [],
            "annotations": self.annotations(session_id),
            "flagged_speech": [f.to_dict() for f in self.flagged_speech(session_id)],
            "explanation": self.explain(session_id, latest.instruction_id) if latest else None,
            "metrics": {
                "events": len(events),
                "instruction_detected_at_ms": first_ts,
                "avg_processing_ms": round(sum(latency) / len(latency), 3) if latency else 0.0,
                "max_processing_ms": round(max(latency), 3) if latency else 0.0,
            },
        }

    async def stream_scenario(self, scenario_id: str | Scenario, session_id: str,
                              time_scale: float = 1.0) -> AsyncIterator[tuple[str, dict]]:
        """Timed replay for SSE: yields ("transcript"|"annotation"|"instruction"|"risk"|"flagged", payload)."""
        sc = self._prepare(scenario_id, session_id)
        async for ev in TranscriptPlayer(sc, session_id, time_scale=time_scale).play():
            yield "transcript", ev.to_contract()
            res = self.process_event_detailed(ev)
            if res.annotation:
                yield "annotation", res.annotation
            if res.flagged:
                yield "flagged", res.flagged.to_dict()
            for ins, risk in res.updates:
                yield "instruction", ins.to_contract()
                yield "risk", risk.to_contract()
