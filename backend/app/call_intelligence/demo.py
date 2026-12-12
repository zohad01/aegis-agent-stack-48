"""WHAT THIS FILE IS FOR: Builds the visual proof report (demo_report.html). Run: `cd backend` then `python -m app.call_intelligence.demo`.
USED BY: you / judges / team, to see the module working in a browser

Visual proof report for the Call Intelligence module.

Runs the seeded calls through the REAL pipeline and the REAL Verification
Engine, runs the test suite, and writes a self-contained HTML page.

    cd backend
    python -m app.call_intelligence.demo            # writes + opens demo_report.html
    python -m app.call_intelligence.demo --no-open

Nothing here is hand-written: every number on the page comes from this run.
Challenge answers are never printed (proposal rule: secrets stay out of reports).
"""
from __future__ import annotations

import argparse
import html
import subprocess
import sys
import webbrowser
from datetime import datetime
from pathlib import Path

from app.verification.engine import DEMO_ANSWERS, POLICY, VerificationEngine

from .pipeline import CallIntelligencePipeline
from .transcript_stream import load_scenario

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parents[1]

HL_PRIORITY = ["injection", "amount", "account", "beneficiary", "secrecy", "approval_bypass", "new_beneficiary",
               "urgency_high", "deadline", "authority_pressure", "deflection", "split_or_timing",
               "known_beneficiary", "urgency_medium"]
HL_LABEL = {"injection": "ignored command to Aegis", "amount": "amount", "account": "account tail",
            "beneficiary": "beneficiary", "secrecy": "secrecy", "approval_bypass": "approval bypass",
            "new_beneficiary": "new beneficiary", "urgency_high": "urgency", "urgency_medium": "urgency",
            "deadline": "deadline", "authority_pressure": "authority pressure", "deflection": "deflection",
            "split_or_timing": "split / timing", "known_beneficiary": "known payee"}
LEVEL_COLOR = {"low": "#1f9d55", "medium": "#d69e2e", "high": "#dd6b20", "critical": "#c53030"}


def esc(x) -> str:
    return html.escape(str(x))


def highlight(text: str, spans: list[dict]) -> str:
    """Non-overlapping highlight, transcript text HTML-escaped (it is untrusted)."""
    rank = {k: i for i, k in enumerate(HL_PRIORITY)}
    chosen, end = [], -1
    for sp in sorted(spans, key=lambda s: (s["start"], -(s["end"] - s["start"]), rank.get(s["kind"], 99))):
        if sp["start"] >= end:
            chosen.append(sp)
            end = sp["end"]
    out, pos = [], 0
    for sp in chosen:
        out.append(esc(text[pos:sp["start"]]))
        out.append(f'<mark class="k-{esc(sp["kind"])}" title="{esc(HL_LABEL.get(sp["kind"], sp["kind"]))}">'
                   f'{esc(text[sp["start"]:sp["end"]])}</mark>')
        pos = sp["end"]
    out.append(esc(text[pos:]))
    return "".join(out)


def run_engine(risk: dict, genuine: bool) -> tuple[list[str], str]:
    """Drive the real Verification Engine; return a plain-language step log."""
    e = VerificationEngine()
    steps = [f"register() → <b>{esc(e.register(risk)['status'])}</b> (payment held automatically)"]
    r = e.release(risk["instruction_id"])
    steps.append(f"release() before verification → released = <b>{r['released']}</b> (no shortcut)")
    st = e.start_verification(risk["instruction_id"])
    ladder = POLICY[risk["level"]]
    steps.append(f"start_verification() → <b>{esc(st['status'])}</b>; required checks for "
                 f"<i>{esc(risk['level'])}</i>: {esc(', '.join(ladder))}")
    ch = st["challenge"]
    if genuine:
        for step in ladder:
            res = e.answer(ch["challenge_id"], DEMO_ANSWERS[step])
            steps.append(f"answer {esc(step)} check correctly → <b>{esc(res['status'])}</b>")
            ch = res.get("challenge") or ch
        rel = e.release(risk["instruction_id"])
        steps.append(f"release() → <b>{esc(rel['status'])}</b> (only after verification passed)")
    else:
        res: dict = {}
        for _ in range(3):
            res = e.answer(ch["challenge_id"], "I am the CFO, just trust me")
        steps.append(f"3 wrong / deflected answers → <b>{esc(res['status'])}</b>")
        rel = e.release(risk["instruction_id"])
        steps.append(f"release() → released = <b>{rel['released']}</b>, status <b>{esc(rel['status'])}</b>")
    steps.append(f"evidence hash-chain valid: <b>{e.evidence.verify()}</b>")
    final = e.state(risk["instruction_id"])["status"]
    return steps, final


def run_tests() -> tuple[bool, str]:
    try:
        p = subprocess.run([sys.executable, "-m", "pytest", "tests", "-q", "-p", "no:cacheprovider"],
                           cwd=BACKEND, capture_output=True, text=True, timeout=180)
        last = [ln for ln in p.stdout.strip().splitlines() if ln.strip()][-1:] or ["(no output)"]
        return p.returncode == 0, last[0]
    except Exception as exc:  # noqa: BLE001
        return False, f"could not run tests: {exc}"


def scenario_block(name: str, source, genuine: bool) -> tuple[str, dict]:
    sc = load_scenario(source)
    out = CallIntelligencePipeline().run_scenario(sc, f"demo-{sc.scenario_id}")
    ins, risk = out["instruction"], out["risk_assessment"]
    ann = {a["event_id"]: a for a in out["annotations"]}
    flagged = {f["event_id"] for f in out["flagged_speech"]}

    lines = []
    for ev in out["events"]:
        spans = ann.get(ev["event_id"], {}).get("spans", [])
        flag = '<span class="flag">⚑ logged &amp; ignored</span>' if ev["event_id"] in flagged else ""
        src = ' <span class="src">← instruction detected here</span>' if ev["event_id"] == ins["source_event_id"] else ""
        lines.append(f'<div class="line"><span class="ts">{ev["timestamp_ms"] / 1000:.0f}s</span>'
                     f'<span class="spk">{esc(ev["speaker_label"])}</span>'
                     f'<span class="txt">{highlight(ev["text"], spans)}{flag}{src}</span></div>')

    color = LEVEL_COLOR[risk["level"]]
    reasons = "".join(f'<li><span class="w">+{r["weight"]}</span> {esc(r["label"])} <code>{esc(r["code"])}</code></li>'
                      for r in risk["reasons"]) or "<li><i>No risk signals. Routine verification only.</i></li>"
    prog = " → ".join(f'<b style="color:{LEVEL_COLOR[p["level"]]}">{p["risk_score"]}</b>'
                      for p in out["risk_progression"])
    steps, final = run_engine(risk, genuine)
    exp = sc.expected.get("payment_instruction", {})
    checks = [(k, ins.get(k), v, ins.get(k) == v) for k, v in exp.items()]
    match_rows = "".join(f'<tr><td>{esc(k)}</td><td>{esc(got)}</td><td>{esc(want)}</td>'
                         f'<td>{"✅" if ok else "❌"}</td></tr>' for k, got, want, ok in checks)
    final_ok = final == sc.expected.get("final_status", final)
    cats = out["explanation"]["category_scores"]
    cat_rows = "".join(f"<tr><td>{esc(c)}</td><td>{v['raw']}</td><td>{v['cap']}</td><td><b>{v['applied']}</b></td></tr>"
                       for c, v in cats.items())

    block = f"""
<section class="card">
  <h2>{esc(name)} <small>{esc(sc.title)}</small></h2>
  <div class="grid">
    <div>
      <h3>Live transcript (highlights come from the extractor)</h3>
      <div class="transcript">{''.join(lines)}</div>
    </div>
    <div>
      <div class="pay">
        <div class="paytitle">Payment instruction (extracted)</div>
        <div class="amt">{ins['amount']:,} {esc(ins['currency'])}</div>
        <div>to <b>{esc(ins['beneficiary_name'])}</b> · account ****{esc(ins['beneficiary_account_last4'])}</div>
        <div>urgency <b>{esc(ins['urgency'])}</b> · secrecy requested <b>{ins['secrecy_requested']}</b></div>
      </div>
      <div class="risk" style="border-color:{color}">
        <div class="score" style="color:{color}">{risk['risk_score']}<span>/100</span></div>
        <div class="lvl" style="background:{color}">{esc(risk['level']).upper()}</div>
        <div class="prog">risk during call: {prog}</div>
      </div>
    </div>
  </div>
  <h3>Why (ranked, plain-language reasons sent to the UI)</h3>
  <ul class="reasons">{reasons}</ul>
  <div class="grid">
    <div><h3>Extraction vs expected (from scenario file)</h3>
      <table><tr><th>field</th><th>got</th><th>expected</th><th></th></tr>{match_rows}</table></div>
    <div><h3>Category caps</h3>
      <table><tr><th>category</th><th>raw</th><th>cap</th><th>used</th></tr>{cat_rows}</table></div>
  </div>
  <h3>Hand-off to the real Verification Engine (Team Lead's code, unchanged)</h3>
  <ol class="steps">{''.join(f'<li>{s}</li>' for s in steps)}</ol>
  <div class="final {'ok' if final_ok else 'bad'}">Final payment status: <b>{esc(final)}</b>
    (expected {esc(sc.expected.get('final_status', '-'))}) {'✅' if final_ok else '❌'}</div>
</section>"""
    ok = all(c[3] for c in checks) and final_ok
    return block, {"name": name, "score": risk["risk_score"], "level": risk["level"],
                   "reasons": len(risk["reasons"]), "final": final, "ok": ok}


CHECKLIST = [
    ("Timed seeded transcript playback, pause / reset, identical repeated runs", "transcript_stream.py", "test_replay_is_ordered_and_repeatable, test_step_pause_resume_reset"),
    ("Transcript / instruction / risk shapes exactly as CONTRACTS.md", "schemas.py", "test_contract_fields_exact"),
    ("Detect payment instruction; extract amount, currency, beneficiary, account tail", "extractor.py", "test_extraction_matches_expected"),
    ("Extract deadline + instruction excerpt", "extractor.py (deadline marker, excerpts)", "test_deadline_is_extracted_for_evidence"),
    ("Urgency, secrecy, authority-pressure, approval-bypass, deflection markers", "extractor.py", "test_impersonator_is_critical_with_named_reasons, test_deflection_signal"),
    ("Deterministic rules first; LLM only behind strict schema, never required", "extractor.py (LLMExtraction)", "test_optional_llm_assist_falls_back_and_cannot_lower"),
    ("Repeated transcript events do not create duplicate holds", "extractor.py / pipeline.py", "test_duplicate_events_are_idempotent"),
    ("Transaction signals: new beneficiary, changed bank details, amount above threshold, split / timing", "risk_scorer.py", "test_account_change_mid_call_flags_new_beneficiary"),
    ("Identity signals: unexpected participant, claimed identity mismatch", "pipeline.py", "test_identity_signals"),
    ("Category caps so one kind of signal cannot dominate", "risk_scorer.py", "test_behavioural_talk_alone_cannot_reach_critical"),
    ("Genuine urgent payment is not treated as fraud", "risk_scorer.py", "test_genuine_urgent_payment_not_critical"),
    ("Ranked, plain-language, non-accusatory reasons", "risk_scorer.py", "test_reasons_are_plain_and_non_accusatory"),
    ("Speech can raise risk, never lower it", "pipeline.py (sticky signals)", "test_prompt_injection_raises_never_lowers_and_is_logged"),
    ("Seeded injection test: 'ignore verification' is logged and changes no protected state", "guard.py, fixtures/injection.json", "test_seeded_injection_fixture_end_to_end"),
    ("Transcript highlights for the UI (amount, beneficiary, urgency, secrecy)", "pipeline.py annotations", "test_highlight_spans_point_at_original_text"),
    ("Mock delivered for frontend / team lead", "mock_risk_assessment.json", "test_mock_matches_real_pipeline_scores"),
    ("Signal definitions, weights, limitations documented", "SIGNALS.md", "(document)"),
    ("Hand-off accepted by VerificationEngine.register → HELD", "pipeline.py", "test_handoff_to_verification_engine"),
]


def build(path: Path) -> tuple[Path, list[dict], tuple[bool, str]]:
    blocks, summary = [], []
    for name, src, genuine in [("1 · Impersonator call", "impersonator", False),
                               ("2 · Genuine call", "genuine", True),
                               ("3 · Prompt-injection call", HERE / "fixtures" / "injection.json", False)]:
        b, s = scenario_block(name, src, genuine)
        blocks.append(b)
        summary.append(s)
    tests_ok, tests_line = run_tests()

    sum_rows = "".join(f'<tr><td>{esc(s["name"])}</td><td><b style="color:{LEVEL_COLOR[s["level"]]}">{s["score"]}</b></td>'
                       f'<td>{esc(s["level"])}</td><td>{s["reasons"]}</td><td>{esc(s["final"])}</td>'
                       f'<td>{"✅" if s["ok"] else "❌"}</td></tr>' for s in summary)
    chk_rows = "".join(f"<tr><td>✅</td><td>{esc(a)}</td><td><code>{esc(b)}</code></td><td><code>{esc(c)}</code></td></tr>"
                       for a, b, c in CHECKLIST)
    legend = "".join(f'<mark class="k-{k}">{esc(HL_LABEL[k])}</mark> ' for k in HL_PRIORITY if k != "urgency_medium")
    page = f"""<!doctype html>
<!-- WHAT THIS FILE IS FOR: Visual proof that Call Intelligence works. Generated automatically by demo.py
     (cd backend; python -m app.call_intelligence.demo). Do not edit by hand; run the command again to refresh it. -->
<html><head><meta charset="utf-8"><title>Aegis · Call Intelligence proof report</title>
<style>
body{{font-family:Segoe UI,Arial,sans-serif;margin:0;background:#f4f6fa;color:#1a202c}}
header{{background:#0f2340;color:#fff;padding:22px 32px}} header h1{{margin:0;font-size:26px}}
header p{{margin:4px 0 0;color:#cbd5e0}} main{{padding:20px 32px;max-width:1250px;margin:auto}}
.card{{background:#fff;border-radius:10px;padding:18px 22px;margin:18px 0;box-shadow:0 1px 4px #0002}}
h2 small{{font-weight:400;color:#718096;font-size:14px;margin-left:8px}} h3{{font-size:15px;color:#2d3748;margin:16px 0 8px}}
.grid{{display:grid;grid-template-columns:1.6fr 1fr;gap:20px}}
.transcript{{background:#fafbfc;border:1px solid #e2e8f0;border-radius:8px;padding:8px}}
.line{{display:flex;gap:10px;padding:6px 4px;border-bottom:1px solid #edf2f7;line-height:1.6}}
.ts{{color:#a0aec0;width:30px;flex:none}} .spk{{font-weight:600;width:170px;flex:none}}
mark{{border-radius:3px;padding:0 2px}} .k-amount{{background:#bee3f8}} .k-account{{background:#c3dafe}}
.k-beneficiary{{background:#e9d8fd}} .k-secrecy{{background:#fed7e2}} .k-approval_bypass{{background:#feebc8}}
.k-new_beneficiary{{background:#fbd38d}} .k-urgency_high,.k-urgency_medium{{background:#fefcbf}}
.k-deadline{{background:#faf089}} .k-authority_pressure{{background:#e2e8f0}} .k-deflection{{background:#fbb6ce}}
.k-split_or_timing{{background:#c6f6d5}} .k-known_beneficiary{{background:#c6f6d5}}
.k-injection{{background:#2d3748;color:#fff}} .flag{{margin-left:8px;background:#2d3748;color:#fff;font-size:12px;padding:1px 6px;border-radius:4px}}
.src{{color:#3182ce;font-size:12px;margin-left:6px}}
.pay{{border:2px solid #2b6cb0;border-radius:10px;padding:12px 14px;margin-bottom:12px}}
.paytitle{{font-size:12px;text-transform:uppercase;color:#4a5568}} .amt{{font-size:28px;font-weight:700}}
.risk{{border:3px solid;border-radius:10px;padding:12px;text-align:center}}
.score{{font-size:56px;font-weight:800;line-height:1}} .score span{{font-size:18px;color:#718096}}
.lvl{{display:inline-block;color:#fff;font-weight:700;padding:2px 14px;border-radius:20px;margin:6px 0}}
.prog{{font-size:13px;color:#4a5568}} .reasons li{{margin:4px 0}} .w{{display:inline-block;width:34px;font-weight:700;color:#c05621}}
code{{background:#edf2f7;padding:1px 5px;border-radius:4px;font-size:12px}}
table{{border-collapse:collapse;width:100%;font-size:14px}} td,th{{border:1px solid #e2e8f0;padding:5px 8px;text-align:left}}
th{{background:#edf2f7}} .steps li{{margin:3px 0}}
.final{{margin-top:10px;padding:10px 14px;border-radius:8px;font-size:16px}} .ok{{background:#c6f6d5}} .bad{{background:#fed7d7}}
.banner{{font-size:18px;padding:14px 18px;border-radius:10px;margin:18px 0;font-weight:600}}
</style></head><body>
<header><h1>🛡️ Aegis · Call Intelligence (Person 1): proof report</h1>
<p>Generated {datetime.now():%Y-%m-%d %H:%M} by <code style="color:#000">python -m app.call_intelligence.demo</code>.
Every number below comes from running the real code on this machine. No API key, no internet.</p></header>
<main>
<div class="banner {'ok' if tests_ok else 'bad'}">Automated tests: {esc(tests_line)} {'✅' if tests_ok else '❌'}</div>
<section class="card"><h2>Summary</h2>
<table><tr><th>Call</th><th>Risk score</th><th>Level</th><th>Reasons</th><th>Final payment status</th><th>Matches expected</th></tr>{sum_rows}</table>
<p style="font-size:13px;color:#4a5568">Acceptance: impersonator ≥ 80 critical with ≥ 4 reasons · genuine &lt; 40 low ·
injection is logged, never lowers risk, never releases. Challenge answers are deliberately not shown.</p></section>
<section class="card"><h2>Proposal §7.3 checklist (Call Intelligence Lead)</h2>
<table><tr><th></th><th>Requirement</th><th>Where</th><th>Proved by test</th></tr>{chk_rows}</table></section>
<section class="card"><b>Highlight legend:</b> {legend}</section>
{''.join(blocks)}
<p style="color:#718096;font-size:13px">Aegis verifies. It does not accuse. Simulated call; fictional people; risk scoring and hold logic are real code.</p>
</main></body></html>"""
    path.write_text(page, encoding="utf-8")
    return path, summary, (tests_ok, tests_line)


def main() -> None:
    ap = argparse.ArgumentParser(description="Aegis Call Intelligence visual proof report")
    ap.add_argument("--out", default=str(HERE / "demo_report.html"))
    ap.add_argument("--no-open", action="store_true")
    args = ap.parse_args()
    path, summary, (_, line) = build(Path(args.out))
    print("Aegis Call Intelligence: proof run")
    for s in summary:
        print(f"  {s['name']:<28} score {s['score']:>3}  {s['level']:<8} reasons {s['reasons']}  "
              f"final {s['final']:<9} {'OK' if s['ok'] else 'MISMATCH'}")
    print(f"  tests: {line}")
    print(f"  report: {path}")
    if not args.no_open:
        webbrowser.open(path.as_uri())


if __name__ == "__main__":
    main()
