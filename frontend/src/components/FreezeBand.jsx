import { useEffect, useState } from 'react'
import { Lock, ShieldCheck, Stop } from './icons.jsx'
import { CHALLENGE_NAMES, clockTime, firstName, money } from '../lib/format.js'

/**
 * The demo moment. Full-width, readable from across the room.
 * status: HELD | CHALLENGING | VERIFIED | RELEASED | BLOCKED
 */
export function FreezeBand({ status, instruction, risk, requesterLabel, verifiedProof, challenge, totalSteps, releaseRefused, autoVerifyAt, onBeginVerification, pending, actionError }) {
  if (!status || !instruction) return null
  const amount = money(instruction.amount, instruction.currency)
  const to = `${instruction.beneficiary_name || 'an unnamed beneficiary'}${instruction.beneficiary_account_last4 ? `, account ending ${instruction.beneficiary_account_last4}` : ''}`
  const who = requesterLabel ?? 'the requester'

  if (status === 'RELEASED' && verifiedProof) {
    const steps = verifiedProof.steps.length ? verifiedProof.steps.map((s) => CHALLENGE_NAMES[s] ?? s) : ['identity checks']
    return (
      <Band tone="released" testId="released-band">
        <BandIcon><ShieldCheck className="h-full w-full" strokeWidth={1.8} /></BandIcon>
        <div className="min-w-0">
          <h2 className="text-[clamp(3.25rem,9vw,8.5rem)] font-black w-condensed leading-[0.88] tracking-tight">Payment released</h2>
          <p className="mt-3 text-[clamp(1.15rem,2.2vw,1.75rem)] font-semibold leading-snug">
            {who} verified their identity with Aegis by {joinWords(steps.map((s) => s.toLowerCase()))} at {clockTime(verifiedProof.at)}.
          </p>
          <p className="mt-1 text-[clamp(1rem,1.6vw,1.25rem)] text-white/85">Released by the verification engine, the only way a payment can be released.</p>
        </div>
        <Amount amount={amount} to={to} />
      </Band>
    )
  }

  if (status === 'VERIFIED') {
    return (
      <Band tone="released" testId="verified-band">
        <BandIcon><ShieldCheck className="h-full w-full" strokeWidth={1.8} /></BandIcon>
        <div className="min-w-0">
          <h2 className="text-[clamp(3.25rem,9vw,8.5rem)] font-black w-condensed leading-[0.88] tracking-tight">Identity verified</h2>
          <p className="mt-3 text-[clamp(1.15rem,2.2vw,1.75rem)] font-semibold">Releasing the payment now.</p>
        </div>
        <Amount amount={amount} to={to} />
      </Band>
    )
  }

  if (status === 'BLOCKED') {
    return (
      <Band tone="blocked" testId="blocked-band">
        <BandIcon><Stop className="h-full w-full" strokeWidth={1.8} /></BandIcon>
        <div className="min-w-0">
          <h2 className="text-[clamp(3.25rem,9vw,8.5rem)] font-black w-condensed leading-[0.88] tracking-tight">Payment blocked</h2>
          <p className="mt-3 text-[clamp(1.15rem,2.2vw,1.75rem)] font-semibold leading-snug">
            {who}'s identity could not be verified, so this payment will not be sent.
          </p>
          <p className="mt-1 text-[clamp(1rem,1.6vw,1.25rem)] text-white/85">
            Confirm the request with {firstName(who)} through a known channel before trying again. This is a verification result, not an accusation.
          </p>
        </div>
        <Amount amount={amount} to={to} />
      </Band>
    )
  }

  // HELD, CHALLENGING, or a refused release: the freeze.
  const topReasons = (risk?.reasons ?? []).slice(0, 2).map((r) => r.label)
  return (
    <Band tone="frozen" testId="freeze-band">
      <BandIcon seal><Lock className="h-full w-full" strokeWidth={1.8} /></BandIcon>
      <div className="min-w-0">
        <h2 className="text-[clamp(3.5rem,10vw,9.5rem)] font-black w-condensed leading-[0.86] tracking-tight">Payment frozen</h2>
        <p className="mt-3 text-[clamp(1.15rem,2.2vw,1.75rem)] font-semibold leading-snug">
          Held until {who} verifies their identity.
        </p>
        <p className="mt-1 max-w-[62ch] text-[clamp(1rem,1.6vw,1.25rem)] text-white/90">
          {topReasons.length ? `Why: ${topReasons.join('. ')}.` : 'Every payment is verified before it moves, even routine ones.'}
        </p>
        <StatusLine status={status} challenge={challenge} totalSteps={totalSteps} autoVerifyAt={autoVerifyAt} onBegin={onBeginVerification} pending={pending} actionError={actionError} who={who} />
        {releaseRefused && (
          <p className="mt-3 rounded-lg bg-black/25 px-3 py-2 text-base" data-testid="release-refused">
            A release signal arrived without a verification record, so it was not applied. The payment stays frozen.
          </p>
        )}
      </div>
      <Amount amount={amount} to={to} />
    </Band>
  )
}

function StatusLine({ status, challenge, totalSteps, autoVerifyAt, onBegin, pending, actionError, who }) {
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(id) }, [])
  if (actionError?.kind === 'verify') {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3 text-lg">
        <span>Couldn't start verification: {actionError.message}</span>
        <button onClick={onBegin} className="rounded-lg bg-white px-4 py-2 font-bold text-frozen-deep">Try again</button>
      </div>
    )
  }
  if (status === 'CHALLENGING' && challenge) {
    const step = Math.min(totalSteps, (challenge.stepIndex ?? 0) + 1)
    return (
      <p className="mt-4 inline-flex items-center gap-3 rounded-full bg-black/25 px-4 py-2 text-lg font-semibold">
        <span className="h-2.5 w-2.5 rounded-full bg-hold motion-safe:animate-pulse" />
        Verifying {firstName(who)}: step {step} of {totalSteps}, {CHALLENGE_NAMES[challenge.type]?.toLowerCase()}
      </p>
    )
  }
  const secs = autoVerifyAt ? Math.max(0, Math.ceil((autoVerifyAt - Date.now()) / 1000)) : null
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 text-lg">
      <span className="font-semibold">{pending === 'verify' ? 'Starting verification…' : secs != null ? `Aegis starts verification in ${secs}s` : 'Ready to verify'}</span>
      {pending !== 'verify' && (
        <button onClick={onBegin} className="no-print rounded-lg bg-white px-4 py-2 font-bold text-frozen-deep hover:bg-white/90">Start verification now</button>
      )}
    </div>
  )
}

const joinWords = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)

function Band({ tone, children, testId }) {
  const bg = { frozen: 'bg-frozen', blocked: 'bg-frozen-deep', released: 'bg-released-deep' }[tone]
  return (
    <section role="alert" aria-live="assertive" data-testid={testId} className={`${bg} relative overflow-hidden text-white motion-safe:animate-drop`}>
      {tone !== 'released' && <div className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'repeating-linear-gradient(135deg, #000 0 22px, transparent 22px 44px)' }} />}
      <div className="relative mx-auto grid max-w-[1600px] grid-cols-1 items-center gap-6 px-6 py-7 md:grid-cols-[auto_1fr_auto] md:gap-8 md:px-10 md:py-9">
        {children}
      </div>
    </section>
  )
}

function BandIcon({ children, seal }) {
  return (
    <div className={`hidden h-28 w-28 rounded-full border-4 border-white/90 p-5 md:block lg:h-36 lg:w-36 lg:p-7 ${seal ? 'motion-safe:animate-seal' : ''}`}>
      {children}
    </div>
  )
}

function Amount({ amount, to }) {
  return (
    <div className="md:text-right">
      <div className="text-[clamp(2.5rem,5.5vw,5rem)] font-black w-condensed leading-none" data-testid="band-amount">{amount}</div>
      <div className="mt-1 max-w-[22ch] text-[clamp(1rem,1.5vw,1.25rem)] text-white/90 md:ml-auto">to {to}</div>
    </div>
  )
}
