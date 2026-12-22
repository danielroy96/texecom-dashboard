import type { ResourceView } from './format'
import type { Field } from './types'
import { fieldLabel, namesFirst } from './format'

// Use the identifiers printed on the keypad. A single area letter must
// not match every occurrence of that letter in a name or arming mode.
export function settingNumber(key: string, input: string) {
  const query = input.trim()
  if (key === 'areas') {
    const id = /^(?:area\s+)?([a-z]|\d+)$/i.exec(query)?.[1]?.toUpperCase()
    if (id) {
      return /^\d+$/.test(id)
        ? Number(id)
        : id.charCodeAt(0) - 'A'.charCodeAt(0) + 1
    }
  }
  const identifiers: Record<string, RegExp> = {
    zones: /^(?:zone\s+|#)(\d+)$/i,
    users: /^(?:user\s+|#)(\d+)$/i,
    suites: /^(?:(?:arm )?suite\s+|#)(\d+)$/i,
    keypads: /^(?:(?:keypad|rkp)\s+|#)(\d+)$/i,
    control_timers: /^(?:(?:control )?timer\s+|#)(\d+)$/i,
    holidays: /^(?:holiday\s+|#)(\d+)$/i,
    expanders: /^(?:expander\s+|#)(\d+)$/i,
  }
  const number = identifiers[key]?.exec(query)?.[1]
  return number
    ? Number(number)
    : undefined
}

// A field link temporarily brings its column alongside the pinned identifiers.
// Some settings, such as Entry 2 delay, normally appear only inside the editor.
export function settingColumns(columns: ResourceView['columns'], field?: Field): ResourceView['columns'] {
  if (!field)
    return columns
  const existing = columns.find(([key]) => key === field.key)
  if (!existing && (field.detail || field.kind === 'secret' || [
    'number',
    'select',
    'open',
    'item',
    'bank',
    'live',
  ].includes(field.key))) {
    return columns
  }
  return [
    existing ?? [
      field.key,
      fieldLabel(field),
    ],
    ...columns.filter(([key]) => key !== field.key),
  ]
}

interface SearchField {
  label?: string
  fieldName?: string
  refText?: string
  options?: string[]
}

// Wintex and keypad names sometimes share an option, e.g. Guard Access (Perimeter).
function searchName(value: string | undefined, q: string) {
  const lower = value?.toLowerCase()
  return lower === q || lower?.split(/ \(|\)$/).includes(q)
}

/** Show why a setting matched an option rather than its field name. */
export function settingResults<T extends SearchField>(query: string, items: T[]) {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ')
  // When both names were pasted, rank by the first of the two aliases.
  const name = q.replace(/ \([^)]+\)$/, '')
  return namesFirst(name, items).slice(0, 15).map((item) => {
    if (!q || searchName(item.label, q) || searchName(item.fieldName, q))
      return item
    const option = item.options?.find(name => searchName(name, q))
    return option
      ? { ...item, suffix: `· ${option}` }
      : item
  })
}
