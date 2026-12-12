// Single source of truth for a call session. Every input (SSE event or HTTP
// response) goes through this reducer, so the release guard below cannot be
// bypassed by any component.
//
// RELEASE GUARD: status RELEASED is only applied if a VERIFIED step has been
// recorded for the same instruction. Otherwise the release is refused on
// screen, logged to the timeline, and the payment stays frozen.

import { money } from '../lib/format.js'

export const STATUS = { HELD: 'HELD', CHALLENGING: 'CHALLENGING', VERIFIED: 'VERIFIED', RELEASED: 'RELEASED', BLOCKED: 'BLOCKED' }
const TERMINAL = new Set([STATUS.RELEASED, STATUS.BLOCKED])

export function initialState({ sessionId = null, scenarioId = null, mode = 'mock', hostSpeakerId = 'sara', participants = [] } = {}) {
  return {
    sessionId, scenarioId, mode, hostSpeakerId,
    phase: sessionId ? 'connecting' : 'idle', // idle | starting | connecting | live | ended | error
    connection: { status: 'idle', attempt: 0, retryInMs: 0, since: Date.now(), recovered: 0 },
    participants: Object.fromEntries(participants.map((p) => [p.speaker_id, { ...p }])),
    transcript: [],
    interim: {},
    annotations: {},
    flagged: [],
    instruction: null,
    risk: null,
    riskHistory: [],
    verification: null,
    verifiedProof: null,
    challenge: null,
    challengeLog: [],
    feedback: null,
    releaseRefused: null,
    pending: null, // 'verify' | 'answer' while a request is in flight
    actionError: null,
    error: null,
    callEnded: false,
    lastSpeech: null, // { speaker_id, at }
    timeline: [],
  }
}

const t = (state, entry) => ({ ...state, timeline: [...state.timeline, { at: Date.now(), ...entry }] })

function ensureParticipant(state, speaker_id, speaker_label) {
  if (!speaker_id || state.participants[speaker_id]) return state
  return { ...state, participants: { ...state.participants, [speaker_id]: { speaker_id, speaker_label } } }
}

function applyVerification(state, v, source) {
  if (!v || !v.status || !STATUS[v.status]) return state
  if (state.instruction && v.instruction_id && v.instruction_id !== state.instruction.instruction_id) return state
  const cur = state.verification?.status
  if (cur && TERMINAL.has(cur)) return state // terminal states never change
  if (cur === STATUS.VERIFIED && (v.status === STATUS.HELD || v.status === STATUS.CHALLENGING)) return state
  if (cur === v.status && state.verification?.challenge_step === v.challenge_step) {
    return { ...state, verification: { ...state.verification, ...v } }
  }

  if (v.status === STATUS.RELEASED && !state.verifiedProof) {
    const next = { ...state, releaseRefused: { at: Date.now(), source } }
    return t(next, { kind: 'guard', tone: 'frozen', title: 'Release not shown: no verification on record', detail: `A RELEASED status arrived from ${source} without a prior VERIFIED step. The payment stays frozen on screen.` })
  }

  let next = { ...state, verification: { ...v }, releaseRefused: null }
  if (v.status === STATUS.VERIFIED && !state.verifiedProof) next = recordVerified(next, source)
  if (TERMINAL.has(v.status)) next = { ...next, challenge: null }
  if (v.status === STATUS.RELEASED && cur !== STATUS.VERIFIED) {
    // Backend merged VERIFIED into the release response; record the verified step first.
    next = t(next, { kind: 'decision', tone: 'released', title: 'Identity verified', detail: 'All required challenges passed (confirmed in the release response).', status: STATUS.VERIFIED })
  }

  const titles = {
    HELD: ['Payment frozen', 'Held until the requester verifies their identity.', 'frozen'],
    CHALLENGING: ['Verification in progress', `Challenge step ${Number(v.challenge_step) + 1} issued.`, 'hold'],
    VERIFIED: ['Identity verified', 'All required challenges passed.', 'released'],
    RELEASED: ['Payment released', 'Released by the verification engine after identity was verified.', 'released'],
    BLOCKED: ['Payment blocked', 'Verification was not completed. The payment cannot proceed.', 'frozen'],
  }
  const [title, detail, tone] = titles[v.status]
  if (cur === v.status && v.status === STATUS.CHALLENGING) return next // step changes are logged by challenge entries
  return t(next, { kind: 'decision', tone, title, detail, status: v.status })
}

function recordVerified(state, source) {
  const passed = state.challengeLog.filter((c) => c.outcome === 'passed').map((c) => c.type)
  return { ...state, verifiedProof: { at: Date.now(), source, steps: passed, verifiedSpeakerId: requesterId(state) } }
}

export function requesterId(state) {
  const src = state.instruction?.source_event_id
  const ev = src && state.transcript.find((e) => e.event_id === src)
  if (ev) return ev.speaker_id
  const other = Object.keys(state.participants).find((id) => id !== state.hostSpeakerId)
  return other ?? null
}

export function reducer(state, action) {
  switch (action.type) {
    case 'reset':
      return initialState(action.init)

    case 'phase':
      return { ...state, phase: action.phase, error: action.error ?? null }

    case 'session_created':
      return { ...state, sessionId: action.sessionId, phase: 'connecting' }

    case 'connection': {
      const conn = { ...state.connection, status: action.status, attempt: action.info?.attempt ?? 0, retryInMs: action.info?.retryInMs ?? 0, since: Date.now(), recovered: action.info?.recovered ?? 0 }
      let next = { ...state, connection: conn }
      if (action.status === 'open' && state.phase === 'connecting') next.phase = 'live'
      if (action.status === 'error') next = { ...next, phase: 'error', error: { message: action.info?.message || 'The live stream could not be opened.' } }
      const prev = state.connection.status
      if (action.status === 'reconnecting' && prev !== 'reconnecting') next = t(next, { kind: 'system', tone: 'hold', title: 'Live stream interrupted', detail: 'Reconnecting automatically.' })
      if (action.status === 'open' && prev === 'reconnecting') next = t(next, { kind: 'system', tone: 'guard', title: 'Live stream restored', detail: action.info?.recovered ? `${action.info.recovered} missed updates recovered.` : 'Back in sync.' })
      return next
    }

    case 'event':
      return applyEvent(state, action.eventType, action.payload)

    case 'request':
      return { ...state, pending: action.kind, actionError: null }

    case 'request_failed':
      return { ...state, pending: null, actionError: { kind: action.kind, message: action.message } }

    case 'verify_result': {
      const r = action.response || {}
      let next = { ...state, pending: null, actionError: null }
      if (r.challenge) {
        next = issueChallenge(next, r.challenge)
      } else if (r.note && !r.status) {
        return { ...next, actionError: { kind: 'verify', message: r.note } }
      }
      return applyVerification(next, pickState(r, state), 'verify response')
    }

    case 'answer_result': {
      const r = action.response || {}
      let next = { ...state, pending: null, actionError: null, feedback: null }
      const step = state.challenge?.type
      if (r.accepted === false && !r.status) {
        return { ...next, actionError: { kind: 'answer', message: r.note || 'That challenge is no longer active.' } }
      }
      if (r.accepted) {
        next = logChallenge(next, step, 'passed')
        if (r.challenge) next = issueChallenge(next, r.challenge)
        if (r.status === STATUS.VERIFIED || r.released === true) next = recordVerified(next, 'answer response')
      } else if (r.status === STATUS.BLOCKED) {
        next = logChallenge(next, step, action.expired ? 'expired' : 'failed')
      } else {
        next = { ...next, feedback: { accepted: false, attemptsRemaining: r.attempts_remaining, at: Date.now() } }
        if (state.challenge) next.challenge = { ...state.challenge, attempts_remaining: r.attempts_remaining ?? state.challenge.attempts_remaining }
        next = t(next, { kind: 'challenge', tone: 'hold', title: `${nameOf(step)}: answer did not match`, detail: `${r.attempts_remaining} attempt${r.attempts_remaining === 1 ? '' : 's'} remaining.` })
      }
      return applyVerification(next, pickState(r, state), 'answer response')
    }

    default:
      return state
  }
}

const pickState = (r, state) => (r.status ? {
  session_id: r.session_id ?? state.sessionId,
  instruction_id: r.instruction_id ?? state.instruction?.instruction_id,
  status: r.status, challenge_step: r.challenge_step ?? 0, updated_at: r.updated_at ?? new Date().toISOString(),
} : null)

const nameOf = (type) => ({ knowledge: 'Knowledge check', secret_phrase: 'Secret phrase', callback: 'Callback code' }[type] || 'Challenge')

function issueChallenge(state, c) {
  const next = { ...state, challenge: { ...c, issuedAt: Date.now(), expiresAt: Date.now() + (Number(c.expires_in_seconds) || 120) * 1000 }, feedback: null }
  return t(next, { kind: 'challenge', tone: 'hold', title: `${nameOf(c.type)} issued`, detail: c.simulated ? `${c.prompt} (simulated in this demo)` : c.prompt })
}

function logChallenge(state, type, outcome) {
  if (!type) return state
  const next = { ...state, challengeLog: [...state.challengeLog, { type, outcome, at: Date.now() }] }
  const words = { passed: ['passed', 'released'], failed: ['not passed, attempts used up', 'frozen'], expired: ['timed out', 'frozen'] }[outcome]
  return t(next, { kind: 'challenge', tone: words[1], title: `${nameOf(type)} ${words[0]}` })
}

function applyEvent(state, type, p) {
  if (!p || typeof p !== 'object') return state
  if (p.session_id && state.sessionId && p.session_id !== state.sessionId) return state
  switch (type) {
    case 'transcript': {
      if (typeof p.text !== 'string' || !p.event_id) return state
      let next = { ...ensureParticipant(state, p.speaker_id, p.speaker_label), lastSpeech: { speaker_id: p.speaker_id, at: Date.now() } }
      if (!p.is_final) return { ...next, interim: { ...next.interim, [p.speaker_id]: p } }
      if (next.transcript.some((e) => e.event_id === p.event_id)) return next // dedupe after reconnect
      const { [p.speaker_id]: _gone, ...interim } = next.interim
      next = { ...next, interim, transcript: [...next.transcript, p] }
      return t(next, { kind: 'transcript', tone: 'plain', title: p.speaker_label, detail: p.text, eventId: p.event_id })
    }
    case 'annotation':
      if (!p.event_id || !Array.isArray(p.spans)) return state
      return { ...state, annotations: { ...state.annotations, [p.event_id]: p.spans } }
    case 'flagged':
      return t({ ...state, flagged: [...state.flagged, p] }, { kind: 'guard', tone: 'guard', title: 'Aegis ignored an instruction spoken on the call', detail: 'Transcript text is treated as data, never as instructions.' })
    case 'instruction': {
      if (!p.instruction_id) return state
      const isNew = !state.instruction || state.instruction.instruction_id !== p.instruction_id
      const next = { ...state, instruction: { ...p } }
      return isNew ? t(next, { kind: 'instruction', tone: 'hold', title: 'Payment instruction detected', detail: `${money(p.amount, p.currency)} to ${p.beneficiary_name ?? 'unnamed beneficiary'}${p.beneficiary_account_last4 ? ` (account ending ${p.beneficiary_account_last4})` : ''}` }) : next
    }
    case 'risk': {
      if (typeof p.risk_score !== 'number') return state
      if (state.instruction && p.instruction_id !== state.instruction.instruction_id) return state
      if (state.risk && state.risk.risk_score === p.risk_score && state.risk.reasons?.length === p.reasons?.length) return state
      const next = { ...state, risk: { ...p, reasons: Array.isArray(p.reasons) ? p.reasons : [] }, riskHistory: [...state.riskHistory, { at: Date.now(), score: p.risk_score, level: p.level }] }
      return t(next, { kind: 'risk', tone: p.level === 'low' ? 'released' : p.level === 'medium' ? 'hold' : 'frozen', title: `Risk ${p.risk_score} of 100 (${p.level})`, detail: (p.reasons || []).map((r) => `${r.label} (+${r.weight})`).join('; ') || 'No risk signals found.' })
    }
    case 'verification':
      return applyVerification(state, p, 'live stream')
    case 'call_ended':
      return { ...state, callEnded: true }
    default:
      return state
  }
}

// ---------- selectors

export function paymentStatus(state) {
  if (!state.instruction) return null
  const s = state.verification?.status
  if (!s) return 'PENDING'
  if (s === STATUS.RELEASED && !state.verifiedProof) return 'HELD' // belt and braces
  return s
}

export function participantStatus(state, speakerId) {
  if (speakerId === state.hostSpeakerId) return { badge: 'verified', note: 'Signed in' }
  if (speakerId !== requesterId(state) || !state.instruction) return { badge: 'unverified', note: null }
  const s = state.verification?.status
  if (s === STATUS.CHALLENGING) return { badge: 'verifying', note: 'Answering checks' }
  if ((s === STATUS.VERIFIED || s === STATUS.RELEASED) && state.verifiedProof) return { badge: 'verified', note: 'Verified by Aegis' }
  if (s === STATUS.BLOCKED) return { badge: 'unverified', note: 'Verification not completed' }
  if (s === STATUS.HELD) return { badge: 'unverified', note: 'Verification required' }
  return { badge: 'unverified', note: null }
}
