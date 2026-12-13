// Plain-name hash routes (#impersonator, #genuine-evidence). They work on any
// static host and inside hosted previews, which only pass plain #names.
export const homeHref = '#start'
export const callHref = (s) => `#${s}`
export const evidenceHref = (s) => `#${s}-evidence`

export function parseRoute(hash) {
  let h = String(hash || '').replace(/^#\/?/, '')
  const legacy = h.match(/^call\/([\w-]+?)(\/evidence)?$/) // old #/call/x[/evidence] links
  if (legacy) h = legacy[1] + (legacy[2] ? '-evidence' : '')
  if (!h || h === 'start') return { view: 'lobby' }
  if (h === 'control') return { view: 'control' }
  if (!/^[a-z][a-z0-9_-]*$/i.test(h)) return { view: 'notfound' }
  const ev = h.endsWith('-evidence')
  return { view: 'call', scenario: ev ? h.slice(0, -'-evidence'.length) : h, sub: ev ? 'evidence' : undefined }
}
