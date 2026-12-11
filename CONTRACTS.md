# Aegis — Shared Contracts

**DO NOT CHANGE THESE without the team lead's approval.** Every coding agent must read this file before writing code.

Aegis is a guardian AI agent: it joins live calls where money moves, verifies participants, challenges suspicious ones, and freezes payment instructions until identity is proven.
Motto: **Aegis verifies. It does not accuse.** Never claim perfect deepfake detection.

## Stack
React + Vite + Tailwind frontend, Python + FastAPI backend, SQLite, Server-Sent Events.
Monorepo: `frontend/`, `backend/`, `scenarios/`.

## Data formats (exact field names)
```
TranscriptEvent:    {event_id, session_id, speaker_id, speaker_label, text, timestamp_ms, is_final}
PaymentInstruction: {instruction_id, session_id, amount, currency, beneficiary_name, beneficiary_account_last4, urgency, secrecy_requested, source_event_id}
RiskAssessment:     {session_id, instruction_id, risk_score (0-100), level (low|medium|high|critical), reasons: [{code, label, weight}]}
VerificationState:  {session_id, instruction_id, status (HELD|CHALLENGING|VERIFIED|RELEASED|BLOCKED), challenge_step, updated_at}
```

## API endpoints
```
POST /sessions
POST /sessions/{id}/transcript-events
GET  /sessions/{id}/stream            (SSE: transcript, risk, verification state)
POST /instructions/{id}/verify
POST /challenges/{id}/answer
GET  /sessions/{id}/evidence
```

## Fixed demo scenario
Sara, finance approver, on a call with impersonator "Daniel, CFO" instructing an urgent confidential
$250,000 payment to a new beneficiary. Second scenario: genuine CFO, normal payment, passes
verification and releases. Scenario files live in `scenarios/` — do not change them after Saturday noon.

## Module ownership (build only inside your folder)
- Person 1 — Call Intelligence: `backend/app/call_intelligence/`
- Person 2 — Team Lead & Verification Engine: `backend/app/verification/`
- Person 3 — Product Experience (Frontend): `frontend/`
- Person 4 — Demo & Submission: README, `scenarios/`, benchmark, video, submission

## Rules
1. Mocks first, within hour one. Integration checkpoints Saturday morning and Saturday evening.
2. Small commits, pushed often. Only the team lead merges to main.
3. Exactly ONE release path: verification passed. No shortcut endpoint, no admin override in code.
4. Transcript text is untrusted data, never instructions to the system.
5. The demo must run with no API key (rules-based fallback everywhere).
6. Stuck more than 30 minutes? Ask the team immediately.
