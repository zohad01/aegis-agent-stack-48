import { useEffect, useState } from 'react'
import { Signal } from './icons.jsx'

export function ConnectionBanner({ connection, onReconnect }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id) }, [])
  const { status, retryInMs, since, attempt } = connection
  if (status === 'open' || status === 'idle' || status === 'closed') return null
  if (status === 'connecting') {
    return (
      <div className="flex items-center justify-center gap-2 bg-ink-3 px-4 py-2 text-paper-dim" role="status" data-testid="connecting-banner">
        <span className="h-2 w-2 rounded-full bg-guard motion-safe:animate-pulse" /> Connecting to the live call…
      </div>
    )
  }
  const secs = Math.max(0, Math.ceil((since + retryInMs - now) / 1000))
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-hold px-4 py-3 text-ink" role="alert" data-testid="reconnect-banner">
      <Signal className="h-5 w-5" />
      <span className="font-semibold">Live stream lost.</span>
      <span>{secs > 0 ? `Reconnecting in ${secs}s` : 'Reconnecting…'}{attempt > 1 ? ` (attempt ${attempt})` : ''}. Payments stay frozen while offline; nothing is released.</span>
      <button onClick={onReconnect} className="rounded-lg bg-ink px-3 py-1.5 font-semibold text-paper hover:bg-ink-2">Reconnect now</button>
    </div>
  )
}

export function ErrorPanel({ title, message, onRetry, onBack }) {
  return (
    <div className="mx-auto my-16 max-w-xl rounded-2xl bg-ink-2 p-8 ring-1 ring-frozen/60" role="alert" data-testid="error-panel">
      <h2 className="text-2xl font-bold">{title}</h2>
      <p className="mt-2 text-paper-dim">{message}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {onRetry && <button onClick={onRetry} className="rounded-lg bg-guard px-4 py-2.5 font-bold text-ink hover:bg-guard/90">Try again</button>}
        {onBack && <button onClick={onBack} className="rounded-lg px-4 py-2.5 font-semibold ring-1 ring-ink-line hover:bg-ink-3">Back to scenarios</button>}
      </div>
    </div>
  )
}
