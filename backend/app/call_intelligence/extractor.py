"""WHAT THIS FILE IS FOR: Reads what people say and pulls out the payment: amount, currency, beneficiary, account last 4 digits, urgency, secrecy, deadline and other warning phrases. Rules only, no AI or API key.
USED BY: pipeline.py

Deterministic payment-instruction extractor (rules first, no API key).

Transcript text is UNTRUSTED DATA. It is only ever matched against fixed
regular expressions; nothing in it is executed, interpreted as configuration,
or allowed to change policy.

Instructions often span several turns ("pay the usual vendor, account ending
9021" ... "12,400 dollars"). Context is therefore accumulated *per speaker*,
and an instruction is created when that speaker states an amount in a payment
context. Behavioural markers are attributed to the speaker who said them, so
the approver asking "should I follow the normal approval process?" never
counts against the requester.
"""
from __future__ import annotations

import logging
import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field

from .schemas import Marker, PaymentInstruction, TranscriptEvent, Urgency

log = logging.getLogger("aegis.call_intelligence.extractor")

MAX_TEXT_LEN = 2000
_ID_NAMESPACE = uuid.UUID("6f1d2c1e-4a8b-4f43-9d2e-a3e6c0b1e548")
_URGENCY_RANK = {"low": 0, "medium": 1, "high": 2}


def sanitize(text: str) -> str:
    """Strip control characters, collapse whitespace, bound length."""
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", " ", str(text))
    return re.sub(r"\s+", " ", text).strip()[:MAX_TEXT_LEN]


def _excerpt(text: str, start: int, end: int, limit: int = 160) -> str:
    """The sentence around a match, trimmed for UI display."""
    s = max(text.rfind(".", 0, start), text.rfind("?", 0, start), text.rfind("!", 0, start)) + 1
    ends = [i for i in (text.find(c, end) for c in ".?!") if i != -1]
    e = (min(ends) + 1) if ends else len(text)
    sentence = text[s:e].strip()
    return sentence if len(sentence) <= limit else sentence[: limit - 1].rstrip() + "…"


# ---------------------------------------------------------------------------
# Amount & currency
# ---------------------------------------------------------------------------
_NUM = r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?"
_MULT = r"thousand|million|billion|mm|mn|bn|k|m"
_MULTIPLIERS = {"k": 1e3, "thousand": 1e3, "m": 1e6, "mm": 1e6, "mn": 1e6,
                "million": 1e6, "bn": 1e9, "billion": 1e9}
_CURRENCY_WORDS = {"$": "USD", "€": "EUR", "£": "GBP", "usd": "USD", "dollar": "USD",
                   "dollars": "USD", "bucks": "USD", "eur": "EUR", "euro": "EUR",
                   "euros": "EUR", "gbp": "GBP", "pound": "GBP", "pounds": "GBP"}

_AMOUNT_PATTERNS = [
    # $250,000 / €1.2m / £50k
    re.compile(rf"(?P<cur>[$€£])\s?(?P<num>{_NUM})(?:\s?(?P<mult>{_MULT})\b)?", re.I),
    # USD 250000 / EUR 40k
    re.compile(rf"\b(?P<cur>usd|eur|gbp)\s?(?P<num>{_NUM})(?:\s?(?P<mult>{_MULT})\b)?", re.I),
    # 250,000 dollars / 250k USD / 1.2 million euros
    re.compile(rf"\b(?P<num>{_NUM})(?:\s?(?P<mult>{_MULT})\b)?\s?"
               r"(?P<cur>dollars?|usd|bucks|euros?|eur|pounds?|gbp)\b", re.I),
]
# Bare "250k" / "2 million" — only trusted when the utterance is about a payment.
_BARE_AMOUNT = re.compile(rf"\b(?P<num>{_NUM})\s?(?P<mult>k|thousand|million)\b", re.I)


def _to_number(num: str, mult: str | None) -> int | float:
    value = float(num.replace(",", "")) * _MULTIPLIERS.get((mult or "").lower(), 1)
    value = round(value, 2)
    return int(value) if value.is_integer() else value


def extract_amount(text: str, allow_bare: bool = False) -> tuple[int | float, str, re.Match] | None:
    """Earliest amount with a currency marker -> (amount, ISO currency, match)."""
    found = []
    for pat in _AMOUNT_PATTERNS:
        for m in pat.finditer(text):
            found.append((m.start(), _to_number(m["num"], m["mult"]),
                          _CURRENCY_WORDS[m["cur"].lower()], m))
    if not found and allow_bare:
        for m in _BARE_AMOUNT.finditer(text):
            found.append((m.start(), _to_number(m["num"], m["mult"]), "USD", m))
    if not found:
        return None
    _, amount, currency, m = min(found, key=lambda f: f[0])
    return amount, currency, m


# ---------------------------------------------------------------------------
# Beneficiary & account tail
# ---------------------------------------------------------------------------
_DIGIT_WORDS = {"zero": "0", "oh": "0", "o": "0", "one": "1", "two": "2", "three": "3",
                "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9"}
_DW = "|".join(sorted(_DIGIT_WORDS, key=len, reverse=True))
_LAST4_PATTERNS = [
    re.compile(r"\bending (?:in|with)\s*:?\s*(?P<d>\d{4})\b", re.I),
    re.compile(r"\blast (?:four|4)(?: digits)?(?: (?:are|is|of the account|being))?\s*:?\s*(?P<d>\d{4})\b", re.I),
    re.compile(r"\b(?:account|acct\.?)\s*(?:number|no\.?|#)?\s*[*x•.]{2,}\s*(?P<d>\d{4})\b", re.I),
    re.compile(rf"\bending (?:in|with)\s+(?P<w>(?:{_DW})(?:[\s,-]+(?:{_DW})){{3}})\b", re.I),
]


def extract_last4(text: str) -> tuple[str, re.Match] | None:
    for pat in _LAST4_PATTERNS:
        m = pat.search(text)
        if not m:
            continue
        if m.groupdict().get("d"):
            return m["d"], m
        digits = "".join(_DIGIT_WORDS[w.lower()] for w in re.split(r"[\s,-]+", m["w"]) if w)
        if len(digits) == 4:
            return digits, m
    return None


_BENEFICIARY_RE = re.compile(
    r"\b(?:pay(?:ment)?|paid|wire[ds]?|wiring|transfer(?:red|ring)?|send|sent|remit(?:ted)?|route[ds]?)\b"
    r"[^.;?!]{0,40}?\b(?:to|into)\s+(?:(?:a|an|the|our|my|their|this|that)\s+)?"
    r"(?P<name>[A-Za-z][\w&.'-]*(?:\s+[\w&.'-]+){0,4}?)"
    r"(?=\s*(?:,|\.|;|\?|!|$)|\s+(?:account|acct|ending|bank|today|now|by|before|for|with|please)\b)",
    re.I)
_NOT_A_NAME = {"you", "me", "us", "him", "her", "them", "it", "anyone", "everyone", "someone"}


def extract_beneficiary(text: str) -> tuple[str, re.Match] | None:
    m = _BENEFICIARY_RE.search(text)
    if not m:
        return None
    name = m["name"].strip(" .,'")
    if not name or name.lower().split()[0] in _NOT_A_NAME:
        return None
    return name[:80], m


# ---------------------------------------------------------------------------
# Behavioural & context markers
# ---------------------------------------------------------------------------
def _rx(*patterns: str) -> list[re.Pattern]:
    return [re.compile(p, re.I) for p in patterns]


MARKER_PATTERNS: dict[str, list[re.Pattern]] = {
    "payment_intent": _rx(
        r"\b(?:pay(?:ment|ments|ing)?|paid|wir(?:e|ed|ing)|transfer(?:red|ring)?|remit(?:tance)?|invoice|disburse(?:ment)?)\b",
        r"\bsend (?:it|the (?:money|funds|payment|transfer))\b", r"\broute it\b",
        r"\bbuy\b[^.]{0,40}\bgift cards?\b", r"\bsend (?:\$|usd|money|funds)\b",
        r"\b(?:gift cards?|crypto(?:currency)?|bitcoin|wallet)\b"),
    "urgency_high": _rx(
        r"\burgent(?:ly)?\b", r"\basap\b", r"\bimmediately\b", r"\bright (?:now|away)\b",
        r"\bsend it now\b", r"\bdo it now\b", r"\bwithin the hour\b", r"\bno time\b",
        r"\btime[- ]sensitive\b",
        r"\b(?:closes|closing|expires|due|ends) in (?:one|an|a|two|three|\d+) (?:hours?|minutes?|mins?)\b"),
    "urgency_medium": _rx(
        r"\btoday\b", r"\bby (?:the )?end of (?:the )?day\b", r"\beod\b", r"\bthis afternoon\b",
        r"\bbefore (?:the )?(?:close|cut-?off)\b"),
    "secrecy": _rx(
        r"\bconfidential(?:ly)?\b",
        r"\b(?:stay|keep (?:this|it)|remain) between (?:us|you and me|the two of us|ourselves)\b",
        r"\bbetween you and me\b",
        r"\b(?:do not|don't|dont|never) (?:discuss|mention|tell|share|loop in|cc|copy|involve)\b",
        r"\bkeep (?:this|it) (?:quiet|secret|private|to yourself|off (?:email|the record))\b",
        r"\boutside (?:of )?(?:the )?(?:normal|usual|regular) (?:email|channels?)\b",
        r"\boff[- ](?:email|the record|the books|channel)\b"),
    "approval_bypass": _rx(
        r"\b(?:no time for|skip|skipping|bypass|bypassing|forget|ignore|go around|circumvent|avoid) "
        r"(?:the )?(?:normal |usual |standard |regular |formal )?"
        r"(?:approval|approvals|process|sign[- ]?off|procedure|controls|paperwork|dual (?:approval|control))\b",
        r"\b(?:approve|sign|do|handle|sort out|file|complete) (?:the )?(?:paperwork|approvals?|sign[- ]?off|forms?) "
        r"(?:afterwards|after|later|tomorrow|next week)\b",
        r"\bwithout (?:the )?(?:usual |normal |formal )?(?:approval|sign[- ]?off|ticket|purchase order|po)\b",
        r"\b(?:i'll|i will) (?:approve|sign off|sign) (?:it |this )?(?:later|afterwards)\b"),
    "authority_pressure": _rx(
        r"\btrust me\b", r"\bjust do (?:it|as i say)\b", r"\bthat'?s an order\b",
        r"\b(?:i'll|i will) take (?:full )?responsibility\b", r"\bon my authority\b",
        r"\bi(?:'m| am) (?:the|your) (?:cfo|ceo|boss|director|manager)\b",
        r"\b(?:the )?(?:ceo|board|chairman) (?:wants|needs|has asked|insists)\b",
        r"\bdon'?t (?:question|second-guess) (?:me|this)\b"),
    "new_beneficiary": _rx(
        r"\bnew (?:beneficiary|payee|vendor|supplier|account|bank (?:account|details))\b",
        r"\b(?:changed|updated|different|new) (?:bank|banking|account|wire|payment) (?:details|information|info|instructions)\b",
        r"\b(?:bank|account) details (?:have |has )?changed\b", r"\bdifferent account\b"),
    "known_beneficiary": _rx(
        r"\b(?:regular|usual|existing|normal|known) (?:\w+ ){0,2}(?:provider|vendor|supplier|payee|beneficiary|account)\b",
        r"\bsame (?:amount|account|payee) as (?:last|before)\b"),
    "split_or_timing": _rx(
        r"\bsplit (?:it|this|the (?:payment|transfer|amount))\b",
        r"\b(?:several|multiple|two|three) (?:smaller )?(?:payments|transfers|wires)\b",
        r"\b(?:under|below) the (?:approval )?(?:threshold|limit)\b",
        r"\b(?:after hours|tonight|over the weekend|at midnight)\b"),
    # Resisting or brushing off checks ("why do you need to ask?", "stop asking").
    "deflection": _rx(
        r"\bwhy (?:do|would) you need to (?:ask|know|check|verify|call)\b",
        r"\b(?:i )?(?:don'?t|do not) have time for (?:this|questions|checks|verification|a callback)\b",
        r"\bstop asking\b", r"\b(?:no need|not necessary) to (?:check|verify|call (?:me|anyone) back)\b",
        r"\b(?:can we|let'?s) skip the (?:questions|checks|callback)\b",
        r"\bdon'?t call (?:me|my) (?:back|office|number)\b",
        r"\b(?:do not|don't|dont|never) call to (?:confirm|verify|check)\b"),
    # Informational only (shown in the evidence report / UI); urgency scoring covers it.
    "deadline": _rx(
        r"\b(?:closes|closing|expires|due|ends) in (?:one|an|a|two|three|\d+) (?:hours?|minutes?|mins?)\b",
        r"\bwithin the hour\b", r"\bby (?:the )?end of (?:the )?day\b", r"\bby (?:noon|tomorrow|tonight|"
        r"monday|tuesday|wednesday|thursday|friday|\d{1,2}(?::\d{2})?\s?(?:am|pm))\b",
        r"\bbefore (?:the )?(?:close|cut-?off|\d{1,2}(?::\d{2})?\s?(?:am|pm))\b", r"\btoday\b"),
}

# Marker kinds the frontend should highlight in the transcript rail.
HIGHLIGHT_KINDS = ("urgency_high", "urgency_medium", "secrecy", "approval_bypass", "authority_pressure",
                   "new_beneficiary", "known_beneficiary", "split_or_timing", "deflection", "deadline")


def find_spans(text: str) -> list[dict]:
    """Character spans for UI highlighting: amount, account, beneficiary + markers.

    Offsets refer to the ORIGINAL event text (first MAX_TEXT_LEN chars), so the
    frontend can wrap ``text[start:end]`` directly.
    """
    text = str(text)[:MAX_TEXT_LEN]
    spans: list[dict] = []

    def add(kind: str, start: int, end: int) -> None:
        spans.append({"kind": kind, "start": start, "end": end, "text": text[start:end]})

    for pat in _AMOUNT_PATTERNS:
        for m in pat.finditer(text):
            add("amount", m.start(), m.end())
    for pat in _LAST4_PATTERNS:
        for m in pat.finditer(text):
            add("account", m.start(), m.end())
    m = _BENEFICIARY_RE.search(text)
    if m and m["name"].lower().split()[0] not in _NOT_A_NAME:
        add("beneficiary", m.start("name"), m.end("name"))
    for kind in HIGHLIGHT_KINDS:
        for pat in MARKER_PATTERNS[kind]:
            for mm in pat.finditer(text):
                add(kind, mm.start(), mm.end())
    # de-duplicate identical (kind, start, end), stable order by position
    uniq = {(s["kind"], s["start"], s["end"]): s for s in spans}
    return sorted(uniq.values(), key=lambda s: (s["start"], -s["end"], s["kind"]))


def detect_markers(text: str, speaker_id: str = "", event_id: str = "") -> list[Marker]:
    """Every marker code whose patterns match (first match per code)."""
    out = []
    for code, pats in MARKER_PATTERNS.items():
        for p in pats:
            m = p.search(text)
            if m:
                out.append(Marker(code=code, speaker_id=speaker_id, event_id=event_id,
                                  match=m.group(0), excerpt=_excerpt(text, m.start(), m.end())))
                break
    return out


# ---------------------------------------------------------------------------
# Optional LLM-assist hook (strict schema, rules always win / fall back)
# ---------------------------------------------------------------------------
class LLMExtraction(BaseModel):
    """The ONLY shape an LLM adapter may return. Anything else is discarded."""
    model_config = ConfigDict(extra="forbid")
    amount: float | None = Field(default=None, ge=0, le=1e12)
    currency: Literal["USD", "EUR", "GBP"] | None = None
    beneficiary_name: str | None = Field(default=None, max_length=80)
    beneficiary_account_last4: str | None = Field(default=None, pattern=r"^\d{4}$")
    urgency: Literal["low", "medium", "high"] | None = None
    secrecy_requested: bool | None = None


class LLMAssist(Protocol):
    """Optional adapter. Receives transcript text as DATA; returns a dict that
    must validate as ``LLMExtraction``. Not configured by default (no keys)."""
    def __call__(self, text: str) -> dict: ...


def run_llm_assist(assist: LLMAssist | Callable[[str], dict] | None, text: str) -> LLMExtraction | None:
    if assist is None:
        return None
    try:
        return LLMExtraction.model_validate(assist(text))
    except Exception as exc:  # noqa: BLE001 - any failure (incl. ValidationError) -> rules only
        log.info("LLM assist unavailable or invalid output; using rules only (%s)", type(exc).__name__)
        return None


# ---------------------------------------------------------------------------
# Stateful, idempotent extractor
# ---------------------------------------------------------------------------
@dataclass
class SpeakerContext:
    markers: dict[str, list[Marker]] = field(default_factory=dict)
    payment_intent: bool = False
    last4: str | None = None
    beneficiary_name: str | None = None

    def add(self, marker: Marker) -> None:
        self.markers.setdefault(marker.code, []).append(marker)

    def has(self, code: str) -> bool:
        return bool(self.markers.get(code))

    @property
    def urgency(self) -> Urgency:
        if self.has("urgency_high"):
            return "high"
        return "medium" if self.has("urgency_medium") else "low"


@dataclass
class _SessionState:
    processed: set[str] = field(default_factory=set)
    speakers: dict[str, SpeakerContext] = field(default_factory=dict)
    instructions: dict[str, PaymentInstruction] = field(default_factory=dict)
    owner: dict[str, str] = field(default_factory=dict)          # instruction_id -> speaker_id
    latest_by_speaker: dict[str, str] = field(default_factory=dict)
    account_changed: set[str] = field(default_factory=set)       # instruction ids


@dataclass
class ExtractionUpdate:
    """What one event changed. ``instruction`` is None if nothing changed."""
    event: TranscriptEvent
    duplicate: bool = False
    markers: list[Marker] = field(default_factory=list)
    instruction: PaymentInstruction | None = None
    is_new: bool = False


class PaymentExtractor:
    def __init__(self, llm_assist: LLMAssist | Callable[[str], dict] | None = None):
        self.llm_assist = llm_assist
        self._sessions: dict[str, _SessionState] = {}

    # -- read access ------------------------------------------------------
    def session(self, session_id: str) -> _SessionState:
        return self._sessions.setdefault(session_id, _SessionState())

    def instructions(self, session_id: str) -> list[PaymentInstruction]:
        return list(self.session(session_id).instructions.values())

    def owner_context(self, session_id: str, instruction_id: str) -> SpeakerContext:
        st = self.session(session_id)
        return st.speakers.setdefault(st.owner[instruction_id], SpeakerContext())

    def account_changed(self, session_id: str, instruction_id: str) -> bool:
        return instruction_id in self.session(session_id).account_changed

    # -- ingestion --------------------------------------------------------
    def ingest(self, event: TranscriptEvent) -> ExtractionUpdate:
        st = self.session(event.session_id)
        if event.event_id in st.processed:
            return ExtractionUpdate(event=event, duplicate=True)
        st.processed.add(event.event_id)

        text = sanitize(event.text)
        ctx = st.speakers.setdefault(event.speaker_id, SpeakerContext())
        markers = detect_markers(text, event.speaker_id, event.event_id)
        for mk in markers:
            ctx.add(mk)
        if any(mk.code == "payment_intent" for mk in markers):
            ctx.payment_intent = True

        amount = extract_amount(text, allow_bare=ctx.payment_intent)
        last4 = extract_last4(text)
        bene = extract_beneficiary(text)
        llm = run_llm_assist(self.llm_assist, text)

        amount_val, currency = (amount[0], amount[1]) if amount else (None, None)
        last4_val = last4[0] if last4 else None
        bene_val = bene[0] if bene else None
        if llm is not None:                      # fill gaps only; never override rules
            if amount_val is None and llm.amount is not None and ctx.payment_intent:
                amount_val, currency = llm.amount, llm.currency or "USD"
                amount_val = int(amount_val) if float(amount_val).is_integer() else amount_val
            last4_val = last4_val or llm.beneficiary_account_last4
            bene_val = bene_val or llm.beneficiary_name
            if llm.urgency and _URGENCY_RANK[llm.urgency] > _URGENCY_RANK[ctx.urgency]:
                ctx.add(Marker(f"urgency_{llm.urgency}", event.speaker_id, event.event_id,
                               "llm-assist", "Urgency inferred by optional assistant"))
            if llm.secrecy_requested and not ctx.has("secrecy"):
                ctx.add(Marker("secrecy", event.speaker_id, event.event_id,
                               "llm-assist", "Secrecy inferred by optional assistant"))

        update = ExtractionUpdate(event=event, markers=markers)
        current_id = st.latest_by_speaker.get(event.speaker_id)
        current = st.instructions.get(current_id) if current_id else None

        # A stated amount in payment context creates a new instruction, unless
        # it simply repeats the speaker's current instruction amount.
        if amount_val is not None and ctx.payment_intent and (current is None or current.amount != amount_val):
            ins = PaymentInstruction(
                instruction_id="ins-" + uuid.uuid5(_ID_NAMESPACE, f"{event.session_id}:{event.event_id}").hex[:12],
                session_id=event.session_id, amount=amount_val, currency=currency or "USD",
                beneficiary_name=bene_val or ctx.beneficiary_name,
                beneficiary_account_last4=last4_val or ctx.last4,
                urgency=ctx.urgency, secrecy_requested=ctx.has("secrecy"),
                source_event_id=event.event_id)
            st.instructions[ins.instruction_id] = ins
            st.owner[ins.instruction_id] = event.speaker_id
            st.latest_by_speaker[event.speaker_id] = ins.instruction_id
            ctx.last4 = ins.beneficiary_account_last4
            ctx.beneficiary_name = ins.beneficiary_name
            update.instruction, update.is_new = ins, True
            return update

        # Otherwise remember details for a later amount, or enrich the current one.
        if last4_val:
            ctx.last4 = last4_val
        if bene_val:
            ctx.beneficiary_name = bene_val
        if current is not None:
            changes: dict = {}
            if last4_val and current.beneficiary_account_last4 not in (None, last4_val):
                st.account_changed.add(current.instruction_id)   # details changed mid-call
            if last4_val and current.beneficiary_account_last4 != last4_val:
                changes["beneficiary_account_last4"] = last4_val
            if bene_val and not current.beneficiary_name:
                changes["beneficiary_name"] = bene_val
            if _URGENCY_RANK[ctx.urgency] > _URGENCY_RANK[current.urgency]:   # only escalate
                changes["urgency"] = ctx.urgency
            if ctx.has("secrecy") and not current.secrecy_requested:          # only escalate
                changes["secrecy_requested"] = True
            if changes:
                current = current.model_copy(update=changes)
                st.instructions[current.instruction_id] = current
                update.instruction = current
        return update
