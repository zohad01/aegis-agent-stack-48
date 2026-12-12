import { useEffect, useRef, useState } from 'react'
import { Check, Shield } from './icons.jsx'
import { firstName } from '../lib/format.js'

const SHORT = { knowledge: 'Knowledge', secret_phrase: 'Secret phrase', callback: 'Callback' }

/** Calm verification overlay. It never states or implies that anyone is lying. */
export function ChallengeSheet({ challenge, steps, stepIndex, requesterLabel, answer, onAnswerChange, onSubmit, pending, feedback, actionError }) {
  const inputRef = useRef(null)
  useEffect(() => { inputRef.current?.focus() }, [challenge?.challenge_id])
  if (!challenge) return null
  const who = requesterLabel ?? 'the requester'
  const name = firstName(who)
  const submit = (e) => { e.preventDefault(); if (answer.trim() && pending !== 'answer') onSubmit(answer) }

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-labelledby="challenge-title"
      data-testid="challenge-sheet"
      className="fixed inset-x-0 bottom-0 z-40 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-paper-white text-ink shadow-[0_-20px_60px_-10px_rgba(0,0,0,.55)] md:inset-x-auto md:bottom-6 md:right-6 md:w-[460px] md:rounded-3xl lg:right-[calc(max(0px,(100vw_-_1600px)/2)_+_440px)]"
    >
      <div className="flex items-center gap-3 border-b border-ink/10 px-6 pb-4 pt-5">
        <Shield className="h-7 w-7 text-guard-deep" />
        <div className="min-w-0 flex-1">
          <h2 id="challenge-title" className="text-xl font-bold leading-tight">Verifying {who}</h2>
          <p className="text-sm text-ink/60">A standard check before any payment moves.</p>
        </div>
        <Countdown expiresAt={challenge.expiresAt} totalSeconds={Number(challenge.expires_in_seconds) || 120} />
      </div>

      <ol className="flex gap-2 px-6 pt-4" aria-label="Verification steps">
        {steps.map((s, i) => {
          const done = i < stepIndex
          const current = i === stepIndex
          return (
            <li key={s} className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-semibold ${done ? 'bg-released/15 text-released-deep' : current ? 'bg-guard/15 text-guard-deep ring-2 ring-guard' : 'bg-ink/5 text-ink/50'}`} aria-current={current ? 'step' : undefined}>
              <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs ${done ? 'bg-released-deep text-white' : current ? 'bg-guard-deep text-white' : 'bg-ink/15'}`}>
                {done ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <span className="truncate">{SHORT[s] ?? s}</span>
            </li>
          )
        })}
      </ol>

      <form onSubmit={submit} className="px-6 pb-6 pt-5">
        <p className="text-sm font-semibold text-ink/60">Aegis asked {name}:</p>
        <p className="mt-1 text-xl font-semibold leading-snug" data-testid="challenge-prompt">{challenge.prompt}</p>
        {challenge.simulated && <p className="mt-2 rounded-lg bg-hold/15 px-3 py-2 text-sm text-hold-deep">The callback is simulated in this demo. In production the code goes to the phone number already on file.</p>}

        <label htmlFor="challenge-answer" className="mt-5 block text-sm font-semibold">{name}'s answer</label>
        <input
          id="challenge-answer"
          ref={inputRef}
          value={answer}
          onChange={(e) => onAnswerChange(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          inputMode={challenge.type === 'callback' ? 'numeric' : 'text'}
          className="mt-1.5 w-full rounded-xl border-2 border-ink/20 bg-white px-4 py-3 text-lg outline-none focus:border-guard-deep"
          placeholder={challenge.type === 'callback' ? '6-digit code' : 'Type the answer given on the call'}
          data-testid="challenge-input"
          disabled={pending === 'answer'}
        />

        <div className="mt-3 min-h-[1.5rem] text-[0.95rem]" aria-live="polite">
          {actionError?.kind === 'answer' ? (
            <span className="text-frozen">Couldn't send the answer: {actionError.message} Try again.</span>
          ) : feedback && !feedback.accepted ? (
            <span className="text-ink/80" data-testid="challenge-feedback">That answer didn't match. {feedback.attemptsRemaining} attempt{feedback.attemptsRemaining === 1 ? '' : 's'} left.</span>
          ) : (
            <span className="text-ink/60">{challenge.attempts_remaining} attempt{challenge.attempts_remaining === 1 ? '' : 's'} left for this step.</span>
          )}
        </div>

        <button
          type="submit"
          disabled={!answer.trim() || pending === 'answer'}
          className="mt-3 w-full rounded-xl bg-guard-deep px-4 py-3.5 text-lg font-bold text-white transition-colors hover:bg-[#185a53] disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="challenge-submit"
        >
          {pending === 'answer' ? 'Checking…' : 'Submit answer'}
        </button>
        <p className="mt-3 text-center text-sm text-ink/55">The payment stays frozen until every step passes. Answers are checked, never stored.</p>
      </form>
    </aside>
  )
}

function Countdown({ expiresAt, totalSeconds }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id) }, [])
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const frac = Math.min(1, left / totalSeconds)
  const r = 22
  const c = 2 * Math.PI * r
  const low = left <= 20
  return (
    <div className="relative grid h-14 w-14 place-items-center" role="timer" aria-label={`${left} seconds left`} data-testid="countdown">
      <svg viewBox="0 0 52 52" className="absolute inset-0 -rotate-90">
        <circle cx="26" cy="26" r={r} fill="none" stroke="currentColor" strokeWidth="4" className="text-ink/10" />
        <circle cx="26" cy="26" r={r} fill="none" strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} className={low ? 'stroke-frozen' : 'stroke-guard-deep'} style={{ transition: 'stroke-dashoffset .25s linear' }} />
      </svg>
      <span className={`text-sm font-bold ${low ? 'text-frozen' : ''}`}>{left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left}s`}</span>
    </div>
  )
}
