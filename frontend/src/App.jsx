import { useEffect, useMemo, useState } from 'react'
import { readConfig } from './api/index.js'
import { SCENARIOS } from './api/mock/scenarios.js'
import { Shield } from './components/icons.jsx'
import { ErrorPanel } from './components/StatusBanners.jsx'
import { CallRoom } from './screens/CallRoom.jsx'
import { EvidenceReport } from './screens/EvidenceReport.jsx'
import { Lobby } from './screens/Lobby.jsx'
import { ControlCenter } from './screens/ControlCenter.jsx'
import { useAegisSession } from './state/useAegisSession.js'
import { callHref, evidenceHref, homeHref, parseRoute } from './lib/routes.js'

// Hash routes (see lib/routes.js): #start, #<scenario>, #<scenario>-evidence
function useRoute() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const on = () => { setHash(window.location.hash); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return parseRoute(hash)
}

function TopBar({ mode, scenario, sub }) {
  return (
    <header className="no-print flex items-center gap-4 border-b border-ink-line bg-ink px-5 py-3">
      <a href={homeHref} className="flex items-center gap-2 text-xl font-bold w-wide" aria-label="Aegis home">
        <Shield className="h-7 w-7 text-guard" /> Aegis
      </a>
      <span className="hidden text-paper-dim md:inline">Aegis verifies. It does not accuse.</span>
      <a href="#control" className="rounded-lg px-3 py-1.5 text-sm font-semibold text-paper-dim hover:text-paper">Control Center</a><span className="flex-1" />
      {scenario && (
        <nav className="flex gap-1 text-sm font-semibold" aria-label="Call views">
          <a href={callHref(scenario)} className={`rounded-lg px-3 py-1.5 ${sub ? 'text-paper-dim hover:text-paper' : 'bg-ink-3'}`} aria-current={sub ? undefined : 'page'}>Call</a>
          <a href={evidenceHref(scenario)} className={`rounded-lg px-3 py-1.5 ${sub ? 'bg-ink-3' : 'text-paper-dim hover:text-paper'}`} aria-current={sub ? 'page' : undefined}>Evidence</a>
        </nav>
      )}
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${mode === 'mock' ? 'bg-hold/15 text-hold' : 'bg-guard/15 text-guard'}`} title={mode === 'mock' ? 'Demo data generated in this browser' : 'Live backend'}>
        {mode === 'mock' ? 'Demo data' : 'Live'}
      </span>
    </header>
  )
}

function Session({ scenario, sub, config }) {
  const session = useAegisSession({ scenarioId: scenario, config })
  const back = () => { window.location.hash = homeHref }
  return sub === 'evidence'
    ? <EvidenceReport session={session} onBackToCall={() => { window.location.hash = callHref(scenario) }} />
    : <CallRoom session={session} config={config} onBack={back} />
}

export default function App() {
  const config = useMemo(() => readConfig(), [])
  const { view, scenario, sub } = useRoute()
  const known = view === 'call' && SCENARIOS[scenario]
  return (
    <div className="flex min-h-screen flex-col">
      <TopBar mode={config.mode} scenario={known ? scenario : null} sub={sub} />
      {view === 'lobby' && <Lobby config={config} />}
      {view === 'control' && <ControlCenter config={config} />}
      {view === 'call' && known && <Session key={scenario} scenario={scenario} sub={sub} config={config} />}
      {view === 'call' && !known && <ErrorPanel title="That call doesn't exist" message={`There's no scenario called "${scenario ?? ''}". Pick one of the demo calls instead.`} onBack={() => { window.location.hash = homeHref }} />}
      {view === 'notfound' && <ErrorPanel title="Page not found" message="This link doesn't point to a call or a report." onBack={() => { window.location.hash = homeHref }} />}
    </div>
  )
}
