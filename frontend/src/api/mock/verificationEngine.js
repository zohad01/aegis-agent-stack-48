// Browser port of backend/app/verification/engine.py so the mock demo behaves
// exactly like the real engine: same policy, prompts, attempts, expiry and the
// single release path (HELD -> CHALLENGING -> VERIFIED -> RELEASED).

export const POLICY = {
  low: ['knowledge'],
  medium: ['knowledge', 'secret_phrase'],
  high: ['knowledge', 'secret_phrase', 'callback'],
  critical: ['knowledge', 'secret_phrase', 'callback'],
}

export const CHALLENGE_PROMPTS = {
  knowledge: "Knowledge check: what is the internal codename of this quarter's finance project?",
  secret_phrase: 'Say the pre-agreed secret phrase for payment approvals.',
  callback: 'Simulated out-of-band callback: enter the 6-digit code sent to the known number on file.',
}

// Seeded-demo answers, identical to the backend defaults.
export const DEMO_ANSWERS = { knowledge: 'blue ledger', secret_phrase: 'harbor light', callback: '482913' }

const norm = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const nowIso = () => new Date().toISOString()

function sortedJson(v) {
  if (Array.isArray(v)) return `[${v.map(sortedJson).join(', ')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}: ${sortedJson(v[k])}`).join(', ')}}`
  return JSON.stringify(v)
}

async function sha256(text) {
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  // Fallback for non-secure contexts (FNV-1a, demo only).
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0').repeat(8)
}

export class EvidenceLog {
  constructor() { this.entries = []; this._chain = Promise.resolve() }
  append(kind, payload) {
    this._chain = this._chain.then(async () => {
      const prev = this.entries.length ? this.entries[this.entries.length - 1].hash : 'GENESIS'
      const entry = { seq: this.entries.length, kind, payload: structuredClone(payload), prev_hash: prev, at: nowIso() }
      entry.hash = await sha256(sortedJson(entry))
      this.entries.push(entry)
    })
    return this._chain
  }
  async verify() {
    await this._chain
    let prev = 'GENESIS'
    for (const e of this.entries) {
      if (e.prev_hash !== prev) return false
      const { hash, ...body } = e
      if ((await sha256(sortedJson(body))) !== hash) return false
      prev = hash
    }
    return true
  }
}

export class VerificationEngine {
  constructor({ answers = {}, maxAttempts = 3, ttlSeconds = 120, clock = () => Date.now() / 1000 } = {}) {
    this.answers = { ...DEMO_ANSWERS, ...answers }
    this.maxAttempts = maxAttempts
    this.ttl = ttlSeconds
    this.clock = clock
    this.ins = new Map()
    this.evidence = new EvidenceLog()
  }

  _state(i) {
    return { session_id: i.session_id, instruction_id: i.instruction_id, status: i.status, challenge_step: i.challenge_step, updated_at: nowIso() }
  }
  _transition(i, status, why) {
    i.status = status
    const s = this._state(i)
    this.evidence.append('state_change', { ...s, why })
    return s
  }
  _get(id) {
    const i = this.ins.get(id)
    if (!i) throw new Error(`unknown instruction: ${id}`)
    return i
  }

  register(risk) {
    const level = risk.level ?? 'critical'
    if (!POLICY[level]) throw new Error(`unknown risk level: ${level}`)
    const i = { session_id: risk.session_id, instruction_id: risk.instruction_id, risk_level: level, status: 'HELD', challenge_step: 0, attempts: 0, challenge_id: null, expires_at: null }
    this.ins.set(i.instruction_id, i)
    this.evidence.append('risk_assessment', risk)
    return this._transition(i, 'HELD', 'payment instruction held pending verification')
  }

  startVerification(id) {
    const i = this._get(id)
    if (i.status !== 'HELD') return { ...this._state(i), challenge: null, note: `cannot start verification from ${i.status}` }
    return this._issue(i)
  }

  answer(challengeId, text) {
    const i = [...this.ins.values()].find((x) => x.challenge_id === challengeId)
    if (!i || i.status !== 'CHALLENGING') return { challenge_id: challengeId, accepted: false, note: 'no active challenge with that id; payment state unchanged' }
    const step = POLICY[i.risk_level][i.challenge_step]
    if (this.clock() > (i.expires_at ?? 0)) {
      this.evidence.append('challenge_expired', { instruction_id: i.instruction_id, step })
      return { challenge_id: challengeId, accepted: false, ...this._transition(i, 'BLOCKED', 'challenge expired; payment stays blocked') }
    }
    const accepted = norm(text) === norm(this.answers[step])
    this.evidence.append('challenge_answer', { instruction_id: i.instruction_id, step, accepted })
    if (!accepted) {
      i.attempts += 1
      if (i.attempts >= this.maxAttempts) return { challenge_id: challengeId, accepted: false, ...this._transition(i, 'BLOCKED', 'challenge attempts exhausted') }
      return { challenge_id: challengeId, accepted: false, attempts_remaining: this.maxAttempts - i.attempts, ...this._state(i) }
    }
    i.challenge_step += 1
    i.attempts = 0
    if (i.challenge_step >= POLICY[i.risk_level].length) {
      return { challenge_id: challengeId, accepted: true, ...this._transition(i, 'VERIFIED', 'all required challenges passed') }
    }
    return { challenge_id: challengeId, accepted: true, ...this._issue(i) }
  }

  release(id) {
    const i = this._get(id)
    if (i.status !== 'VERIFIED') {
      this.evidence.append('release_refused', { instruction_id: id, from_status: i.status })
      return { ...this._state(i), released: false, note: 'release refused: verification has not passed' }
    }
    return { ...this._transition(i, 'RELEASED', 'verified identity; payment released'), released: true }
  }

  _issue(i) {
    const step = POLICY[i.risk_level][i.challenge_step]
    i.challenge_id = crypto.randomUUID ? crypto.randomUUID() : `ch-${Math.random().toString(36).slice(2)}`
    i.expires_at = this.clock() + this.ttl
    const s = this._transition(i, 'CHALLENGING', `challenge issued: ${step}`)
    return {
      ...s,
      challenge: { challenge_id: i.challenge_id, type: step, prompt: CHALLENGE_PROMPTS[step], simulated: step === 'callback', attempts_remaining: this.maxAttempts, expires_in_seconds: this.ttl },
    }
  }

  state(id) { return this._state(this._get(id)) }
}
