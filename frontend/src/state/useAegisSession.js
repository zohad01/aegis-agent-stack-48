import { useCallback, useEffect, useReducer, useRef } from 'react'
import { getApi } from '../api/index.js'
import { SCENARIOS } from '../api/mock/scenarios.js'
import { initialState, reducer, STATUS } from './sessionReducer.js'

/**
 * Runs one call session against whichever API transport is configured.
 * Returns plain state + actions; components only ever see these props.
 */
export function useAegisSession({ scenarioId, config }) {
  const api = getApi(config)
  const participants = SCENARIOS[scenarioId]?.participants ?? []
  const init = { scenarioId, mode: api.mode, hostSpeakerId: config.hostSpeakerId, participants }
  const [state, dispatch] = useReducer(reducer, init, initialState)
  const streamRef = useRef(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const start = useCallback(async () => {
    streamRef.current?.close()
    dispatch({ type: 'reset', init })
    dispatch({ type: 'phase', phase: 'starting' })
    try {
      const { session_id } = await api.createSession({ scenario: scenarioId })
      dispatch({ type: 'session_created', sessionId: session_id })
      streamRef.current = api.openStream(session_id, {
        onEvent: (eventType, payload) => dispatch({ type: 'event', eventType, payload }),
        onStatus: (status, info) => dispatch({ type: 'connection', status, info }),
      })
    } catch (err) {
      dispatch({ type: 'phase', phase: 'error', error: { message: err.message || 'Could not start the session.' } })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, scenarioId])

  useEffect(() => {
    start()
    return () => streamRef.current?.close()
  }, [start])

  const beginVerification = useCallback(async () => {
    const s = stateRef.current
    if (!s.instruction || s.verification?.status !== STATUS.HELD || s.pending) return
    dispatch({ type: 'request', kind: 'verify' })
    try {
      dispatch({ type: 'verify_result', response: await api.verifyInstruction(s.instruction.instruction_id) })
    } catch (err) {
      dispatch({ type: 'request_failed', kind: 'verify', message: err.message })
    }
  }, [api])

  const submitAnswer = useCallback(async (answer, { expired = false } = {}) => {
    const s = stateRef.current
    if (!s.challenge || s.pending === 'answer') return
    dispatch({ type: 'request', kind: 'answer' })
    try {
      dispatch({ type: 'answer_result', response: await api.answerChallenge(s.challenge.challenge_id, answer), expired })
    } catch (err) {
      dispatch({ type: 'request_failed', kind: 'answer', message: err.message })
    }
  }, [api])

  // Aegis begins verification on its own once the freeze has held for a moment.
  // Each new risk update restarts the wait, so escalations land first.
  const status = state.verification?.status
  const riskCount = state.riskHistory.length
  useEffect(() => {
    if (status !== STATUS.HELD || !(config.autoVerifyMs >= 0)) return
    const id = setTimeout(beginVerification, config.autoVerifyMs / (api.mode === 'mock' ? config.speed : 1))
    return () => clearTimeout(id)
  }, [status, riskCount, beginVerification, config.autoVerifyMs, config.speed, api.mode])

  // When the countdown runs out, ask the server to decide (it checks expiry first).
  const expiresAt = state.challenge?.expiresAt
  useEffect(() => {
    if (!expiresAt) return
    const id = setTimeout(() => submitAnswer('', { expired: true }), Math.max(0, expiresAt - Date.now()) + 1500)
    return () => clearTimeout(id)
  }, [expiresAt, submitAnswer])

  const loadEvidence = useCallback(() => api.getEvidence(stateRef.current.sessionId), [api])

  return {
    state,
    api,
    actions: {
      restart: start,
      beginVerification,
      submitAnswer,
      loadEvidence,
      reconnectNow: () => streamRef.current?.reconnectNow?.(),
      simulateDrop: streamRef.current?.drop ? (ms) => streamRef.current.drop(ms) : null,
    },
  }
}
