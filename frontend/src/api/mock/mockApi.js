// In-browser mock of the Aegis backend. Same endpoints, same payload shapes,
// same SSE event names as backend/main.py + Call Intelligence stream_scenario:
//   transcript | instruction | risk | verification | annotation | flagged
import { SCENARIOS } from './scenarios.js'
import { VerificationEngine } from './verificationEngine.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const latency = () => sleep(120 + Math.random() * 180)

export function createMockApi({ speed = 1 } = {}) {
  const engine = new VerificationEngine()
  const sessions = new Map()
  const scale = (ms) => ms / Math.max(0.1, speed)

  async function createSession({ scenario = 'impersonator' } = {}) {
    await latency()
    if (!SCENARIOS[scenario]) throw Object.assign(new Error(`Unknown scenario "${scenario}"`), { status: 400 })
    const session_id = `mock-${scenario.slice(0, 3)}-${Math.random().toString(36).slice(2, 8)}`
    sessions.set(session_id, { scenario, started: false, listeners: new Set(), buffer: [], dropped: false, instructionId: null })
    return { session_id, created_at: new Date().toISOString() }
  }

  function deliver(s, type, payload) {
    if (s.dropped) { s.buffer.push([type, payload]); return }
    s.listeners.forEach((l) => l.onEvent(type, structuredClone(payload)))
  }

  async function play(session_id) {
    const s = sessions.get(session_id)
    const sc = SCENARIOS[s.scenario]
    let clock = 0
    for (let i = 0; i < sc.events.length; i++) {
      const ev = sc.events[i]
      const base = { session_id, speaker_id: ev.speaker_id, speaker_label: ev.speaker_label }
      const event_id = `${session_id}-${sc.scenario_id}-${String(i).padStart(3, '0')}`
      const partialAt = Math.max(clock, ev.delay_ms - 900)
      await sleep(scale(partialAt - clock)); clock = partialAt
      if (s.closed) return
      const words = ev.text.split(' ')
      deliver(s, 'transcript', { ...base, event_id: `${event_id}-p`, text: words.slice(0, Math.ceil(words.length * 0.45)).join(' '), timestamp_ms: partialAt, is_final: false })
      await sleep(scale(ev.delay_ms - clock)); clock = ev.delay_ms
      if (s.closed) return
      deliver(s, 'transcript', { ...base, event_id, text: ev.text, timestamp_ms: ev.delay_ms, is_final: true })

      if (ev.emit) {
        await sleep(scale(450))
        if (!s.instructionId) s.instructionId = `ins-${session_id}`
        const instruction_id = s.instructionId
        if (ev.emit.instruction) {
          deliver(s, 'instruction', { instruction_id, session_id, ...ev.emit.instruction, source_event_id: event_id })
        }
        const risk = { session_id, instruction_id, ...ev.emit.risk }
        deliver(s, 'risk', risk)
        // Register (first time) or escalate while still HELD, as the CI README advises.
        let current = null
        try { current = engine.state(instruction_id) } catch { /* not registered */ }
        if (!current || current.status === 'HELD') {
          await sleep(scale(350))
          deliver(s, 'verification', engine.register(risk))
        }
      }
    }
    deliver(s, 'call_ended', { session_id })
  }

  function openStream(session_id, { onEvent, onStatus }) {
    const s = sessions.get(session_id)
    if (!s) { setTimeout(() => onStatus('error', { message: 'Session not found' }), 0); return { close() {}, reconnectNow() {} } }
    const listener = { onEvent, onStatus }
    s.listeners.add(listener)
    onStatus('connecting')
    setTimeout(() => {
      onStatus('open')
      if (!s.started) { s.started = true; play(session_id) }
    }, scale(500))
    let timer = null
    const restore = () => {
      clearTimeout(timer)
      if (!s.dropped) return
      s.dropped = false
      onStatus('open', { recovered: s.buffer.length })
      const buf = s.buffer.splice(0)
      buf.forEach(([t, p]) => deliver(s, t, p))
    }
    return {
      close() { s.listeners.delete(listener); s.closed = s.listeners.size === 0 },
      reconnectNow: restore,
      // Presenter control: simulate the stream dropping, then auto-reconnecting.
      drop(ms = 5000) {
        s.dropped = true
        onStatus('reconnecting', { retryInMs: ms, attempt: 1 })
        timer = setTimeout(restore, ms)
      },
    }
  }

  async function verifyInstruction(instructionId) {
    await latency()
    try { return engine.startVerification(instructionId) } catch {
      return { instruction_id: instructionId, status: 'HELD', note: 'unknown instruction; register its RiskAssessment first' }
    }
  }

  async function answerChallenge(challengeId, answer) {
    await latency()
    let result = engine.answer(challengeId, answer)
    // Mirrors backend/main.py: the one release path is taken automatically once verified.
    if (result.status === 'VERIFIED') result = { ...result, ...engine.release(result.instruction_id) }
    return result
  }

  async function getEvidence(session_id) {
    await latency()
    const chain_valid = await engine.evidence.verify()
    const insId = sessions.get(session_id)?.instructionId
    const mine = (e) => e.payload?.session_id === session_id || (insId && e.payload?.instruction_id === insId)
    return { session_id, entries: engine.evidence.entries.filter(mine), chain_valid }
  }

  return { mode: 'mock', createSession, openStream, verifyInstruction, answerChallenge, getEvidence }
}
