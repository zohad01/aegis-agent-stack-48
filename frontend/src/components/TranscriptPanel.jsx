import { useEffect, useMemo, useRef } from 'react'
import { KIND_LABEL, segment } from '../lib/highlight.js'

export const MARK = {
  amount: 'bg-hold/25 text-[#FFD36B] decoration-hold',
  account: 'bg-hold/15 text-[#FFD36B] decoration-hold',
  beneficiary: 'bg-hold/15 text-[#FFD36B] decoration-hold',
  urgency: 'bg-frozen/25 text-[#FF8C99] decoration-frozen',
  secrecy: 'bg-frozen/25 text-[#FF8C99] decoration-frozen',
  pressure: 'bg-frozen/20 text-[#FF8C99] decoration-frozen',
  injection: 'bg-guard/20 text-guard decoration-guard line-through',
}

const ts = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

function Line({ ev, spans, interim, sourceEventId }) {
  const parts = useMemo(() => segment(ev.text, spans), [ev.text, spans])
  const isSource = ev.event_id === sourceEventId
  return (
    <li className={`grid grid-cols-[3.25rem_1fr] gap-3 py-2.5 ${interim ? 'opacity-60' : ''}`}>
      <span className="pt-0.5 text-sm text-paper-dim">{ts(ev.timestamp_ms)}</span>
      <div>
        <div className="text-sm font-semibold text-paper-dim">
          {ev.speaker_label}
          {isSource && <span className="ml-2 font-medium text-hold">payment request</span>}
        </div>
        {/* Untrusted text: rendered as text nodes only, never as HTML. */}
        <p className={`text-[1.05rem] leading-relaxed ${interim ? 'italic' : ''}`}>
          {parts.map((p, i) =>
            p.kind ? (
              <mark key={i} title={KIND_LABEL[p.kind]} className={`rounded px-0.5 py-0.5 underline decoration-2 underline-offset-4 ${MARK[p.kind]}`}>{p.text}</mark>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
          {interim && <span className="ml-1 inline-block w-2 motion-safe:animate-pulse">▍</span>}
        </p>
      </div>
    </li>
  )
}

export function TranscriptPanel({ transcript, interim, annotations, sourceEventId, connecting }) {
  const boxRef = useRef(null)
  const interimList = Object.values(interim)
  // Scroll inside the panel only; never move the page (that would push the freeze band off-screen).
  useEffect(() => { const el = boxRef.current; if (el) el.scrollTop = el.scrollHeight }, [transcript.length, interimList.length])

  const kinds = useMemo(() => {
    const set = new Set()
    transcript.forEach((e) => segment(e.text, annotations[e.event_id]).forEach((p) => p.kind && set.add(p.kind)))
    return [...set]
  }, [transcript, annotations])

  return (
    <section className="flex min-h-0 flex-col rounded-2xl bg-ink-2 ring-1 ring-ink-line" aria-label="Live transcript">
      <header className="flex items-baseline justify-between gap-3 border-b border-ink-line px-5 py-3">
        <h2 className="text-lg font-semibold">Live transcript</h2>
        <span className="text-sm text-paper-dim">Payment phrases are highlighted</span>
      </header>
      <div ref={boxRef} className="max-h-[50vh] min-h-[12rem] flex-1 overflow-y-auto px-5" aria-live="polite">
        {transcript.length === 0 && interimList.length === 0 ? (
          <p className="py-10 text-center text-paper-dim">{connecting ? 'Connecting to the call…' : 'No one has spoken yet. Aegis is listening.'}</p>
        ) : (
          <ul className="divide-y divide-ink-line/60">
            {transcript.map((ev) => <Line key={ev.event_id} ev={ev} spans={annotations[ev.event_id]} sourceEventId={sourceEventId} />)}
            {interimList.map((ev) => <Line key={`i-${ev.speaker_id}`} ev={ev} interim />)}
          </ul>
        )}
      </div>
      {kinds.length > 0 && (
        <footer className="flex flex-wrap gap-2 border-t border-ink-line px-5 py-2.5 text-sm">
          {kinds.map((k) => <span key={k} className={`rounded px-2 py-0.5 ${MARK[k]}`}>{KIND_LABEL[k]}</span>)}
        </footer>
      )}
    </section>
  )
}
