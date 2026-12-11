// Aegis frontend shell — Product Experience Lead builds from here (Prompt 3).
// Screens to build: call room, payment card, freeze moment, challenge overlay,
// evidence report. Consume SSE from GET /sessions/{id}/stream (see CONTRACTS.md).
// Build against mock data first; swap in the real API Saturday evening.
export default function App() {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-aegis-navy text-white px-6 py-4 flex items-center justify-between">
        <div className="text-xl font-bold tracking-wide">🛡️ Aegis</div>
        <div className="text-sm text-slate-300">Aegis verifies. It does not accuse.</div>
      </header>
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-4 p-4">
        <section className="lg:col-span-2 bg-white rounded-xl shadow p-4">
          <h2 className="font-semibold mb-2">Call Room</h2>
          <p className="text-slate-500 text-sm">
            Participant tiles with verification badges and the Aegis guardian tile go here.
          </p>
        </section>
        <aside className="space-y-4">
          <section className="bg-white rounded-xl shadow p-4">
            <h2 className="font-semibold mb-2">Payment</h2>
            <p className="text-slate-500 text-sm">Payment card and freeze moment go here.</p>
          </section>
          <section className="bg-white rounded-xl shadow p-4">
            <h2 className="font-semibold mb-2">Live Transcript</h2>
            <p className="text-slate-500 text-sm">Transcript stream with highlighted payment phrases goes here.</p>
          </section>
        </aside>
      </main>
    </div>
  )
}
