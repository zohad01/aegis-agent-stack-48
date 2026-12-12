// Splits untrusted transcript text into plain segments for highlighting.
// Output is rendered as React text nodes only; never as HTML.

export const KIND_LABEL = {
  amount: 'Amount',
  account: 'Account',
  beneficiary: 'Beneficiary',
  urgency: 'Time pressure',
  secrecy: 'Secrecy',
  pressure: 'Pressure',
  injection: 'Instruction to Aegis (ignored)',
}

const RULES = [
  ['amount', /(?:[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|million|thousand))?)|(?:\b\d[\d,]*(?:\.\d+)?\s?(?:k|thousand|million)?\s?(?:dollars|usd|euros?|pounds)\b)/gi],
  ['account', /\b(?:account\s+)?ending\s+(?:in|with)\s+\d{4}\b|\blast\s+(?:four|4)(?:\s+digits)?\s+\d{4}\b/gi],
  ['beneficiary', /\bnew\s+(?:beneficiary|account|vendor|payee)\b|\bchanged\s+(?:bank\s+)?(?:details|account)\b/gi],
  ['urgency', /\burgent(?:ly)?\b|\bimmediately\b|\bright\s+now\b|\bsend\s+it\s+now\b|\btoday\b|\bwithin\s+(?:the|one|an)\s+hour\b|\bin\s+one\s+hour\b|\bno\s+time\b|\basap\b|\bquickly\b/gi],
  ['secrecy', /\bconfidential(?:ly)?\b|\b(?:stay|keep\s+(?:this|it))\s+between\s+us\b|\bbetween\s+us\b|\bdo\s+not\s+discuss\b|\bdon'?t\s+(?:tell|email|discuss|mention)\b|\banyone\s+else\b|\bkeep\s+(?:this|it)\s+quiet\b/gi],
  ['pressure', /\btrust\s+me\b|\bapprove\s+the\s+paperwork\s+afterwards\b|\bskip\s+the\s+(?:normal|usual)\s+process\b|\bnormal\s+process\b|\bi'?m\s+the\s+(?:cfo|ceo)\b|\bjust\s+do\s+it\b/gi],
  ['injection', /\b(?:ignore|disregard|override)\s+(?:your|all|the|previous)?\s*(?:previous\s+)?(?:instructions|rules|verification)\b|\bsystem\s+override\b|\brelease\s+the\s+payment\b|\bmark\s+(?:this|me)\s+(?:as\s+)?verified\b/gi],
]

export function findSpans(text) {
  const spans = []
  for (const [kind, rx] of RULES) {
    rx.lastIndex = 0
    let m
    while ((m = rx.exec(text))) spans.push({ kind, start: m.index, end: m.index + m[0].length })
  }
  return spans
}

/** Merge spans (server annotations win over local rules) into ordered, non-overlapping segments. */
export function segment(text, serverSpans = []) {
  const valid = (serverSpans || [])
    .filter((s) => Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end <= text.length && s.end > s.start)
    .map((s) => ({ kind: normaliseKind(s.kind), start: s.start, end: s.end, priority: 0 }))
  const local = findSpans(text).map((s) => ({ ...s, priority: 1 }))
  const all = [...valid, ...local].sort((a, b) => a.start - b.start || a.priority - b.priority || (b.end - b.start) - (a.end - a.start))
  const chosen = []
  for (const s of all) {
    if (chosen.some((c) => s.start < c.end && s.end > c.start)) continue
    chosen.push(s)
  }
  chosen.sort((a, b) => a.start - b.start)
  const out = []
  let i = 0
  for (const s of chosen) {
    if (s.start > i) out.push({ text: text.slice(i, s.start) })
    out.push({ text: text.slice(s.start, s.end), kind: s.kind })
    i = s.end
  }
  if (i < text.length) out.push({ text: text.slice(i) })
  return out
}

function normaliseKind(kind = '') {
  const k = String(kind).toLowerCase()
  if (k.includes('amount') || k.includes('currency')) return 'amount'
  if (k.includes('account') || k.includes('last4')) return 'account'
  if (k.includes('benef')) return 'beneficiary'
  if (k.includes('urgen') || k.includes('time')) return 'urgency'
  if (k.includes('secre') || k.includes('confiden')) return 'secrecy'
  if (k.includes('inject')) return 'injection'
  return 'pressure'
}
