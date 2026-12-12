import { Check, Shield, ShieldCheck } from './icons.jsx'
import { initials } from '../lib/format.js'

const BADGE = {
  unverified: { text: 'Unverified', cls: 'border-paper-dim/60 text-paper-dim' },
  verifying: { text: 'Verifying', cls: 'border-hold bg-hold/15 text-hold' },
  verified: { text: 'Verified', cls: 'border-released bg-released/20 text-[#7EE0A6]' },
}

export function VerificationBadge({ badge }) {
  const b = BADGE[badge] ?? BADGE.unverified
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-semibold ${b.cls}`}>
      {badge === 'verifying' && <span className="h-2 w-2 rounded-full bg-hold motion-safe:animate-pulse" />}
      {badge === 'verified' && <Check className="w-3.5 h-3.5" />}
      {b.text}
    </span>
  )
}

export function ParticipantTile({ label, status, speaking, isHost, role }) {
  return (
    <div
      className={`relative aspect-video min-h-[150px] rounded-2xl bg-ink-3 overflow-hidden transition-shadow ${speaking ? 'ring-4 ring-guard/80' : 'ring-1 ring-ink-line'}`}
      aria-label={`${label}, ${status.badge}`}
    >
      <div className="absolute left-3 top-3 flex items-center gap-2"><VerificationBadge badge={status.badge} /></div>
      <div className="h-full grid place-items-center">
        <div className="grid h-24 w-24 place-items-center rounded-full bg-ink-2 text-4xl font-bold w-semi text-paper/90 ring-1 ring-ink-line">
          {initials(label)}
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-ink/90 to-transparent px-4 pb-3 pt-8">
        <div>
          <div className="text-lg font-semibold leading-tight">{label}</div>
          <div className="text-sm text-paper-dim">{status.note ?? (isHost ? 'You' : role)}</div>
        </div>
        {speaking && <SpeakingBars />}
      </div>
    </div>
  )
}

function SpeakingBars() {
  return (
    <div className="flex h-5 items-end gap-[3px]" aria-label="Speaking">
      {[0.5, 1, 0.7].map((h, i) => (
        <span key={i} className="w-1 rounded bg-guard motion-safe:animate-pulse" style={{ height: `${h * 100}%`, animationDelay: `${i * 150}ms` }} />
      ))}
    </div>
  )
}

const AEGIS_LINE = {
  connecting: ['Joining the call', 'guard'],
  listening: ['Listening for payment requests', 'guard'],
  pending: ['Checking this payment request', 'hold'],
  HELD: ['Holding the payment', 'frozen'],
  CHALLENGING: ['Verifying identity', 'hold'],
  VERIFIED: ['Identity verified', 'released'],
  RELEASED: ['Payment released after verification', 'released'],
  BLOCKED: ['Payment blocked, verification not completed', 'frozen'],
}

export function AegisTile({ mode }) {
  const [line, tone] = AEGIS_LINE[mode] ?? AEGIS_LINE.listening
  const toneCls = { guard: 'text-guard', hold: 'text-hold', frozen: 'text-[#FF6B7D]', released: 'text-[#7EE0A6]' }[tone]
  const Icon = mode === 'VERIFIED' || mode === 'RELEASED' ? ShieldCheck : Shield
  return (
    <div className="relative aspect-video min-h-[150px] rounded-2xl bg-ink-2 ring-2 ring-guard/60 overflow-hidden" aria-live="polite">
      <div className="absolute left-3 top-3">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-guard/70 bg-guard/10 px-2.5 py-1 text-sm font-semibold text-guard">Guardian</span>
      </div>
      <div className="h-full grid place-items-center">
        <div className="relative grid place-items-center">
          {(mode === 'listening' || mode === 'CHALLENGING' || mode === 'pending') && (
            <span className="absolute h-28 w-28 rounded-full border-2 border-guard/40 motion-safe:animate-ping" style={{ animationDuration: '2.6s' }} />
          )}
          <Icon className={`relative h-20 w-20 ${toneCls}`} strokeWidth={1.6} />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 px-4 pb-3 pt-8 bg-gradient-to-t from-ink/90 to-transparent">
        <div className="text-lg font-semibold leading-tight">Aegis</div>
        <div className={`text-sm font-medium ${toneCls}`}>{line}</div>
      </div>
    </div>
  )
}
