import type { Field, FieldValue, Resource, Values } from './types'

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

/** Per resource: where it sits in the navigation, the table's columns, what counts as in use. */
export interface ResourceView {
  group: NavGroup
  icon: string
  description: string
  /** Table columns: field key, and a short heading (the editor keeps the manual's full names). */
  columns: Array<[string, string]>
  inUse?: (v: Values) => boolean
  inUseLabel?: string
  title: (n: number, v: Values) => string
}

export type NavGroup = 'Detection' | 'People' | 'Devices' | 'System'
export const NAV_GROUPS: NavGroup[] = [
  'Detection',
  'People',
  'Devices',
  'System',
]

function named(noun: string) {
  return (n: number, v: Values) => v.name
    ? `${noun} ${n} · ${v.name}`
    : `${noun} ${n}`
}

export const VIEWS: Record<string, ResourceView> = {
  zones: {
    group: 'Detection',
    icon: 'i-lucide-door-open',
    description: 'Detectors and contacts: what each one is, which areas it guards, and how it behaves.',
    columns: [
      ['name', 'Text'],
      ['type', 'Type'],
      ['areas', 'Areas'],
      ['chime', 'Chime'],
      ['attributes_1', 'Attributes'],
    ],
    inUse: v => v.type !== 0,
    inUseLabel: 'In use',
    title: named('Zone'),
  },
  areas: {
    group: 'Detection',
    icon: 'i-lucide-map',
    description: 'The parts of the building that arm and disarm together: how they arm, and their delays and bells.',
    columns: [
      ['name', 'Name'],
      ['arming_mode', 'Arming'],
      ['exit_time', 'Exit'],
      ['entry_time', 'Entry'],
      ['bell_duration', 'Bell'],
    ],
    title: (n, v) => v.name
      ? `Area ${areaLetter(n)} · ${v.name}`
      : `Area ${areaLetter(n)}`,
  },
  area_options: {
    group: 'Detection',
    icon: 'i-lucide-sliders-horizontal',
    description: 'Which areas each option applies to, as on the keypad\'s Area options menu.',
    columns: [],
    title: () => 'Area options',
  },
  suites: {
    group: 'Detection',
    icon: 'i-lucide-layers',
    description: 'Groups of areas that arm together with one choice, such as everything but the bedrooms at night.',
    columns: [
      ['name', 'Name'],
      ['areas', 'Areas'],
    ],
    inUse: v => !!v.name || (v.areas as number[]).length > 0,
    inUseLabel: 'Set up',
    title: named('Arm suite'),
  },
  users: {
    group: 'People',
    icon: 'i-lucide-users',
    description: 'Who can use the alarm, and what they can do. Codes and keyfob IDs are never shown, only whether one is set.',
    columns: [
      ['name', 'Name'],
      ['type', 'Type'],
      ['areas', 'Areas'],
      ['code', 'Code'],
      ['keyfob', 'Keyfob'],
    ],
    inUse: v => !!v.name,
    inUseLabel: 'Named',
    title: named('User'),
  },
  keypads: {
    group: 'Devices',
    icon: 'i-lucide-tablet-smartphone',
    description: 'Each keypad\'s areas, panic and quick-arm options, zones and sounds.',
    columns: [
      ['areas', 'Areas'],
      ['options', 'Options'],
      ['volume', 'Volume'],
    ],
    title: n => `Keypad ${n}`,
  },
  expanders: {
    group: 'Devices',
    icon: 'i-lucide-cpu',
    description: 'Zone expanders on the keypad network: where they are, their areas, speaker and auxiliary input.',
    columns: [
      ['name', 'Location'],
      ['areas', 'Areas'],
      ['aux_input', 'Aux input'],
      ['volume', 'Volume'],
    ],
    title: named('Expander'),
  },
  wireless: {
    group: 'Devices',
    icon: 'i-lucide-radio',
    description: 'Ricochet devices learned to the panel\'s built-in receiver, in the order they were learned.',
    columns: [
      ['device_id', 'Device ID'],
    ],
    inUse: v => !!v.device_id,
    inUseLabel: 'Learned',
    title: n => `Wireless device ${n}`,
  },
  outputs: {
    group: 'Devices',
    icon: 'i-lucide-plug',
    description: 'What turns each output on: the panel\'s own outputs, the digi outputs that drive a communicator, keypad outputs and communicator channels.',
    columns: [
      ['function', 'Type'],
      ['areas', 'Areas'],
      ['attributes', 'Attributes'],
    ],
    inUse: v => v.group !== 0,
    inUseLabel: 'In use',
    title: n => `Output ${n}`,
  },
  system_timers: {
    group: 'System',
    icon: 'i-lucide-timer',
    description: 'Delays and durations for the whole panel, numbered as on the keypad\'s System timers menu.',
    columns: [],
    title: () => 'System timers',
  },
  system_config: {
    group: 'System',
    icon: 'i-lucide-toggle-right',
    description: 'Two-way choices for how the whole panel behaves, numbered as on the keypad\'s System config menu.',
    columns: [],
    title: () => 'System config',
  },
  system_options: {
    group: 'System',
    icon: 'i-lucide-settings-2',
    description: 'Volumes, alarm limits, the clock and the panel\'s speaker.',
    columns: [],
    title: () => 'System options',
  },
  messages: {
    group: 'System',
    icon: 'i-lucide-message-square-text',
    description: 'The text the keypads show.',
    columns: [],
    title: () => 'Text',
  },
  comms: {
    group: 'System',
    icon: 'i-lucide-phone',
    description: 'How the panel reports to an alarm receiving centre or sends texts. Only used with a communicator fitted.',
    columns: [],
    title: () => 'Communications',
  },
}

export function viewFor(key: string): ResourceView {
  return VIEWS[key] ?? {
    group: 'System',
    icon: 'i-lucide-settings',
    description: '',
    columns: [],
    title: n => `${key} ${n}`,
  }
}

/** An item's name: its bank name when the resource has them ("Digi output 3"), else the view's. */
export function itemTitle(resource: Resource, n: number, values: Values) {
  return resource.names?.[n - resource.first] ?? viewFor(resource.key).title(n, values)
}

/** Fields in their sections, in order of first appearance. */
export function sections(fields: Field[]) {
  const out: Array<{ name: string, fields: Field[] }> = []
  for (const f of fields) {
    const name = f.section ?? ''
    let group = out.find(s => s.name === name)
    if (!group) {
      group = { name, fields: [] }
      out.push(group)
    }
    group.fields.push(f)
  }
  return out
}

/** Whether a field matches a filter: its label, manual reference, help or option names. */
export function matches(field: Field, query: string) {
  const q = query.trim().toLowerCase()
  if (!q)
    return true
  return [
    field.label,
    field.ref,
    field.help,
    field.section,
    ...(field.options?.map(o => o.label) ?? []),
  ]
    .some(t => t?.toLowerCase().includes(q))
}
