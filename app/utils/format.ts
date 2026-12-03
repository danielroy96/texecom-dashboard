import type { Field, FieldValue, Values } from './types'

/** A field's value in words, for tables and the review list. */
export function formatValue(field: Field, value: FieldValue | undefined): string {
  if (value === undefined || value === null)
    return '—'
  switch (field.kind) {
    case 'text':
      return String(value) || '(blank)'
    case 'secret':
      return value ? 'Set' : 'Not set'
    case 'bool':
      return value ? 'Yes' : 'No'
    case 'enum':
      return field.options?.find(o => o.value === value)?.label ?? `Unknown (${value})`
    case 'bitmask': {
      const set = (value as number[]).map(v => field.options?.find(o => o.value === v)?.label ?? String(v))
      return set.length
        ? set.join(', ')
        : 'None'
    }
    case 'int':
      return field.unit
        ? `${value} ${field.unit}`
        : String(value)
  }
}

export const AREA_STATES: Record<string, { label: string, color: 'success' | 'warning' | 'error' | 'info' | 'neutral', icon: string }> = {
  disarmed: { label: 'Unset', color: 'success', icon: 'i-lucide-shield-off' },
  arming: { label: 'Exit delay', color: 'warning', icon: 'i-lucide-timer' },
  pending: { label: 'Entry delay', color: 'warning', icon: 'i-lucide-timer' },
  armed_away: { label: 'Set', color: 'info', icon: 'i-lucide-shield-check' },
  armed_home: { label: 'Part set', color: 'info', icon: 'i-lucide-shield-half' },
  triggered: { label: 'Alarm', color: 'error', icon: 'i-lucide-siren' },
}

/** Whether a field applies to an item (see Field.when). */
export function applies(field: Field, values: Values) {
  return !field.when || values[field.when.field] === field.when.equals
}

export function areaLetter(n: number) {
  return String.fromCharCode(64 + n)
}

/** Per resource: the table's columns, what counts as in use, and how to name an item. */
export interface ResourceView {
  icon: string
  description: string
  columns: string[]
  inUse?: (v: Values) => boolean
  inUseLabel?: string
  title: (n: number, v: Values) => string
}

export const VIEWS: Record<string, ResourceView> = {
  zones: {
    icon: 'i-lucide-door-open',
    description: 'Detectors and contacts: what each one is, which areas it guards, and how it behaves.',
    columns: [
      'name',
      'type',
      'areas',
      'chime',
      'attributes_1',
    ],
    inUse: v => v.type !== 0,
    inUseLabel: 'In use',
    title: (n, v) => v.name
      ? `Zone ${n} · ${v.name}`
      : `Zone ${n}`,
  },
  areas: {
    icon: 'i-lucide-map',
    description: 'The parts of the building that set and unset together, and their delays.',
    columns: ['name', 'exit_time', 'entry_time'],
    title: (n, v) => v.name
      ? `Area ${areaLetter(n)} · ${v.name}`
      : `Area ${areaLetter(n)}`,
  },
  users: {
    icon: 'i-lucide-users',
    description: 'Who can use the keypad. Codes are never shown, only whether one is set.',
    columns: ['name', 'code'],
    inUse: v => !!v.name,
    inUseLabel: 'Named',
    title: (n, v) => v.name
      ? `User ${n} · ${v.name}`
      : `User ${n}`,
  },
  keypads: {
    icon: 'i-lucide-tablet-smartphone',
    description: 'Each keypad\'s areas and volume.',
    columns: ['areas', 'volume'],
    title: n => `Keypad ${n}`,
  },
  messages: {
    icon: 'i-lucide-message-square-text',
    description: 'The text the keypads show.',
    columns: [],
    title: () => 'Keypad messages',
  },
}

export function viewFor(key: string): ResourceView {
  return VIEWS[key] ?? {
    icon: 'i-lucide-settings',
    description: '',
    columns: [],
    title: n => `${key} ${n}`,
  }
}
