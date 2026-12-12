// Real backend transport: fetch for the REST endpoints in CONTRACTS.md and
// EventSource for GET /sessions/{id}/stream, with automatic reconnect.

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

const STREAM_EVENTS = ['transcript', 'annotation', 'instruction', 'risk', 'verification', 'flagged', 'call_ended']

export function createLiveApi({ baseUrl = '/api' } = {}) {
  const base = baseUrl.replace(/\/$/, '')

  async function request(method, path, body) {
    let res
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new ApiError(`Can't reach the Aegis server at ${base}. Check that the backend is running.`, 0)
    }
    let data = null
    try { data = await res.json() } catch { /* empty body */ }
    if (!res.ok) throw new ApiError(data?.detail || data?.error || `Request failed (${res.status}) on ${path}`, res.status)
    if (data && typeof data === 'object' && 'error' in data && !('status' in data)) throw new ApiError(String(data.error), res.status)
    return data
  }

  function openStream(sessionId, { onEvent, onStatus }) {
    let es = null
    let attempt = 0
    let timer = null
    let closed = false

    const connect = () => {
      clearTimeout(timer)
      if (closed) return
      onStatus(attempt ? 'reconnecting' : 'connecting', { attempt, retryInMs: 0 })
      es = new EventSource(`${base}/sessions/${encodeURIComponent(sessionId)}/stream`)
      es.onopen = () => { attempt = 0; onStatus('open') }
      const handle = (type) => (msg) => {
        let payload
        try { payload = JSON.parse(msg.data) } catch { console.warn('[aegis] dropped malformed SSE payload', type); return }
        onEvent(type, payload)
      }
      STREAM_EVENTS.forEach((t) => es.addEventListener(t, handle(t)))
      // Unnamed events: accept {type, payload} envelopes.
      es.onmessage = (msg) => {
        try { const { type, payload } = JSON.parse(msg.data); if (STREAM_EVENTS.includes(type)) onEvent(type, payload) } catch { /* ignore */ }
      }
      es.onerror = () => {
        es.close()
        if (closed) return
        attempt += 1
        const retryInMs = Math.min(15000, 1000 * 2 ** (attempt - 1))
        onStatus('reconnecting', { attempt, retryInMs })
        timer = setTimeout(connect, retryInMs)
      }
    }
    connect()
    return {
      close() { closed = true; clearTimeout(timer); es?.close(); onStatus('closed') },
      reconnectNow() { es?.close(); connect() },
    }
  }

  return {
    mode: 'live',
    createSession: ({ scenario } = {}) => request('POST', '/sessions', { scenario }),
    openStream,
    verifyInstruction: (id) => request('POST', `/instructions/${encodeURIComponent(id)}/verify`),
    answerChallenge: (id, answer) => request('POST', `/challenges/${encodeURIComponent(id)}/answer`, { answer }),
    getEvidence: (sessionId) => request('GET', `/sessions/${encodeURIComponent(sessionId)}/evidence`),
  }
}
