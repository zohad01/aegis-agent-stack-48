import { DEMO_ANSWERS } from '../api/mock/verificationEngine.js'

/**
 * Presenter-only controls. Hidden unless ?presenter=1 or the P key toggles it.
 * Fills the answer box; it never changes payment state directly.
 */
export function PresenterDock({ open, onClose, challenge, onFill, onDrop, onRestart, mode }) {
  if (!open) return null
  const right = challenge ? DEMO_ANSWERS[challenge.type] : null
  return (
    <div className="no-print fixed bottom-4 left-4 z-50 w-72 rounded-2xl bg-ink-3/95 p-4 text-sm shadow-2xl ring-1 ring-ink-line backdrop-blur" data-testid="presenter-dock">
      <div className="mb-3 flex items-center justify-between">
        <span className="font-bold">Presenter</span>
        <button onClick={onClose} className="text-paper-dim hover:text-paper" aria-label="Hide presenter controls">Hide (P)</button>
      </div>
      <div className="space-y-2">
        <button disabled={!right} onClick={() => onFill(right)} className="w-full rounded-lg bg-released-deep px-3 py-2 font-semibold disabled:opacity-40">Fill correct answer</button>
        <button disabled={!challenge} onClick={() => onFill(challenge?.type === 'callback' ? '000000' : 'I don’t remember')} className="w-full rounded-lg bg-frozen-deep px-3 py-2 font-semibold disabled:opacity-40">Fill wrong answer</button>
        {onDrop && <button onClick={() => onDrop(5000)} className="w-full rounded-lg px-3 py-2 font-semibold ring-1 ring-ink-line hover:bg-ink-2">Drop live stream for 5s</button>}
        <button onClick={onRestart} className="w-full rounded-lg px-3 py-2 font-semibold ring-1 ring-ink-line hover:bg-ink-2">Restart this call</button>
      </div>
      <p className="mt-3 text-paper-dim">{mode === 'mock' ? 'Mock data, running in this browser.' : 'Connected to the live backend.'}</p>
    </div>
  )
}
