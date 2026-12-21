import type { ResourceView } from './format'
import type { Field } from './types'
import { fieldLabel, namesFirst } from './format'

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
