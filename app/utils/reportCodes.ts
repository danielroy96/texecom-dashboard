import type { Field } from './types'

export function isReportList(key?: string) {
  return key === 'event_reports' || key === 'zone_reports'
}

// The stored value is an index in the Wintex list, not the transmitted
// code. Split the service's label for display only, never the field value.
export function reportLabel(label: string) {
  const parts = /^(\d{3}|[A-Z]{2})\s+(\S.*)$/.exec(label)
  return parts
    ? { code: parts[1]!, name: parts[2]! }
    : { name: label }
}

// Keep each warning at its field unless the same warning applies to
// every visible code. Review and send always uses the original risks.
export function sharedReportRisk(key: string, fields: Field[]) {
  const risk = fields[0]?.risk
  return isReportList(key) && fields.length > 1 && risk
    && fields.every(f => f.writable && f.risk === risk)
    ? risk
    : undefined
}

export const reportSets = [
  { key: '', label: 'All codes' },
  { key: 'contact_id', label: 'Contact ID' },
  { key: 'sia_', label: 'SIA' },
]

// A complete upper-case SIA or three-digit Contact ID code is unambiguous.
// A search for BA should not match every mention of "battery".
export function reportMatches(name: string, labels: string[], search: string) {
  const term = search.trim()
  if (!term)
    return true
  if (/^(?:[A-Z]{2}|\d{3})$/.test(term))
    return name.toUpperCase().split(/[^A-Z\d]+/).includes(term) || labels.some(label => reportLabel(label).code === term)
  const lower = term.toLowerCase()
  return name.toLowerCase().includes(lower) || labels.some(label => label.toLowerCase().includes(lower))
}
