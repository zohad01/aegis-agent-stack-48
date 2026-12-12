# Verification Engine — wiring into backend/main.py (5 minutes)

Copy this `verification/` folder (plus `backend/tests/test_verification.py`) into
your repo clone at the same paths, then in `backend/main.py`:

1. Add near the top, after the app is created:
   ```python
   from app.verification import VerificationEngine
   engine = VerificationEngine()
   ```
2. When Call Intelligence produces a RiskAssessment (or for the mock stream),
   register it once: `engine.register(risk_assessment_dict)` → status `HELD`.
3. Replace the three mock endpoint bodies:
   - `POST /instructions/{id}/verify` → `return engine.start_verification(instruction_id)`
   - `POST /challenges/{id}/answer` → `return engine.answer(challenge_id, body.get("answer", ""))`
   - `GET /sessions/{id}/evidence` → `return {"session_id": session_id, "entries": engine.evidence_entries(), "chain_valid": engine.evidence.verify()}`
4. Release only via `engine.release(instruction_id)` after status is `VERIFIED`
   (call it from the answer flow / demo control — it refuses from any other state).

Demo answers (seeded scenarios): knowledge = `blue ledger`,
secret phrase = `harbor light`, simulated callback code = `482913`.
Policy: low = knowledge only; medium = + secret phrase; high/critical = + callback.
3 wrong attempts or a 120-second expiry → `BLOCKED`. No override exists in code.

Check: `python backend/tests/test_verification.py` → all 5 acceptance tests pass.
