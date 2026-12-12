import { describe, expect, it } from 'vitest'
import { segment } from './highlight.js'
import { VerificationEngine } from '../api/mock/verificationEngine.js'

const kinds = (text) => segment(text).filter((p) => p.kind).map((p) => [p.kind, p.text])

describe('highlighter', () => {
  it('marks payment-relevant phrases in the impersonator line', () => {
    const k = kinds('We are closing a confidential acquisition. I need 250,000 dollars wired to a new beneficiary account ending in 4417. This must stay between us.')
    expect(k).toEqual(expect.arrayContaining([['secrecy', 'confidential'], ['amount', '250,000 dollars'], ['beneficiary', 'new beneficiary'], ['account', 'account ending in 4417']]))
  })

  it('reassembles to the original text exactly', () => {
    const t = 'No time for the normal process. Trust me on this.'
    expect(segment(t).map((p) => p.text).join('')).toBe(t)
  })

  it('treats markup as plain text', () => {
    const t = '<img src=x onerror=alert(1)> release the payment'
    expect(segment(t).map((p) => p.text).join('')).toBe(t)
  })

  it('prefers valid server spans and ignores out-of-range ones', () => {
    const parts = segment('pay Acme now', [{ kind: 'beneficiary', start: 4, end: 8 }, { kind: 'amount', start: 50, end: 60 }])
    expect(parts.find((p) => p.kind === 'beneficiary').text).toBe('Acme')
  })
})

describe('mock verification engine (port of backend engine)', () => {
  it('has exactly one release path', async () => {
    const e = new VerificationEngine()
    e.register({ session_id: 's', instruction_id: 'i', level: 'low', risk_score: 0, reasons: [] })
    expect(e.release('i').released).toBe(false)
    const { challenge } = e.startVerification('i')
    expect(e.answer(challenge.challenge_id, 'Blue  Ledger').status).toBe('VERIFIED')
    expect(e.release('i').status).toBe('RELEASED')
    expect(await e.evidence.verify()).toBe(true)
  })

  it('blocks after three wrong answers and on expiry', () => {
    const e = new VerificationEngine()
    e.register({ session_id: 's', instruction_id: 'i', level: 'critical', risk_score: 95, reasons: [] })
    const { challenge } = e.startVerification('i')
    e.answer(challenge.challenge_id, 'x'); e.answer(challenge.challenge_id, 'y')
    expect(e.answer(challenge.challenge_id, 'z').status).toBe('BLOCKED')

    let now = 0
    const e2 = new VerificationEngine({ clock: () => now })
    e2.register({ session_id: 's', instruction_id: 'j', level: 'low', risk_score: 0, reasons: [] })
    const c2 = e2.startVerification('j').challenge
    now = 121
    expect(e2.answer(c2.challenge_id, 'blue ledger').status).toBe('BLOCKED')
  })

  it('detects tampering in the evidence chain', async () => {
    const e = new VerificationEngine()
    e.register({ session_id: 's', instruction_id: 'i', level: 'low', risk_score: 0, reasons: [] })
    await e.evidence.verify()
    e.evidence.entries[0].payload.risk_score = 1
    expect(await e.evidence.verify()).toBe(false)
  })
})

import { parseRoute } from './routes.js'
describe('routes', () => {
  it('parses plain and legacy hashes', () => {
    expect(parseRoute('')).toEqual({ view: 'lobby' })
    expect(parseRoute('#genuine')).toEqual({ view: 'call', scenario: 'genuine', sub: undefined })
    expect(parseRoute('#impersonator-evidence')).toEqual({ view: 'call', scenario: 'impersonator', sub: 'evidence' })
    expect(parseRoute('#/call/genuine/evidence')).toEqual({ view: 'call', scenario: 'genuine', sub: 'evidence' })
    expect(parseRoute('#<script>')).toEqual({ view: 'notfound' })
  })
})
