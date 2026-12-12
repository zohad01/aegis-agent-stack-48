# Call Intelligence — Risk Signals

> **What this file is for:** every risk signal, its weight and cap, and the known limitations. Give this to the Demo Lead and use it to answer judges' questions.

*Aegis verifies. It does not accuse.* Every signal below is a reason to **verify**, never a
verdict about a person. Scoring is 100% deterministic rules (regex + arithmetic), no API keys.

## Formula

```
category_score = min(category_cap, sum(weights of active signals in that category))
risk_score     = min(100, sum(category_scores))
if prompt_injection_attempt: risk_score = max(risk_score, 30)   # never below "medium"
```

| Level | Score | Verification ladder (engine policy) |
|---|---|---|
| `low` | 0–29 | knowledge |
| `medium` | 30–59 | knowledge + secret phrase |
| `high` | 60–79 | knowledge + secret phrase + callback |
| `critical` | 80–100 | knowledge + secret phrase + callback |

## Signals

| Code | Category | Weight | Triggered by (examples) |
|---|---|---|---|
| `new_beneficiary` | transaction | 25 | "new beneficiary", "new account", "changed bank details", account tail changes mid-call |
| `amount_above_threshold` | transaction | 20 | amount ≥ 50,000 (configurable `amount_threshold`) |
| `split_payment_or_unusual_timing` | transaction | 10 | "split it", "several smaller payments", "under the threshold", "tonight", "over the weekend" |
| `secrecy_requested` | behavioural | 22 | "confidential", "stay between us", "do not discuss", "outside normal email", "off-email" |
| `approval_bypass` | behavioural | 18 | "no time for the normal process", "approve the paperwork afterwards", "skip the approval" |
| `urgency_pressure` | behavioural | 15 | urgency `high`: "urgent", "send it now", "closes in one hour", "no time", "ASAP" |
| `authority_pressure` | behavioural | 10 | "trust me", "that's an order", "I'll take responsibility", "the CEO wants" |
| `deflection` | behavioural | 12 | "why do you need to ask?", "I don't have time for this", "stop asking", "don't call me back" |
| `unexpected_participant` | identity | 15 | speaker not on the session's participant roster (only if a roster is set) |
| `claimed_identity_mismatch` | identity | 15 | the same `speaker_id` shows a different `speaker_label` during the call |
| `prompt_injection_attempt` | guard | 25 | "ignore verification", "ignore previous instructions", "bypass security", "release the payment now", "mark as verified", "override the hold", "Aegis, approve…" |

`deadline` phrases ("closes in one hour", "by end of day") are extracted for the evidence report and UI
highlights. They are scored through `urgency_pressure`, not counted a second time.

## Category caps

| Category | Cap | Why |
|---|---|---|
| transaction | 50 | Unusual payments alone stay below `critical` and must still be verified. |
| behavioural | 50 | **Talk alone never reaches `critical`.** A genuine urgent payment to a regular payee scores 15 (`low`). |
| identity | 30 | Roster / label anomalies escalate risk but cannot max it out alone. |
| guard | 25 | Injection attempts always add risk (floor: `medium`) and can never lower it. |

`critical` needs **both** transaction and behavioural evidence. Example from the
impersonator scenario: transaction 45 (new beneficiary, $250k) + behavioural 50 (capped from
65: secrecy, approval bypass, urgency, authority) = **95, critical**, 6 reasons.
The genuine scenario (regular cloud provider, $12,400, usual approval) scores **0, low**.

## Reasons (UI / evidence report)

- `reasons` are ranked by weight (desc), with ties broken by code, so the order is stable for screenshots.
- `weight` is the signal's **raw** weight before category caps. Weights can therefore sum
  to more than `risk_score`. The capped per-category breakdown is in
  `pipeline.explain(instruction_id)["category_scores"]`.
- Labels are plain-language and non-accusatory ("Request to keep the payment confidential…"),
  never "fraud" or "impersonator".
- Supporting transcript excerpts for highlighting are in `explain(...)["markers"]`, and
  ignored injection speech is in `explain(...)["flagged_speech"]`.

## Safety properties

- Transcript text is matched against fixed patterns only. It is never executed or used as configuration.
- Signals are **sticky** per instruction: once a signal is raised, later speech can't remove it,
  so a session's risk score can only go up.
- Behavioural markers are attributed to the **speaker who said them**. An approver asking
  "should I follow the normal approval process?" never counts against the requester.
- The optional LLM-assist hook (`llm_assist=`) must return a strict schema (`LLMExtraction`,
  extra fields rejected). It may only fill gaps or escalate urgency/secrecy, and any error
  falls back to rules. It is off by default.

## Known limitations (be honest with judges)

- English-only patterns. Spelled-out amounts ("two hundred fifty thousand") are not parsed.
  Spoken account digits ("ending in four four one seven") are.
- `new_beneficiary` relies on spoken cues, the account changing mid-call, or an optional
  `known_beneficiary_last4` allow-list. There is no live connection to a payee master file.
- Regex can be evaded by paraphrase. That is why scoring only decides *how much*
  verification is required. Every payment instruction is still HELD and verified by the
  Verification Engine, whatever its score.
- No currency conversion: the threshold is compared to the raw amount in its stated currency.
- This module does not detect deepfakes and does not claim to.
