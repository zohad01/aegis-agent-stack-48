"""WHAT THIS FILE IS FOR: Plays the demo call scripts from scenarios/*.json line by line, like a live call (with pause / resume / reset for rehearsals).
USED BY: pipeline.py, demo.py, tests

Seeded transcript streamer.

Loads the fixed demo scenarios from ``scenarios/`` (never duplicated here) and
replays them as contract ``TranscriptEvent``s, either instantly (tests,
benchmarks) or timed (SSE demo), with pause / resume / reset controls.

Event ids are deterministic (``{session_id}-{scenario_id}-{index:03d}``) so
repeated rehearsals produce byte-identical event sequences.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
from collections.abc import AsyncIterator, Iterable
from dataclasses import dataclass, field
from pathlib import Path

from .schemas import TranscriptEvent

_SCENARIO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def scenarios_dir() -> Path:
    """Repo-level ``scenarios/`` folder (override with AEGIS_SCENARIOS_DIR)."""
    override = os.environ.get("AEGIS_SCENARIOS_DIR")
    if override:
        return Path(override)
    # call_intelligence -> app -> backend -> repo root
    return Path(__file__).resolve().parents[3] / "scenarios"


@dataclass(frozen=True)
class Scenario:
    scenario_id: str
    title: str
    participants: tuple[dict, ...]
    lines: tuple[dict, ...]          # raw {delay_ms, speaker_id, speaker_label, text}
    expected: dict = field(default_factory=dict)

    @classmethod
    def from_dict(cls, data: dict) -> "Scenario":
        lines = tuple(sorted((dict(e) for e in data.get("events", [])),
                             key=lambda e: int(e.get("delay_ms", 0))))  # stable sort
        return cls(scenario_id=str(data.get("scenario_id", "custom")),
                   title=str(data.get("title", "")),
                   participants=tuple(dict(p) for p in data.get("participants", [])),
                   lines=lines,
                   expected=dict(data.get("expected", {})))

    @classmethod
    def from_lines(cls, lines: Iterable[dict], scenario_id: str = "custom",
                   participants: Iterable[dict] | None = None) -> "Scenario":
        """Build an ad-hoc scenario (e.g. prompt-injection test calls).

        Each line needs ``speaker_id`` and ``text``; ``speaker_label`` defaults
        to the id and ``delay_ms`` to 1000 ms after the previous line.
        """
        out, t = [], 0
        for i, ln in enumerate(lines):
            t = int(ln.get("delay_ms", t if i == 0 else t + 1000))
            out.append({"delay_ms": t, "speaker_id": ln["speaker_id"],
                        "speaker_label": ln.get("speaker_label", ln["speaker_id"]),
                        "text": ln["text"]})
        return cls.from_dict({"scenario_id": scenario_id, "events": out,
                              "participants": list(participants or [])})

    def to_events(self, session_id: str) -> list[TranscriptEvent]:
        return [TranscriptEvent(event_id=f"{session_id}-{self.scenario_id}-{i:03d}",
                                session_id=session_id,
                                speaker_id=str(ln["speaker_id"]),
                                speaker_label=str(ln.get("speaker_label", ln["speaker_id"])),
                                text=str(ln["text"]),
                                timestamp_ms=int(ln.get("delay_ms", 0)),
                                is_final=True)
                for i, ln in enumerate(self.lines)]


def load_scenario(scenario: str | Path) -> Scenario:
    """Load by id (``"impersonator"``) from ``scenarios/`` or by explicit path."""
    if isinstance(scenario, Path) or str(scenario).endswith(".json"):
        path = Path(scenario)
    else:
        if not _SCENARIO_ID_RE.match(str(scenario)):
            raise ValueError(f"invalid scenario id: {scenario!r}")
        path = scenarios_dir() / f"{scenario}.json"
    with open(path, encoding="utf-8") as fh:
        return Scenario.from_dict(json.load(fh))


class TranscriptPlayer:
    """Deterministic replay of one scenario for one session.

    * ``replay()``      -> all events instantly (does not move the cursor)
    * ``step()``        -> next event synchronously, or None at the end
    * ``play()``        -> async generator honouring timestamps * time_scale
    * ``pause()/resume()/reset()`` -> playback controls for rehearsals
    """

    def __init__(self, scenario: Scenario | str, session_id: str, time_scale: float = 1.0):
        self.scenario = scenario if isinstance(scenario, Scenario) else load_scenario(scenario)
        self.session_id = session_id
        self.time_scale = max(0.0, float(time_scale))
        self._events = self.scenario.to_events(session_id)
        self._cursor = 0
        self._resume = asyncio.Event()
        self._resume.set()

    # -- state ------------------------------------------------------------
    @property
    def cursor(self) -> int:
        return self._cursor

    @property
    def paused(self) -> bool:
        return not self._resume.is_set()

    @property
    def finished(self) -> bool:
        return self._cursor >= len(self._events)

    def __len__(self) -> int:
        return len(self._events)

    # -- controls ---------------------------------------------------------
    def pause(self) -> None:
        self._resume.clear()

    def resume(self) -> None:
        self._resume.set()

    def reset(self) -> None:
        self._cursor = 0

    # -- playback ---------------------------------------------------------
    def replay(self) -> list[TranscriptEvent]:
        return [e.model_copy() for e in self._events]

    def step(self) -> TranscriptEvent | None:
        if self.finished:
            return None
        ev = self._events[self._cursor]
        self._cursor += 1
        return ev.model_copy()

    def _delay_s(self, index: int) -> float:
        prev = self._events[index - 1].timestamp_ms if index > 0 else 0
        return max(0, self._events[index].timestamp_ms - prev) / 1000.0 * self.time_scale

    async def play(self) -> AsyncIterator[TranscriptEvent]:
        while not self.finished:
            await self._resume.wait()
            index = self._cursor
            delay = self._delay_s(index)
            if delay:
                await asyncio.sleep(delay)
            await self._resume.wait()          # paused while sleeping -> hold here
            if self._cursor != index:          # reset() happened meanwhile
                continue
            self._cursor += 1
            yield self._events[index].model_copy()
