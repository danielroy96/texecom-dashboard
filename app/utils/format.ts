import type { Field, FieldValue, LogEntry, Resource, StateSnapshot, SystemFlag, Values, ZoneState } from './types'
import { hasHoliday, hasTimerDays, holidayReading } from './schedules'

/** The archive may have more events than the current search has covered. */
export function logResultCount({ loaded, total, more, matches }: {
  loaded: number
  total: number | null
  more: boolean
  matches?: number
}) {
  const noun = loaded === 1
    ? 'event'
    : 'events'
  if (matches !== undefined) {
    const result = matches === 1
      ? '1 match'
      : `${matches} matches`
    return more
      ? `${result} in ${loaded} loaded ${noun}`
      : result
  }
  if (!more)
    return `${loaded} ${noun}`
  return total === null
    ? `${loaded} ${noun} loaded`
    : `${loaded} of ${total} events loaded`
}

export function formatSchedule(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 2359 || value % 100 > 59)
    return `Invalid time (${value})`
  return `${String(Math.floor(value / 100)).padStart(2, '0')}:${String(value % 100).padStart(2, '0')}`
}

// A control timer stores two identically labelled sets of fields. Keep their period
// letters consistent in editors, search results and the review list.
function timerPeriod(f: Field) {
  return f.section && /^Period [ab]$/i.test(f.section)
    ? `Period ${f.section.slice(-1).toUpperCase()}`
    : undefined
}

export function fieldLabel(f: Field) {
  const period = timerPeriod(f)
  return period
    ? `${period} · ${f.label}`
    : f.label
}

/** Where a search result opens, followed by its section and manual reference once each. */
export function settingDescription(page: string, field: Field) {
  const section = timerPeriod(field)
    ? undefined
    : field.section
  return [
    ...new Set([page, section, field.ref].filter(Boolean)),
  ].join(' · ')
}

const SECRET_KEYS = new Set([
  'code',
  'tag',
  'keyfob',
  'udl_password',
  'gprs_password',
])

/** A code, ID or password, which stays hidden until asked for. Known by name without the schema. */
export function isSecret(field: Field | undefined, key: string) {
  return field
    ? field.kind === 'secret'
    : SECRET_KEYS.has(key)
}

/**
 * A field's value in words, for tables, search and the review list. A secret is only ever
 * "Set" or "Not set" here: SecretValue shows it, when asked.
 */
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
      if (field.unit === 'hhmm')
        return formatSchedule(Number(value))
      return field.unit
        ? `${value} ${field.unit}`
        : String(value)
  }
}

export const AREA_STATES: Record<string, { label: string, color: 'success' | 'warning' | 'error' | 'secondary' | 'neutral', icon: string }> = {
  unknown: { label: 'Unknown', color: 'warning', icon: 'i-lucide-circle-help' },
  disarmed: { label: 'Disarmed', color: 'success', icon: 'i-lucide-shield-off' },
  arming: { label: 'Exit delay', color: 'warning', icon: 'i-lucide-timer' },
  pending: { label: 'Entry delay', color: 'warning', icon: 'i-lucide-timer' },
  armed_away: { label: 'Armed', color: 'secondary', icon: 'i-lucide-shield-check' },
  armed_home: { label: 'Part armed', color: 'secondary', icon: 'i-lucide-shield-half' },
  triggered: { label: 'Alarm', color: 'error', icon: 'i-lucide-siren' },
}

const COMMON_TIMES: Record<string, number[]> = {
  h: [1, 2, 4, 8, 12, 24, 48, 72, 168],
  s: [
    5,
    10,
    15,
    20,
    30,
    45,
    60,
    90,
    120,
    180,
    240,
    300,
  ],
  min: [
    1,
    2,
    3,
    5,
    10,
    15,
    20,
    30,
    45,
    60,
    90,
    120,
    180,
    240,
  ],
}

// Six common times to offer for a timer, around the one on the panel: timers in minutes run from
// a bell delay of 1 to a supervision time of 120.
export function commonTimes(field: Field, onPanel: FieldValue | undefined): number[] {
  const { unit = '', min = 0, max = Infinity } = field
  const times = (COMMON_TIMES[unit] ?? []).filter(t => min <= t && t <= max)
  const shorter = times.filter(t => t < Number(onPanel ?? 0)).length
  const start = Math.max(0, Math.min(shorter - 3, times.length - 6))
  return times.slice(start, start + 6)
}

/** Whether a field applies to an item (see Field.when). */
export function applies(field: Field, values: Values) {
  if (field.exclude_when?.in.includes(values[field.exclude_when.field]!))
    return false
  return !field.when || values[field.when.field] === field.when.equals
}

/**
 * A setting the panel stores but doesn't currently use. This is guidance
 * only. Missing metadata and unknown protocol values must keep every field
 * accessible, as must a staged edit when its controlling value changes.
 */
export function inactiveBecause(field: Field, values: Values, fields: Field[]) {
  const condition = field.used_when
  if (!condition)
    return
  const value = values[condition.field]
  if (value == null || condition.in.some(v => sameValue(v, value)))
    return
  const other = fields.find(f => f.key === condition.field)
  if (other?.options?.length && !other.options.some(o => o.value === value))
    return
  return other
}

/** Whether a "wireless" item has a device. Deleting one clears its type but can leave its ID. */
export function wirelessLearned(values: Values) {
  return !!values.device_id && values.device_type !== null
}

export function areaLetter(n: number) {
  return n <= 26
    ? String.fromCharCode(64 + n)
    : String(n) // the Elite 640's areas past Z
}

export function areaList(areas: number[] | null | undefined) {
  if (!areas?.length)
    return 'No areas'
  return `${areas.length === 1
    ? 'Area'
    : 'Areas'} ${areas.map(areaLetter).join(', ')}`
}

/** Per resource: where it sits in the navigation, the table's columns, what counts as in use. */
export interface ResourceView {
  /** The sidebar section it's in; none for the panel-wide lists, which their topics' pages link to. */
  group?: NavGroup
  /** Its name in the app, where the panel's own (the schema's label) needs a word more. */
  label?: string
  icon: string
  description: string
  /** Table columns: field key, and a short heading (the editor keeps the manual's full names). */
  columns: Array<[string, string]>
  inUse?: (v: Values) => boolean
  inUseLabel?: string
  empty?: string
  /**
   * Items are free to take (users, not zones, whose numbers are wiring): "Add a user" picks the
   *  first one not in use.
   */
  add?: string
  title: (n: number, v: Values) => string
}

// The sidebar's sections, by task rather than by the panel's menus: what someone wants to do
// ("make the bell quieter") finds its section without knowing the keypad's menu numbers. The
// panel-wide lists (System timers, config and options) are split across them by topic (TOPICS),
// and Area options sit on each area's page. The whole lists, in the manual's order, aren't in the
// sidebar: a topic page's "View all", ⌘K and help-text links ("System config option 05") open
// them. A section with one page shows as that page.
export type NavGroup = 'Zones' | 'Areas' | 'People' | 'Devices' | 'Bells and sounds'
  | 'Detection and arming' | 'Schedules' | 'Communications' | 'Panel'
export const NAV_GROUPS: NavGroup[] = [
  'Zones',
  'Areas',
  'People',
  'Devices',
  'Bells and sounds',
  'Detection and arming',
  'Schedules',
  'Communications',
  'Panel',
]

/** Each section's icon, for the sidebar. */
export const NAV_GROUP_ICONS: Record<NavGroup, string> = {
  'Zones': 'i-lucide-scan-eye',
  'Areas': 'i-lucide-map',
  'People': 'i-lucide-users',
  'Devices': 'i-lucide-cpu',
  'Bells and sounds': 'i-lucide-bell',
  'Detection and arming': 'i-lucide-radar',
  'Schedules': 'i-lucide-calendar-clock',
  'Communications': 'i-lucide-phone',
  'Panel': 'i-lucide-server',
}

/** A page gathering one topic's settings from the panel-wide lists, by their sections. */
export interface Topic {
  label: string
  group: NavGroup
  icon: string
  description: string
  related?: string
  parts: Array<{ resource: string, sections: string[] }>
}

export const TOPICS: Record<string, Topic> = {
  bells: {
    label: 'Bells and sounders',
    group: 'Bells and sounds',
    icon: 'i-lucide-bell',
    description: 'Set bell delays, alarm confirmation and speaker volume. Areas can have their own bell times.',
    related: 'areas',
    parts: [
      {
        resource: 'system_timers',
        sections: ['Bells and alarms'],
      },
      {
        resource: 'system_config',
        sections: ['Bells and sounders'],
      },
      {
        resource: 'system_options',
        sections: ['Panel speaker', 'Alarms'],
      },
    ],
  },
  zone_rules: {
    label: 'Zone behaviour',
    group: 'Detection and arming',
    icon: 'i-lucide-radar',
    description: 'Set zone response times, double knock and beam pair timing, soak tests and fault behaviour.',
    related: 'zones',
    parts: [
      {
        resource: 'system_timers',
        sections: ['Zones'],
      },
      {
        resource: 'system_config',
        sections: ['Zones'],
      },
    ],
  },
  arming: {
    label: 'Arming and omitting',
    group: 'Detection and arming',
    icon: 'i-lucide-shield-check',
    description: 'Set exit and automatic arming delays, omission rules, code tampers and engineer access.',
    related: 'area_options',
    parts: [
      {
        resource: 'system_timers',
        sections: ['Arming'],
      },
      {
        resource: 'system_config',
        sections: ['Omitting and arming', 'Security'],
      },
    ],
  },
  clock: {
    label: 'Clock',
    group: 'Schedules',
    icon: 'i-lucide-clock',
    description: 'Check panel time and configure the clock format, summer time and daily correction.',
    parts: [
      {
        resource: 'system_config',
        sections: ['Clock'],
      },
      {
        resource: 'system_options',
        sections: ['Clock'],
      },
    ],
  },
  reporting: {
    label: 'Reporting',
    group: 'Communications',
    icon: 'i-lucide-phone-outgoing',
    description: 'Panel-wide reporting delays, test calls, alarm reporting and modem level.',
    parts: [
      {
        resource: 'system_timers',
        sections: ['Communications'],
      },
      {
        resource: 'system_config',
        sections: ['Reporting'],
      },
      {
        resource: 'system_options',
        sections: ['Communications'],
      },
    ],
  },
  device_rules: {
    label: 'Device timers',
    group: 'Devices',
    icon: 'i-lucide-timer',
    description: 'Set output pulse lengths, wireless supervision and keyfob behaviour.',
    related: 'outputs',
    parts: [
      {
        resource: 'system_timers',
        sections: ['Outputs', 'Wireless'],
      },
      {
        resource: 'system_config',
        sections: ['Wireless'],
      },
    ],
  },
  keypads_power: {
    label: 'Keypads and power',
    group: 'Panel',
    icon: 'i-lucide-plug-zap',
    description: 'Set keypad timeouts, power and battery checks, service reminders and hardware monitoring.',
    related: 'keypads',
    parts: [
      {
        resource: 'system_timers',
        sections: ['Keypads', 'Power and service'],
      },
      {
        resource: 'system_config',
        sections: ['Keypads', 'Power', 'Other'],
      },
      {
        resource: 'system_options',
        sections: ['Monitor hardware'],
      },
    ],
  },
}

function named(noun: string) {
  return (n: number, v: Values) => v.name
    ? `${noun} ${n} · ${v.name}`
    : `${noun} ${n}`
}

export const VIEWS: Record<string, ResourceView> = {
  zones: {
    group: 'Zones',
    icon: 'i-lucide-scan-eye',
    description: 'Check live zone status and configure detectors, contacts and their areas.',
    columns: [
      ['name', 'Zone text'],
      ['type', 'Zone type'],
      ['areas', 'Areas'],
      ['wiring', 'Wiring'],
      ['chime', 'Chime'],
      ['attributes_1', 'Attributes'],
    ],
    inUse: v => v.type !== 0,
    empty: 'No zones in use',
    inUseLabel: 'In use',
    title: named('Zone'),
  },
  areas: {
    group: 'Areas',
    icon: 'i-lucide-map',
    description: 'Select an area to edit its arming mode, timers and area options.',
    columns: [
      ['name', 'Name'],
      ['arming_mode', 'Arming mode'],
      ['exit_time', 'Exit'],
      ['entry_time', 'Entry 1'],
      ['bell_duration', 'Bell duration'],
    ],
    title: (n, v) => v.name
      ? `Area ${areaLetter(n)} · ${v.name}`
      : `Area ${areaLetter(n)}`,
  },
  area_options: {
    icon: 'i-lucide-sliders-horizontal',
    description: 'Select the areas each option applies to. For one area, open its Area options tab under Areas.',
    columns: [],
    title: () => 'Area options',
  },
  suites: {
    group: 'Areas',
    icon: 'i-lucide-layers',
    description: 'Choose which areas arm together and how each suite arms.',
    columns: [
      ['name', 'Name'],
      ['areas', 'Areas'],
      ['arming_mode', 'Arm mode'],
    ],
    inUse: v => !!v.name || (Array.isArray(v.areas) && v.areas.length > 0),
    inUseLabel: 'In use',
    add: 'Add a suite',
    empty: 'No arm suites set up',
    title: named('Arm suite'),
  },
  users: {
    group: 'People',
    icon: 'i-lucide-users',
    description: 'Check access by area and user type. Codes, tags and keyfobs stay hidden until you open a user and show them.',
    columns: [
      ['name', 'Name'],
      ['type', 'Type'],
      ['areas', 'Areas'],
      ['code', 'Code'],
      ['tag', 'Tag'],
      ['keyfob', 'Keyfob'],
    ],
    inUse: v => !!(v.name || v.code || v.tag || v.keyfob),
    add: 'Add a user',
    empty: 'No users in use',
    inUseLabel: 'In use',
    title: named('User'),
  },
  keypads: {
    group: 'Devices',
    icon: 'i-lucide-calculator', // the nearest there is to a screen over a number pad
    description: 'Check keypad areas, alarm keys and zone mappings.',
    columns: [
      ['areas', 'Areas'],
      ['options', 'Options'],
      ['zone_1', 'Input 1'],
      ['zone_2', 'Input 2'],
      ['volume', 'Volume'],
      ['sounder', 'Sounder'],
    ],
    title: n => `Keypad ${n}`,
  },
  expanders: {
    group: 'Devices',
    icon: 'i-lucide-circuit-board',
    description: 'Check expander locations, areas and auxiliary inputs.',
    columns: [
      ['name', 'Location'],
      ['areas', 'Areas'],
      ['aux_input', 'Aux input'],
      ['volume', 'Volume'],
      ['sounder', 'Sounder'],
    ],
    title: named('Expander'),
  },
  wireless: {
    group: 'Devices',
    icon: 'i-lucide-radio',
    description: 'Each wireless device\'s health, signal and settings. Add or remove devices at the keypad.',
    columns: [
      ['device_type', 'Type'],
      ['device_id', 'Device ID'],
    ],
    inUse: wirelessLearned,
    inUseLabel: 'Learned',
    empty: 'No wireless devices learned',
    title: n => `Wireless device ${n}`,
  },
  outputs: {
    group: 'Devices',
    icon: 'i-lucide-plug',
    description: 'Choose what activates each output and which areas it follows.',
    columns: [
      ['function', 'Type'],
      ['areas', 'Areas'],
      ['attributes', 'Attributes'],
    ],
    inUse: v => v.group !== 0,
    empty: 'No outputs in use',
    inUseLabel: 'In use',
    title: n => `Output ${n}`,
  },
  system_timers: {
    icon: 'i-lucide-timer',
    description: 'Set panel-wide delays and durations. The numbers match the System timers menu on the keypad.',
    columns: [],
    title: () => 'System timers',
  },
  system_config: {
    icon: 'i-lucide-toggle-right',
    description: 'Configure panel behaviour by section or follow the System config numbers on the keypad.',
    columns: [],
    title: () => 'System config',
  },
  system_options: {
    icon: 'i-lucide-settings-2',
    description: 'Adjust speaker volume, alarm limits, the clock and modem level. Speaker tones and hardware monitoring have their own keypad menus.',
    columns: [],
    title: () => 'System options',
  },
  control_timers: {
    group: 'Schedules',
    icon: 'i-lucide-alarm-clock',
    description: 'Set days for each on and off time. A time with no days selected will not run.',
    columns: [
      ['a_on', 'A · On'],
      ['a_off', 'A · Off'],
      ['b_on', 'B · On'],
      ['b_off', 'B · Off'],
    ],
    inUse: hasTimerDays,
    inUseLabel: 'Scheduled',
    empty: 'No control timers scheduled',
    title: n => `Control timer ${n}`,
  },
  holidays: {
    group: 'Schedules',
    icon: 'i-lucide-calendar-off',
    description: 'Control timers skip these dates unless Holidays is selected for that time.',
    columns: [
      ['day', 'Date'],
    ],
    inUse: hasHoliday,
    add: 'Add a holiday',
    inUseLabel: 'Dated',
    empty: 'No holiday dates set',
    title: (n, v) => hasHoliday(v)
      ? `Holiday ${n} · ${holidayReading(v).label}`
      : `Holiday ${n}`,
  },
  messages: {
    group: 'Panel',
    label: 'Keypad text',
    icon: 'i-lucide-message-square-text',
    description: 'Edit keypad messages, part arm names, output text and the printer header. Each keypad line holds 16 characters.',
    columns: [],
    title: () => 'Keypad text',
  },
  comms: {
    group: 'Communications',
    icon: 'i-lucide-phone',
    description: 'Dialling, Wintex upload and download (UDL), communicator modules and COM ports.',
    columns: [],
    title: () => 'Communications',
  },
  zone_reports: {
    group: 'Communications',
    icon: 'i-lucide-file-scan',
    description: 'Codes sent to the alarm receiving centre (ARC) by zone type. Bypass means omit and unbypass means reinstate.',
    columns: [
      ['contact_id', 'Contact ID'],
      ['contact_id_bypass', 'Contact ID bypass'],
      ['sia_alarm', 'SIA alarm'],
      ['sia_restore', 'SIA restore'],
      ['sia_bypass', 'SIA bypass'],
      ['sia_unbypass', 'SIA unbypass'],
    ],
    title: n => `Zone type ${n}`,
  },
  event_reports: {
    group: 'Communications',
    icon: 'i-lucide-file-clock',
    description: 'Codes sent to the alarm receiving centre (ARC) for panel events and restores.',
    columns: [
      ['contact_id', 'Contact ID'],
      ['sia_alarm', 'SIA event'],
      ['sia_restore', 'SIA restore'],
    ],
    title: n => `Event ${n}`,
  },
  arcs: {
    group: 'Communications',
    icon: 'i-lucide-headset',
    description: 'Choose how each alarm receiving centre (ARC) receives reports. Reporting requires a communicator.',
    columns: [
      ['protocol', 'Protocol'],
      ['primary_number', 'Primary number'],
      ['secondary_number', 'Secondary number'],
      ['dial_attempts', 'Attempts'],
      ['report_areas', 'Report areas'],
      ['reports', 'Reports'],
    ],
    inUse: v => v.protocol !== 0,
    inUseLabel: 'Configured only',
    add: 'Set up ARC',
    empty: 'No alarm receiving centres configured',
    title: n => `ARC ${n}`,
  },
}

export function viewFor(key: string): ResourceView {
  return VIEWS[key] ?? {
    group: key.endsWith('_reports')
      ? 'Communications'
      : 'Panel',
    icon: 'i-lucide-settings',
    description: '',
    columns: [],
    title: n => `${key} ${n}`,
  }
}

/** A settings page's name: the view's, else the panel's own. */
export function resourceLabel(resource: Resource) {
  return VIEWS[resource.key]?.label ?? resource.label
}

/** An item's name: its bank name when the resource has them ("Digi output 3"), else the view's. */
export function itemTitle(resource: Resource, n: number, values: Values) {
  return resource.names?.[n - resource.first] ?? viewFor(resource.key).title(n, values)
}

export function zoneSettings(number: number) {
  return {
    path: '/settings/zones',
    query: {
      item: String(number),
    },
  }
}

/** Keep numbered zones distinct from keypad references and fuzzy field matches. */
export function matchingZones<T extends { name: string, number: number }>(query: string, zones: T[]): T[] {
  const q = query.trim().toLowerCase()
  const numbered = /^(?:zone\s*(?:#\s*)?|z|#)(\d+)$/.exec(q)
  if (numbered)
    return zones.filter(z => z.number === Number(numbered[1]))
  if (q.length < 2 || q === 'zone' || q === 'zones')
    return []
  const matches = zones.filter(z => z.name?.toLowerCase().includes(q))
  return matches.sort((a, b) => Number(b.name.toLowerCase() === q) - Number(a.name.toLowerCase() === q)).slice(0, 6)
}

// The numbered lists overlap. A qualified keypad reference must not
// return other menus or a help sentence that happens to mention it.
function menuReference(text: string) {
  const match = /^(?:system )?(timers?|config|options?|area options?)(?: option)?\s*#?(\d{1,2})$/i.exec(text)
  return match
    ? {
        menu: match[1]!.toLowerCase().replace(/s$/, ''),
        number: Number(match[2]),
      }
    : undefined
}

/** Keep sections in first-appearance order, or group a keypad menu in tens. */
export function sections(fields: Field[], keypadOrder = false): Array<{ name: string, fields: Field[] }> {
  if (keypadOrder) {
    // Include separate Global Options entries (e.g. Monitor hardware)
    // after the numbered menu. Never invent a keypad number for them.
    const numbered = fields.flatMap((field) => {
      const ref = menuReference(field.ref ?? '')
      return ref
        ? [
            { number: ref.number, field },
          ]
        : []
    }).sort((a, b) => a.number - b.number)
    const ranges = new Map<number, Field[]>()
    for (const { number, field } of numbered) {
      const start = number - number % 10
      if (!ranges.has(start))
        ranges.set(start, [])
      ranges.get(start)!.push(field)
    }
    const groups = Array.from(ranges.values(), (items) => {
      const first = items[0]!.ref!
      const last = items.at(-1)!.ref!
      return {
        name: first === last
          ? first
          : `${first}–${last.split(' ').at(-1)}`,
        fields: items,
      }
    })
    return [
      ...groups,
      ...sections(fields.filter(f => !menuReference(f.ref ?? ''))),
    ]
  }
  const out: Array<{ name: string, fields: Field[] }> = []
  for (const f of fields) {
    const name = timerPeriod(f) ?? f.section ?? ''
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
export function matches(field: Field, query: string, savedText?: FieldValue) {
  const q = query.trim().toLowerCase()
  if (!q)
    return true
  // Search the saved text so typing a replacement keeps the editor open.
  if (typeof savedText === 'string' && savedText.toLowerCase().replace(/ +/g, ' ').includes(q))
    return true
  const ref = menuReference(field.ref ?? '')
  if (ref) {
    const queryRef = menuReference(q)
    if (queryRef)
      return ref.menu === queryRef.menu && ref.number === queryRef.number
    if (/^(?:\d{2}|#\d{1,2})$/.test(q))
      return ref.number === Number(q.replace('#', ''))
  }
  return [
    field.label,
    field.ref,
    field.help,
    field.section,
    ...(field.options?.map(o => o.label) ?? []),
    ...Object.values(field.option_help ?? {}),
  ]
    .some(t => t?.toLowerCase().includes(q))
}

/** Log event codes whose parameter is a zone, and those whose parameter is a user. */
export const ZONE_EVENTS = new Set([
  ...Array.from({ length: 21 }, (_, i) => i + 1),
  67,
  68,
  97,
  99,
  104,
  105,
])
export const USER_EVENTS = new Set([
  31,
  37,
  38,
  41,
  42,
  77,
  78,
  79,
  80,
  83,
  84,
  114, // User Added (a code set on a user without one)
  115, // User Deleted
])

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

/**
 * The event as the keypad words it: its name, then its group's word ("Remote Open/Close · Armed"),
 * unless the name already says it, as in "Exit Started".
 */
export function eventText(e: Pick<LogEntry, 'name' | 'group_word'>) {
  if (!e.group_word)
    return e.name
  const inName = new Set(words(e.name))
  return words(e.group_word).some(w => inName.has(w))
    ? e.name
    : `${e.name} · ${e.group_word}`
}

/** The receiver summary gives the event name separately. Keep Alarm and Restore distinct. */
export function jammingEvent(entry?: Pick<LogEntry, 'panel_time' | 'group_word'>) {
  if (!entry)
    return 'None in the event log'
  return [
    entry.group_word,
    formatTime(entry.panel_time),
  ].filter(Boolean).join(' · ')
}

/** What a few other log events' parameter means, as the keypad's View Event Log shows it. */
export function logParameter(code: number, parameter: number): string {
  switch (code) {
    case 113: // Remote Command: the COM port it came in on ("Com1 Rmt Command")
      return `COM${parameter}`
    case 137: // Remote Access Begin: who connected
      return parameter === 100
        ? 'Texecom Cloud Services'
        : `App user ${parameter}`
  }
  return ''
}

/** How far the panel's clock is out, in words ("3 min 10 s fast"). */
export function formatDrift(seconds: number): string {
  const s = Math.abs(seconds)
  if (s < 2)
    return 'on time'
  const way = seconds > 0
    ? 'fast'
    : 'slow'
  if (s < 60)
    return `${s} s ${way}`
  if (s < 3600) {
    return `${Math.floor(s / 60)} min${s % 60
      ? ` ${s % 60} s`
      : ''} ${way}`
  }
  const minutes = Math.round(s / 60)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h} h${m
    ? ` ${m} min`
    : ''} ${way}`
}

/** What a fault or tamper the panel reports means, and what to do about it. */
export const CONDITION_HELP: Record<string, string> = {
  'AC Fail': 'The panel has lost its mains supply and is running on its battery. Check the fused spur and the panel\'s mains fuse.',
  'Low Battery': 'The panel\'s standby battery is low. With mains on it should recharge within a day; if this doesn\'t clear, the battery needs replacing.',
  'Mains Over Voltage': 'The panel saw its supply voltage too high. If it keeps happening, have the supply checked.',
  'Telephone Line Fault': 'The panel can\'t see a phone line on its communicator. Expected if nothing is connected there.',
  'Fail to Communicate': 'The panel couldn\'t get a report through to where it sends alarms.',
  'Expander Trouble': 'The panel has lost touch with a zone expander on its network (the wireless receiver is one). Check its wiring.',
  'Remote Keypad Trouble': 'The panel has lost touch with a keypad on its network. Check its wiring.',
  'Expander Low Voltage': 'A zone expander is getting too little power.',
  'Supervision Fault': 'A wireless device hasn\'t checked in with the panel for too long. Check its battery and that it\'s in range.',
  'RF Device Low Battery': 'A wireless device\'s battery is low: replace it soon.',
  'Radio Jamming': 'The wireless receiver detected interference that could block its devices.',
  'Zone Fault': 'A zone reports a fault (a wiring problem, or a detector reporting one).',
  'Zone Masked': 'A detector reports that it\'s been covered or blocked.',
  'PSU AC Fail': 'A power supply module has lost mains.',
  'PSU Low Output Fail': 'A power supply module\'s output is too low.',
  'Panel Box Tamper': 'The panel\'s lid is open or its tamper switch is open.',
  'Bell Tamper': 'The external bell box\'s tamper is open: its cover is off, or its wiring is cut.',
  'Auxiliary Tamper': 'The panel\'s auxiliary tamper input is open.',
  'Expander Tamper': 'A zone expander\'s tamper is open.',
  'Keypad Tamper': 'A keypad has been taken off the wall or opened.',
  'PSU Tamper': 'A power supply module\'s tamper is open.',
  'GSM Tamper': 'The GSM communicator\'s tamper is open.',
}

/**
 * The panel's system flags that need someone (GET /v1/alerts `system`, kinds fault and
 * attention), in plain words. The names are the manual's system output types, which the flags
 * follow (texecom-service connect.SystemFlags).
 */
export const SYSTEM_FLAG_HELP: Record<number, { title: string, help: string }> = {
  0: { title: 'ATS path fault', help: 'A path the panel reports alarms over isn\'t working.' },
  1: { title: 'Mains power off', help: CONDITION_HELP['AC Fail']! },
  2: { title: 'Auxiliary fuse blown', help: 'The fuse for the panel\'s 12 V supply to detectors and keypads has blown. Things powered from it may stop working.' },
  3: { title: 'Bell tamper', help: CONDITION_HELP['Bell Tamper']! },
  4: { title: 'Auxiliary tamper', help: CONDITION_HELP['Auxiliary Tamper']! },
  5: { title: 'Panel lid tamper', help: CONDITION_HELP['Panel Box Tamper']! },
  6: { title: 'Engineer working', help: 'Someone is in the engineer menu at a keypad.' },
  7: { title: 'Confirm devices', help: 'A keypad or expander has gone missing from the panel\'s network, or a new one needs confirming (engineer menu, Confirm Devices).' },
  8: { title: 'Service due', help: 'The panel\'s service interval has run out: it\'s time for the alarm\'s maintenance visit. An engineer clears it.' },
  9: { title: 'Bell fuse blown', help: 'The fuse for the bell output has blown, so the external bell may not sound.' },
  10: { title: 'Battery fault', help: 'The panel\'s standby battery failed its check or is low. With mains on it should recharge within a day; if this doesn\'t clear, the battery needs replacing.' },
  15: { title: 'Communicator failed', help: 'The panel couldn\'t get a report through to where it sends alarms.' },
  18: { title: 'Remote access locked out', help: 'Too many wrong UDL passwords: the panel is refusing remote access for a while.' },
  21: { title: 'Confirmed alarm', help: 'Two detectors went off in one alarm, so the panel counts it as confirmed.' },
  28: { title: 'Wireless keypad failed', help: 'A wireless keypad isn\'t working.' },
  30: { title: 'No radio signal', help: 'The wireless receiver isn\'t hearing its devices.' },
  31: { title: 'Wireless keypad lost', help: 'A wireless keypad hasn\'t been heard from for too long.' },
  44: { title: 'Communications fault', help: 'A communicator on one of the panel\'s COM ports reports a fault.' },
  45: { title: 'Radio jamming', help: CONDITION_HELP['Radio Jamming']! },
  46: { title: 'Wireless receiver tamper', help: 'The wireless receiver\'s tamper is open.' },
  50: { title: 'Panel fault', help: 'The panel reports a fault in itself (CIE fault).' },
  51: { title: 'PSU fuse blown', help: 'A power supply module\'s fuse has blown.' },
  52: { title: 'PSU battery fault', help: 'A power supply module\'s battery is low or failed.' },
  54: { title: 'PSU mains fault', help: CONDITION_HELP['PSU AC Fail']! },
  58: { title: 'IP path fault', help: 'The panel\'s internet reporting path isn\'t working.' },
  59: { title: 'Keyfob battery low', help: 'A keyfob\'s battery is low: replace it soon.' },
  60: { title: 'Power supply failure', help: 'A power supply module has failed.' },
  61: { title: 'Charger fault', help: 'The battery charger isn\'t charging the standby battery.' },
  62: { title: 'GSM tamper', help: CONDITION_HELP['GSM Tamper']! },
  63: { title: 'Auxiliary fault', help: 'The panel reports a fault on its auxiliary supply.' },
}

/** System flags the overview already shows as a condition (from the panel's log), by that name. */
const SYSTEM_FLAG_SAME_AS: Record<number, string> = {
  1: 'AC Fail',
  3: 'Bell Tamper',
  4: 'Auxiliary Tamper',
  5: 'Panel Box Tamper',
  10: 'Low Battery',
  45: 'Radio Jamming',
  54: 'PSU AC Fail',
  62: 'GSM Tamper',
}

/**
 * The system flags to show as alerts: faults and those that need someone, leaving out any the
 * conditions (faults and tampers) already show.
 */
export function systemAlerts(
  system: SystemFlag[] | null | undefined,
  conditions: { faults: string[], tampers: string[] } | null | undefined,
): Array<SystemFlag & { title: string, help: string }> {
  const shown = new Set([
    ...(conditions?.faults ?? []),
    ...(conditions?.tampers ?? []),
  ].map(c => c.split(':')[0]!.trim()))
  return (system ?? [])
    .filter(f => f.kind !== 'status')
    .filter(f => !(SYSTEM_FLAG_SAME_AS[f.flag] && shown.has(SYSTEM_FLAG_SAME_AS[f.flag]!)))
    .map(f => ({
      ...f,
      title: SYSTEM_FLAG_HELP[f.flag]?.title ?? f.name,
      help: SYSTEM_FLAG_HELP[f.flag]?.help ?? 'The panel reports this. The keypad\'s View Act. Faults menu (under SYSTEM ALERTS) shows the same.',
    }))
}

/** The help for a condition, which may carry a zone ("Zone Fault: Front Door"). */
export function conditionHelp(name: string): string {
  return CONDITION_HELP[name.split(':')[0]!.trim()]
    ?? 'The panel reports this. The keypad\'s View Act. Faults menu (under SYSTEM ALERTS) shows the same.'
}

/** How long ago a time was, in words ("3 min ago", "2 days ago"). */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 10)
    return 'just now'
  if (s < 60)
    return `${s} s ago`
  if (s < 3600)
    return `${Math.floor(s / 60)} min ago`
  if (s < 86_400)
    return `${Math.floor(s / 3600)} h ago`
  const d = Math.floor(s / 86_400)
  return d === 1
    ? '1 day ago'
    : `${d} days ago`
}

/** The numbers (1-based) of the bits set in a mask: a zone's areas, say. */
export function bitsOn(mask: number, bits = 32): number[] {
  const out: number[] = []
  for (let i = 0; i < bits; i++) {
    if (mask & (1 << i))
      out.push(i + 1)
  }
  return out
}

/**
 * The areas with zones in them, by number. An empty area never reads "ready" or changes, so it
 * says nothing useful.
 */
export function areasInUse(state: StateSnapshot | null | undefined) {
  const used = Object.values(state?.zones ?? {}).reduce((mask, z) => mask | z.areas, 0)
  // A zone can refer to an area before its first status report arrives.
  return bitsOn(used).map(n => ({
    n,
    ...(state?.areas[n] ?? { state: null, ready: null, reset_required: null }),
  }))
}

// A missing area reading must not let the header claim every area is disarmed.
const STATUS_PRIORITY = [
  'triggered',
  'pending',
  'arming',
  'armed_away',
  'armed_home',
  'unknown',
  'disarmed',
]

/**
 * Known non-disarmed areas, including ones without a zone on Overview. The
 * service checks the panel itself before sending a command.
 */
export function areasToDisarm(state: StateSnapshot | null | undefined) {
  return Object.entries(state?.areas ?? {})
    .filter(([, a]) => a.state && a.state !== 'disarmed' && a.state !== 'unknown' && AREA_STATES[a.state])
    .map(([n]) => Number(n))
}

export function areaSummary(state: StateSnapshot | null | undefined) {
  const areas = areasInUse(state)
  const byStatus = new Map<string, number[]>()
  for (const area of areas) {
    const key = area.state && STATUS_PRIORITY.includes(area.state)
      ? area.state
      : 'unknown'
    const numbers = byStatus.get(key) ?? []
    numbers.push(area.n)
    byStatus.set(key, numbers)
  }
  const groups = STATUS_PRIORITY.flatMap((key) => {
    const numbers = byStatus.get(key)
    return numbers
      ? [
          { key, ...AREA_STATES[key]!, numbers },
        ]
      : []
  })
  const first = groups[0]
  if (!first)
    return null
  const ids = first.numbers.length <= 2
    ? first.numbers.map(areaLetter).join(', ')
    : `${first.numbers.length} areas`
  return {
    groups,
    total: areas.length,
    color: first.color,
    icon: first.icon,
    label: groups.length === 1
      ? first.label
      : `${first.label} · ${ids}`,
  }
}

/**
 * One CSV cell, quoted. Text starting with = + - @ (or a tab or carriage return) would run as a
 * formula when the file's opened in a spreadsheet, and zone and user names are typed at a
 * keypad: those get a leading ' so they stay text. Numbers are left as they are.
 */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined
    ? ''
    : String(v)
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s))
    s = `'${s}`
  return `"${s.replaceAll('"', '""')}"`
}

/** Whether two field values are the same; lists (a bitmask's bits) in any order. */
export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined) {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length)
      return false
    const order = (x: unknown, y: unknown) => (x as number) - (y as number)
    const sa = [...a].sort(order)
    const sb = [...b].sort(order)
    return sa.every((v, i) => v === sb[i])
  }
  return a === b
}

/** A zone's live state as a badge: tamper, fault, omitted, open or clear. */
export function zoneLiveBadge(z: Pick<ZoneState, 'type_name' | 'active' | 'condition' | 'fault' | 'bypassed' | 'masked' | 'failed_test'>) {
  if (z.condition === 'tamper' || z.condition === 'short')
    return { label: 'Tamper', color: 'error' as const }
  if (z.fault || z.masked || z.failed_test)
    return { label: 'Fault', color: 'warning' as const }
  if (z.bypassed)
    return { label: 'Omitted', color: 'neutral' as const }
  if (z.active == null && z.condition !== 'active' && z.condition !== 'secure')
    return { label: 'Unknown', color: 'neutral' as const }
  if (z.active ?? z.condition === 'active') {
    return {
      label: z.type_name?.startsWith('Entry')
        ? 'Open'
        : 'Movement',
      color: 'warning' as const,
    }
  }
  return {
    label: z.type_name?.startsWith('Entry')
      ? 'Closed'
      : 'Clear',
    color: 'success' as const,
  }
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

/**
 * A time in the app's one format: "3 Dec 2026, 19:35" (with seconds where they matter, as in
 * the event log). Takes the panel's own wall-clock times ("2026-12-03 19:35:54", no zone: they're
 * shown as the panel has them) and the service's RFC 3339 times (shown in this browser's zone).
 */
export function formatTime(t: string | Date | null | undefined, opts: { seconds?: boolean, date?: boolean } = {}): string {
  if (!t)
    return '—'
  let parts: [number, number, number, number, number, number]
  const panel = typeof t === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/.test(t)
  if (panel) {
    const [date, time] = (t as string).split(/[ T]/) as [string, string]
    const [y, mo, d] = date.split('-').map(Number) as [number, number, number]
    const [h, mi, sec = 0] = time.split(':').map(Number) as [number, number, number?]
    parts = [y, mo, d, h, mi, sec]
  }
  else {
    const x = t instanceof Date
      ? t
      : new Date(t)
    if (Number.isNaN(x.getTime()))
      return String(t)
    parts = [
      x.getFullYear(),
      x.getMonth() + 1,
      x.getDate(),
      x.getHours(),
      x.getMinutes(),
      x.getSeconds(),
    ]
  }
  const [y, mo, d, h, mi, sec] = parts
  const pad = (n: number) => String(n).padStart(2, '0')
  const clock = `${pad(h)}:${pad(mi)}${opts.seconds
    ? `:${pad(sec)}`
    : ''}`
  return opts.date === false
    ? clock
    : `${d} ${MONTHS[mo - 1]} ${y}, ${clock}`
}

/** Explain the pages currently hidden from the sidebar, including grouped topics. */
export function notFittedNote(hidden: Set<string>): string {
  const what = [
    hidden.has('wireless') && 'no wireless devices are learned',
    [
      'arcs',
      'zone_reports',
      'event_reports',
      'reporting',
    ].some(key => hidden.has(key))
    && 'no alarm receiving centre (ARC) is configured',
    hidden.has('expanders') && 'no expanders are fitted',
  ].filter(Boolean) as string[]
  const list = what.length > 1
    ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}`
    : what[0] ?? ''
  return `${hidden.size} ${hidden.size === 1
    ? 'page'
    : 'pages'} hidden${list
    ? ` because ${list}`
    : ''}`
}

/**
 * A setting's help, cut where it names another setting by its keypad number ("System config
 * option 05", "System timers 01"), so each can be a link to it. Parts are text or a link to the
 * field with that reference.
 */
export function helpParts(help: string, resources: Resource[]): Array<{ text: string, link?: { resource: Resource, field: Field } }> {
  const out: Array<{ text: string, link?: { resource: Resource, field: Field } }> = []
  const re = /\b(System (?:timers|config|options)|Area options)(?: option)? (\d{1,2})\b/g
  let at = 0
  for (const m of help.matchAll(re)) {
    const ref = `${m[1]} ${m[2]!.padStart(2, '0')}`
    let found: { resource: Resource, field: Field } | undefined
    for (const r of resources) {
      const f = r.fields.find(f => f.ref === ref)
      if (f) {
        found = { resource: r, field: f }
        break
      }
    }
    if (!found)
      continue
    if (m.index! > at) {
      out.push({
        text: help.slice(at, m.index),
      })
    }
    out.push({ text: m[0], link: found })
    at = m.index! + m[0].length
  }
  if (at < help.length) {
    out.push({
      text: help.slice(at),
    })
  }
  return out
}

/** Where a setting is shown: its topic page (for the panel-wide lists) or its own page. */
export function settingPlace(resource: Resource, field: Field, item?: number) {
  const topic = Object.entries(TOPICS)
    .find(([, t]) => t.parts.some(p => p.resource === resource.key && p.sections.includes(field.section ?? '')))?.[0]
  return {
    label: topic
      ? TOPICS[topic]!.label
      : resourceLabel(resource),
    to: {
      path: topic
        ? `/settings/topic/${topic}`
        : `/settings/${resource.key}`,
      query: {
        find: field.label,
        field: field.key,
        ...(item !== undefined && resource.count > 1
          ? {
              item: String(item),
            }
          : {}),
      },
    },
  }
}

/**
 * ⌘K's order for what it found: those whose name has every word typed first, then the rest
 * (found by their options, help or place), each in the order they were found.
 */
export function namesFirst<T extends { label?: string, fieldName?: string, refText?: string, options?: string[] }>(query: string, items: T[]): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length)
    return items
  const q = words.join(' ')
  const exact = (i: T) => [
    i.label,
    i.fieldName,
    i.refText,
    ...(i.options ?? []),
  ].some(s => s?.toLowerCase().split(/ \(|\)$/).includes(q))
  const named = (i: T) => words.every(w => i.label?.toLowerCase().includes(w))
  return [
    ...items.filter(exact),
    ...items.filter(i => !exact(i) && named(i)),
    ...items.filter(i => !exact(i) && !named(i)),
  ]
}
