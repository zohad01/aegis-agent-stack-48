import { SCENARIOS } from '../api/mock/scenarios.js'
import { Lock, ShieldCheck } from '../components/icons.jsx'
import { callHref } from '../lib/routes.js'

export function Lobby({ config }) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-14">
      <h1 className="max-w-[16ch] text-[clamp(3rem,7vw,6rem)] font-black w-condensed leading-[0.9] tracking-tight">
        Aegis joins the call before the money moves.
      </h1>
      <p className="mt-5 max-w-[60ch] text-xl text-paper-dim">
        It listens for payment requests, holds them, and asks the person requesting to prove who they are. Pick a call to watch it work.
      </p>

      <div className="mt-10 grid gap-4 md:grid-cols-2">
        <a href={callHref('impersonator')} className="group rounded-2xl bg-ink-2 p-6 ring-1 ring-ink-line transition-colors hover:ring-frozen focus-visible:ring-frozen" data-testid="start-impersonator">
          <Lock className="h-9 w-9 text-[#FF6B7D]" />
          <h2 className="mt-4 text-2xl font-bold">Urgent request from the CFO</h2>
          <p className="mt-2 text-paper-dim">{SCENARIOS.impersonator.short}</p>
          <span className="mt-5 inline-block font-semibold text-[#FF8C99] group-hover:underline">Join this call</span>
        </a>
        <a href={callHref('genuine')} className="group rounded-2xl bg-ink-2 p-6 ring-1 ring-ink-line transition-colors hover:ring-released focus-visible:ring-released" data-testid="start-genuine">
          <ShieldCheck className="h-9 w-9 text-[#7EE0A6]" />
          <h2 className="mt-4 text-2xl font-bold">Routine monthly payment</h2>
          <p className="mt-2 text-paper-dim">{SCENARIOS.genuine.short}</p>
          <span className="mt-5 inline-block font-semibold text-[#7EE0A6] group-hover:underline">Join this call</span>
        </a>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <a href={callHref('vendor')} className="rounded-2xl bg-ink-2 p-6 ring-1 ring-ink-line hover:ring-frozen"><h2 className="text-2xl font-bold">Vendor bank-detail change</h2><p className="mt-2 text-paper-dim">{SCENARIOS.vendor.short}</p><span className="mt-4 inline-block font-semibold text-[#FF8C99]">Join this call</span></a>
        <a href={callHref('injection')} className="rounded-2xl bg-ink-2 p-6 ring-1 ring-ink-line hover:ring-frozen"><h2 className="text-2xl font-bold">Attack on Aegis itself</h2><p className="mt-2 text-paper-dim">{SCENARIOS.injection.short}</p><span className="mt-4 inline-block font-semibold text-[#FF8C99]">Join this call</span></a>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {[['#control','Live Analysis','Type any payment request. Aegis extracts, scores and holds it.'],['#control','Benchmark 11/12','Twelve fraud cases, measured. The benchmark found gaps; we fixed them.'],['#control','MCP Tools','Other agents verify payments through Aegis before money moves.']].map(([href,t,d]) => (
          <a key={t} href={href} className="rounded-2xl bg-ink-2 p-5 ring-1 ring-ink-line hover:ring-guard"><h3 className="text-xl font-bold">{t}</h3><p className="mt-2 text-paper-dim">{d}</p></a>
        ))}
      </div>
      <p className="mt-8 text-paper-dim">
        {config.mode === 'mock' ? 'Running on demo data in your browser. ' : `Connected to ${config.baseUrl}. `}
        Press P during a call for presenter controls.
      </p>
    </main>
  )
}
