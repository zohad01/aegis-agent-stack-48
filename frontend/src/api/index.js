// Picks the transport. Components never know which one is in use.
//   ?mode=live&api=https://aegis-api.example.com   -> real backend
//   ?mode=mock&speed=2                             -> in-browser mock (default)
// Env: VITE_API_MODE=live, VITE_API_BASE=/api
import { createLiveApi } from './liveApi.js'
import { createMockApi } from './mock/mockApi.js'

export function readConfig(search = typeof window !== 'undefined' ? window.location.search : '') {
  const q = new URLSearchParams(search)
  const forcedMock = import.meta.env.MODE === 'demo'
  const mode = forcedMock ? 'mock' : (q.get('mode') || import.meta.env.VITE_API_MODE || 'mock')
  return {
    mode: mode === 'live' ? 'live' : 'mock',
    baseUrl: q.get('api') || import.meta.env.VITE_API_BASE || '/api',
    speed: Math.min(20, Math.max(0.25, Number(q.get('speed')) || 1)),
    presenter: q.get('presenter') === '1',
    autoVerifyMs: Number(q.get('autoverify') ?? 4000),
    hostSpeakerId: q.get('host') || 'sara',
  }
}

let cached = null
export function getApi(config = readConfig()) {
  const key = JSON.stringify([config.mode, config.baseUrl, config.speed])
  if (!cached || cached.key !== key) {
    cached = { key, api: config.mode === 'live' ? createLiveApi(config) : createMockApi(config) }
  }
  return cached.api
}
