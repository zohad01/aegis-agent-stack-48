import { money } from '../lib/format.js'

const STAMP = {
  PENDING: ['Pending verification', 'border-hold-deep text-hold-deep'],
  HELD: ['Frozen', 'border-frozen text-frozen'],
  CHALLENGING: ['Frozen · verifying', 'border-frozen text-frozen'],
  VERIFIED: ['Verified', 'border-released-deep text-released-deep'],
  RELEASED: ['Released', 'border-released-deep text-released-deep'],
  BLOCKED: ['Blocked', 'border-frozen-deep text-frozen-deep'],
}

// Reason segments cycle through warm tones; each segment's width is its weight.
const SEG = ['#D7263D', '#E4573D', '#EE8434', '#F2A900', '#C9862B', '#A35C2E', '#7A4A33']

export function RiskBreakdown({ risk, history }) {
  if (!risk) {
    return <p className="text-sm text-ink/60">Scoring this request…</p>
  }
  const total = risk.reasons.reduce((s, r) => s + r.weight, 0)
  const capped = total > risk.risk_score
  const scale = Math.max(100, total)
  const rose = history.length > 1 && history[0].score !== risk.risk_score
  const levelCls = { low: 'text-released-deep', medium: 'text-hold-deep', high: 'text-frozen', critical: 'text-frozen' }[risk.level]
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <div className="flex items-baseline gap-2">
          <span className={`text-5xl font-extrabold w-condensed leading-none ${levelCls}`} data-testid="risk-score">{risk.risk_score}</span>
          <span className="text-ink/60">of 100 risk</span>
        </div>
        <span className={`text-lg font-bold capitalize ${levelCls}`}>{risk.level}</span>
      </div>
      {rose && <p className="mt-1 text-sm text-ink/60">Rose from {history[0].score} as the call went on.</p>}
      <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-ink/10" role="img" aria-label={`Risk ${risk.risk_score} of 100`}>
        {risk.reasons.map((r, i) => (
          <span key={r.code} style={{ width: `${(r.weight / scale) * 100}%`, background: SEG[i % SEG.length] }} className="h-full border-r border-paper-white/70 last:border-0" />
        ))}
      </div>
      {risk.reasons.length === 0 ? (
        <p className="mt-3 text-[0.95rem] text-ink/70">No risk signals. Aegis still confirms identity before any payment moves.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {risk.reasons.map((r, i) => (
            <li key={r.code} className="grid grid-cols-[0.75rem_1fr_auto] items-start gap-2.5 text-[0.95rem] leading-snug">
              <span className="mt-1.5 h-3 w-3 rounded-sm" style={{ background: SEG[i % SEG.length] }} />
              <span>{r.label}</span>
              <span className="font-semibold">+{r.weight}</span>
            </li>
          ))}
        </ul>
      )}
      {capped && <p className="mt-2 text-sm text-ink/60">Signals add up to {total}; the score is capped at {risk.risk_score} by category limits.</p>}
    </div>
  )
}

export function PaymentTicket({ instruction, risk, riskHistory, status, requesterLabel }) {
  const [stampText, stampCls] = STAMP[status] ?? STAMP.PENDING
  return (
    <article className="relative text-ink" aria-label="Payment instruction" data-testid="payment-ticket">
      <div className="perforation h-2.5 text-paper-white" />
      <div className="rounded-b-2xl bg-paper-white px-6 pb-6 pt-4 shadow-[0_18px_40px_-20px_rgba(0,0,0,.6)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-ink/60">Wire instruction heard on this call</div>
            <div className="mt-1 text-5xl font-extrabold w-condensed tracking-tight" data-testid="payment-amount">{money(instruction.amount, instruction.currency)}</div>
          </div>
          <div
            key={status}
            className={`mt-1 shrink-0 rotate-[-6deg] rounded-md border-[3px] px-2.5 py-1 text-center text-sm font-extrabold uppercase leading-tight tracking-wide motion-safe:animate-stamp ${stampCls}`}
            data-testid="payment-stamp"
          >
            {stampText}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[0.95rem]">
          <dt className="text-ink/60">To</dt><dd className="font-semibold capitalize-first">{instruction.beneficiary_name || 'Not named'}</dd>
          <dt className="text-ink/60">Account</dt><dd className="font-semibold">{instruction.beneficiary_account_last4 ? `ending ${instruction.beneficiary_account_last4}` : 'Not given'}</dd>
          <dt className="text-ink/60">Requested by</dt><dd className="font-semibold">{requesterLabel ?? 'Unknown speaker'}</dd>
          <dt className="text-ink/60">Urgency</dt><dd className={instruction.urgency === 'high' ? 'font-semibold text-frozen' : ''}>{instruction.urgency ?? 'not stated'}</dd>
          <dt className="text-ink/60">Secrecy</dt><dd className={instruction.secrecy_requested ? 'font-semibold text-frozen' : ''}>{instruction.secrecy_requested ? 'Asked to keep it confidential' : 'None requested'}</dd>
        </dl>
        <div className="my-5 border-t-2 border-dashed border-ink/15" />
        <RiskBreakdown risk={risk} history={riskHistory} />
      </div>
    </article>
  )
}

export function PaymentPlaceholder({ connecting }) {
  return (
    <div className="grid min-h-[16rem] place-items-center rounded-2xl border-2 border-dashed border-ink-line p-6 text-center">
      <div>
        <div className="text-lg font-semibold">No payment requested yet</div>
        <p className="mt-1 max-w-xs text-paper-dim">
          {connecting ? 'Joining the call.' : 'When someone asks for money to move, Aegis shows the instruction here and holds it until identity is verified.'}
        </p>
      </div>
    </div>
  )
}
