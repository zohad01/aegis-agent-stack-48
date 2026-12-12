import { describe, expect, it } from 'vitest'
import { initialState, participantStatus, paymentStatus, reducer } from './sessionReducer.js'

const SID = 's1'
const INS = { instruction_id: 'ins-1', session_id: SID, amount: 250000, currency: 'USD', beneficiary_name: 'new beneficiary', beneficiary_account_last4: '4417', urgency: 'high', secrecy_requested: true, source_event_id: 'e2' }
const RISK = { session_id: SID, instruction_id: 'ins-1', risk_score: 95, level: 'critical', reasons: [{ code: 'new_beneficiary', label: 'New beneficiary', weight: 25 }] }
const vs = (status, step = 0) => ({ session_id: SID, instruction_id: 'ins-1', status, challenge_step: step, updated_at: new Date().toISOString() })
const ev = (type, payload) => ({ type: 'event', eventType: type, payload })
const challenge = (type = 'knowledge') => ({ challenge_id: `ch-${type}`, type, prompt: 'p', simulated: false, attempts_remaining: 3, expires_in_seconds: 120 })

function held() {
  let s = initialState({ sessionId: SID, participants: [{ speaker_id: 'sara', speaker_label: 'Sara' }, { speaker_id: 'daniel', speaker_label: 'Daniel (CFO)' }] })
  s = reducer(s, ev('transcript', { event_id: 'e2', session_id: SID, speaker_id: 'daniel', speaker_label: 'Daniel (CFO)', text: 'wire 250,000 dollars', timestamp_ms: 6000, is_final: true }))
  s = reducer(s, ev('instruction', INS))
  s = reducer(s, ev('risk', RISK))
  return reducer(s, ev('verification', vs('HELD')))
}

describe('release guard', () => {
  it('never shows RELEASED from the stream without a prior VERIFIED step', () => {
    let s = held()
    s = reducer(s, ev('verification', vs('RELEASED')))
    expect(paymentStatus(s)).toBe('HELD')
    expect(s.releaseRefused).toBeTruthy()
    expect(s.timeline.at(-1).kind).toBe('guard')
  })

  it('ignores RELEASED in an answer response that was not accepted', () => {
    let s = reducer(held(), { type: 'verify_result', response: { ...vs('CHALLENGING'), challenge: challenge() } })
    s = reducer(s, { type: 'answer_result', response: { challenge_id: 'ch-knowledge', accepted: false, ...vs('RELEASED') } })
    expect(paymentStatus(s)).not.toBe('RELEASED')
  })

  it('accepts RELEASED after VERIFIED arrives on the stream', () => {
    let s = reducer(held(), { type: 'verify_result', response: { ...vs('CHALLENGING'), challenge: challenge() } })
    s = reducer(s, ev('verification', vs('VERIFIED', 1)))
    s = reducer(s, ev('verification', vs('RELEASED', 1)))
    expect(paymentStatus(s)).toBe('RELEASED')
  })

  it('handles the backend merging VERIFIED into the release response, logging VERIFIED first', () => {
    let s = reducer(held(), { type: 'verify_result', response: { ...vs('CHALLENGING'), challenge: challenge() } })
    s = reducer(s, { type: 'answer_result', response: { challenge_id: 'ch-knowledge', accepted: true, released: true, ...vs('RELEASED', 1) } })
    expect(paymentStatus(s)).toBe('RELEASED')
    const decisions = s.timeline.filter((e) => e.kind === 'decision').map((e) => e.status)
    expect(decisions.indexOf('VERIFIED')).toBeGreaterThan(-1)
    expect(decisions.indexOf('VERIFIED')).toBeLessThan(decisions.indexOf('RELEASED'))
    expect(s.verifiedProof.steps).toEqual(['knowledge'])
  })

  it('treats BLOCKED and RELEASED as final', () => {
    let s = reducer(held(), ev('verification', vs('BLOCKED')))
    s = reducer(s, ev('verification', vs('VERIFIED')))
    s = reducer(s, ev('verification', vs('RELEASED')))
    expect(paymentStatus(s)).toBe('BLOCKED')
  })
})

describe('challenge flow', () => {
  it('tracks attempts, step progression and blocking', () => {
    let s = reducer(held(), { type: 'verify_result', response: { ...vs('CHALLENGING'), challenge: challenge() } })
    expect(participantStatus(s, 'daniel').badge).toBe('verifying')
    s = reducer(s, { type: 'answer_result', response: { challenge_id: 'ch-knowledge', accepted: true, ...vs('CHALLENGING', 1), challenge: challenge('secret_phrase') } })
    expect(s.challenge.type).toBe('secret_phrase')
    s = reducer(s, { type: 'answer_result', response: { challenge_id: 'ch-secret_phrase', accepted: false, attempts_remaining: 2, ...vs('CHALLENGING', 1) } })
    expect(s.feedback.attemptsRemaining).toBe(2)
    s = reducer(s, { type: 'answer_result', response: { challenge_id: 'ch-secret_phrase', accepted: false, ...vs('BLOCKED', 1) } })
    expect(paymentStatus(s)).toBe('BLOCKED')
    expect(s.challenge).toBeNull()
    expect(participantStatus(s, 'daniel')).toEqual({ badge: 'unverified', note: 'Verification not completed' })
  })

  it('shows the host as verified and the requester as unverified while held', () => {
    const s = held()
    expect(participantStatus(s, 'sara').badge).toBe('verified')
    expect(participantStatus(s, 'daniel').badge).toBe('unverified')
  })
})

describe('stream hygiene', () => {
  it('dedupes transcript events after a reconnect and ignores other sessions', () => {
    let s = held()
    const n = s.transcript.length
    s = reducer(s, ev('transcript', { event_id: 'e2', session_id: SID, speaker_id: 'daniel', speaker_label: 'Daniel (CFO)', text: 'dup', timestamp_ms: 1, is_final: true }))
    s = reducer(s, ev('transcript', { event_id: 'x', session_id: 'other', speaker_id: 'z', speaker_label: 'Z', text: 'hi', timestamp_ms: 1, is_final: true }))
    expect(s.transcript.length).toBe(n)
  })

  it('shows PENDING before the engine holds the payment', () => {
    let s = initialState({ sessionId: SID })
    s = reducer(s, ev('instruction', INS))
    expect(paymentStatus(s)).toBe('PENDING')
  })
})
