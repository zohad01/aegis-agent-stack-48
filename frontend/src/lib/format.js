export function money(amount, currency = 'USD') {
  if (amount == null || Number.isNaN(Number(amount))) return '—'
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: Number(amount) % 1 ? 2 : 0 }).format(amount)
  } catch {
    return `${Number(amount).toLocaleString('en-US')} ${currency}`
  }
}

export const clockTime = (d) => new Date(d).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export const CHALLENGE_NAMES = { knowledge: 'Knowledge check', secret_phrase: 'Secret phrase', callback: 'Callback code' }

export const firstName = (label = '') => label.split(/[\s(]/)[0] || label

export const initials = (label = '') => label.replace(/\(.*?\)/g, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

export const LEVEL_TONE = { low: 'released', medium: 'hold', high: 'frozen', critical: 'frozen' }
