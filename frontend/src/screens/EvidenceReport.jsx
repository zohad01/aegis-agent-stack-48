import { useCallback, useEffect, useState } from 'react'
import { CHALLENGE_NAMES, clockTime, money } from '../lib/format.js'
import { paymentStatus, requesterId } from '../state/sessionReducer.js'

const DOT = { frozen: 'bg-frozen', hold: 'bg-hold', released: 'bg-released', guard: 'bg-guard', plain: 'bg-ink/30' }
const KIND = { transcript: 'Speech', instruction: 'Payment', risk: 'Risk score', decision: 'Decision', challenge: 'Challenge', guard: 'Safeguard', system: 'Connection' }
const OUTCOME = { RELEASED: 'Released after verification', BLOCKED: 'Blocked, verification not completed', HELD: 'Frozen, awaiting verification', CHALLENGING: 'Frozen, verification in progress', VERIFIED: 'Verified, releasing', PENDING: 'Pending verification' }

export function EvidenceReport({ session, onBackToCall }) {
  const { state, actions, api } = session
  const [ledger, setLedger] = useState({ status: 'idle', data: null, error: null })

  const load = useCallback(async () => {
    if (!state.sessionId) return
    setLedger({ status: 'loading', data: null, error: null })
    try { setLedger({ status: 'ready', data: await actions.loadEvidence(), error: null }) } catch (e) { setLedger({ status: 'error', data: null, error: e.message }) }
  }, [state.sessionId, actions])
  useEffect(() => { load() }, [load])

  const status = paymentStatus(state)
  const reqId = requesterId(state)
  const requester = reqId ? state.participants[reqId]?.speaker_label : '—'
  const ins = state.instruction

  const framed = typeof window !== 'undefined' && window.self !== window.top
  const [copied, setCopied] = useState(null)
  const buildReport = () => ({
      generated_at: new Date().toISOString(), mode: api.mode, session_id: state.sessionId, scenario: state.scenarioId,
      payment_instruction: ins, risk_assessment: state.risk, verification_state: state.verification,
      challenges: state.challengeLog, timeline: state.timeline, ledger: ledger.data,
  })
  const copyJson = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(buildReport(), null, 2)); setCopied('Copied') } catch { setCopied('Copy blocked here') }
    setTimeout(() => setCopied(null), 2500)
  }
  const exportJson = () => {
    const report = buildReport()
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `aegis-evidence-${state.sessionId ?? 'session'}.json` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  if (!state.sessionId) {
    return (
      <div className="mx-auto my-16 max-w-xl text-center">
        <h2 className="text-2xl font-bold">No call to report on yet</h2>
        <p className="mt-2 text-paper-dim">Start a call first. The report fills in as the call happens.</p>
        <button onClick={onBackToCall} className="mt-6 rounded-lg bg-guard px-4 py-2.5 font-bold text-ink">Go to the call</button>
      </div>
    )
  }

  const tone = status === 'RELEASED' ? 'text-released-deep' : status === 'BLOCKED' || status === 'HELD' || status === 'CHALLENGING' ? 'text-frozen' : 'text-ink'

  return (
    <div className="flex-1 bg-paper-white text-ink" data-testid="evidence-report">
      <div className="no-print border-b border-ink/10 bg-paper-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-3 px-6 py-3">
          <button onClick={onBackToCall} className="rounded-lg px-3 py-2 font-semibold ring-1 ring-ink/20 hover:bg-ink/5">Back to the call</button>
          <span className="flex-1" />
          <button onClick={copyJson} className="rounded-lg px-3 py-2 font-semibold ring-1 ring-ink/20 hover:bg-ink/5" aria-live="polite">{copied ?? 'Copy report JSON'}</button>
          {!framed && <button onClick={exportJson} className="rounded-lg px-3 py-2 font-semibold ring-1 ring-ink/20 hover:bg-ink/5">Download JSON</button>}
          {framed
            ? <span className="text-sm text-ink/60">Open the page in its own tab to print or save as PDF.</span>
            : <button onClick={() => window.print()} className="rounded-lg bg-ink px-4 py-2 font-semibold text-paper hover:bg-ink-2">Print or save as PDF</button>}
        </div>
      </div>

      <article className="mx-auto max-w-4xl px-6 py-10">
        <header>
          <p className="text-sm text-ink/60">Aegis evidence report, generated {new Date().toLocaleString('en-US')}</p>
          <h1 className="mt-2 text-5xl font-black w-condensed leading-none">{ins ? `${money(ins.amount, ins.currency)} to ${ins.beneficiary_name ?? 'unnamed beneficiary'}` : 'No payment was requested'}</h1>
          <p className={`mt-3 text-2xl font-bold ${tone}`} data-testid="evidence-outcome">{OUTCOME[status] ?? 'Call in progress'}</p>
        </header>

        <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-4 border-y border-ink/15 py-6 sm:grid-cols-4">
          <Fact k="Requested by" v={requester} />
          <Fact k="Risk score" v={state.risk ? `${state.risk.risk_score} of 100, ${state.risk.level}` : '—'} />
          <Fact k="Checks passed" v={`${state.challengeLog.filter((c) => c.outcome === 'passed').length} of ${state.challengeLog.length || '—'}`} />
          <Fact k="Session" v={<span className="break-all text-sm">{state.sessionId}</span>} />
        </dl>

        {state.risk?.reasons?.length > 0 && (
          <section className="mt-8">
            <h2 className="text-xl font-bold">Why Aegis held the payment</h2>
            <ul className="mt-3 space-y-1.5">
              {state.risk.reasons.map((r) => <li key={r.code} className="flex justify-between gap-4 border-b border-ink/10 pb-1.5"><span>{r.label}</span><span className="font-semibold">+{r.weight}</span></li>)}
            </ul>
          </section>
        )}

        {state.challengeLog.length > 0 && (
          <section className="mt-8">
            <h2 className="text-xl font-bold">Verification steps</h2>
            <ol className="mt-3 space-y-1.5">
              {state.challengeLog.map((c, i) => (
                <li key={i} className="flex justify-between gap-4 border-b border-ink/10 pb-1.5">
                  <span>{i + 1}. {CHALLENGE_NAMES[c.type] ?? c.type}</span>
                  <span className={c.outcome === 'passed' ? 'font-semibold text-released-deep' : 'font-semibold text-frozen'}>{{ passed: 'Passed', failed: 'Not passed', expired: 'Timed out' }[c.outcome]} at {clockTime(c.at)}</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-sm text-ink/60">Typed answers are never recorded, only whether they matched.</p>
          </section>
        )}

        <section className="mt-10">
          <h2 className="text-xl font-bold">Timeline</h2>
          {state.timeline.length === 0 ? (
            <p className="mt-3 text-ink/60">Nothing has happened on this call yet.</p>
          ) : (
            <ol className="relative mt-4 border-l-2 border-ink/10 pl-6" data-testid="timeline">
              {state.timeline.map((e, i) => (
                <li key={i} className="relative mb-4 break-inside-avoid">
                  <span className={`absolute -left-[31px] top-1.5 h-3 w-3 rounded-full ring-4 ring-paper-white ${DOT[e.tone] ?? DOT.plain}`} />
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-sm text-ink/55">{clockTime(e.at)}</span>
                    <span className="text-sm font-semibold text-ink/55">{KIND[e.kind] ?? e.kind}</span>
                  </div>
                  <div className={`font-semibold ${e.kind === 'decision' ? 'text-lg' : ''}`}>{e.title}</div>
                  {e.detail && <p className={`text-ink/75 ${e.kind === 'transcript' ? 'italic' : ''}`}>{e.kind === 'transcript' ? `“${e.detail}”` : e.detail}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="mt-10">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-xl font-bold">Verification ledger</h2>
            {ledger.status === 'ready' && (
              <span className={`rounded-full px-3 py-1 text-sm font-bold ${ledger.data?.chain_valid ? 'bg-released/15 text-released-deep' : 'bg-frozen/15 text-frozen'}`} data-testid="chain-status">
                {ledger.data?.chain_valid ? 'Hash chain intact' : 'Hash chain broken'}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-ink/60">Kept by the verification engine. Each entry includes the hash of the one before it, so any edit breaks the chain.</p>
          {ledger.status === 'loading' && <p className="mt-4 text-ink/60">Loading the ledger…</p>}
          {ledger.status === 'error' && (
            <p className="mt-4 text-frozen">Couldn't load the ledger: {ledger.error} <button onClick={load} className="no-print ml-2 font-semibold underline">Try again</button></p>
          )}
          {ledger.status === 'ready' && (ledger.data?.entries?.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-ink/55"><tr><th className="py-1.5 pr-3">#</th><th className="pr-3">Entry</th><th className="pr-3">Time</th><th className="pr-3">Hash</th><th>Previous</th></tr></thead>
                <tbody>
                  {ledger.data.entries.map((e) => (
                    <tr key={e.seq} className="border-t border-ink/10">
                      <td className="py-1.5 pr-3">{e.seq}</td>
                      <td className="pr-3 font-semibold">{describe(e)}</td>
                      <td className="pr-3 whitespace-nowrap">{clockTime(e.at)}</td>
                      <td className="pr-3">{e.hash?.slice(0, 10)}</td>
                      <td>{e.prev_hash === 'GENESIS' ? 'start' : e.prev_hash?.slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="mt-4 text-ink/60">No ledger entries yet. They appear once a payment is held.</p>)}
        </section>

        <footer className="mt-12 border-t border-ink/15 pt-4 text-sm text-ink/60">
          Aegis verifies identity before money moves. It does not decide who is honest, and it does not claim to detect deepfakes. {api.mode === 'mock' ? 'This report was produced from mock demo data.' : ''}
        </footer>
      </article>
    </div>
  )
}

function Fact({ k, v }) {
  return <div><dt className="text-sm text-ink/55">{k}</dt><dd className="mt-0.5 font-semibold">{v}</dd></div>
}

function describe(e) {
  const p = e.payload ?? {}
  if (e.kind === 'state_change') return `${p.status}: ${p.why ?? ''}`
  if (e.kind === 'risk_assessment') return `Risk assessment ${p.risk_score} (${p.level})`
  if (e.kind === 'challenge_answer') return `${CHALLENGE_NAMES[p.step] ?? p.step}: ${p.accepted ? 'matched' : 'did not match'}`
  if (e.kind === 'challenge_expired') return `${CHALLENGE_NAMES[p.step] ?? p.step}: timed out`
  if (e.kind === 'release_refused') return `Release refused from ${p.from_status}`
  return e.kind
}
