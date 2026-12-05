// The gateway's JSON, as texecom-service serves it (its README documents the API).

export type FieldKind = 'text' | 'enum' | 'int' | 'bool' | 'bitmask' | 'secret'

export interface FieldOption {
  value: number
  label: string
}

export interface Field {
  key: string
  label: string
  help?: string
  kind: FieldKind
  size: number
  options?: FieldOption[]
  min?: number
  max?: number
  unit?: string
  status: 'verified' | 'inferred'
  writable: boolean
  /** Where the manual and the keypad menu describe it: "Area options 05". */
  ref?: string
  /** Groups fields in the editor. */
  section?: string
  /** Only applies to items where another field has this value (wiring: wired zones only). */
  when?: { field: string, equals: FieldValue }
}

export interface Resource {
  key: string
  label: string
  count: number
  first: number
  /** Item names, when items aren't simply numbered (output banks). */
  names?: string[]
  fields: Field[]
}

export interface LogInfo {
  key: string
  label: string
  capacity: number
}

export interface Schema {
  panel: string
  firmware: string
  writes: boolean
  resources: Resource[]
  logs: LogInfo[]
}

export type FieldValue = string | number | boolean | number[]
export type Values = Record<string, FieldValue>

export interface Item {
  number: number
  values: Values
}

export interface PanelInfo {
  link: boolean
  panel: { model: string, zones: number, firmware: string } | null
  memory_map: { panel: string, firmware: string } | null
  udl: { logged_in: boolean, banner: string }
  writes: boolean
  /** What the service lets the app do besides settings (gateway.keypad, .reset, .clock). */
  controls?: { keypad: boolean, reset: boolean, clock: boolean }
  /** Whether the service keeps the log archive and config snapshots (data_dir). */
  history?: boolean
}

export interface AreaState {
  state: string | null
  ready: boolean | null
  reset_required: boolean | null
}

export interface ZoneState {
  name: string
  type: number
  type_name: string
  areas: number
  active: boolean | null
  condition?: 'secure' | 'active' | 'tamper' | 'short'
  fault?: boolean
  bypassed?: boolean
  masked?: boolean
  alarmed?: boolean
  failed_test?: boolean
}

export interface Power {
  panel_voltage: number
  battery_voltage: number
  panel_current_ma: number
  battery_current_ma: number
}

export interface StateSnapshot {
  link: boolean
  panel: PanelInfo['panel']
  areas: Record<string, AreaState>
  zones: Record<string, ZoneState>
  users: Record<string, string>
  power: Power | null
  conditions: { mains: boolean | null, tampers: string[], faults: string[] }
}

export interface LogEntry {
  slot?: number
  /** Archived entries: the archive's own ID. */
  id?: number
  code: number
  name: string
  group: number
  parameter: number
  areas: number
  panel_time: string
  /** Archived entries: whether the panel still holds it (null until the service has read it). */
  on_panel?: boolean | null
}

/** GET /v1/log: one page, newest first. */
export interface LogPage {
  log: string
  label: string
  ordered: boolean
  capacity: number
  /** True when served from the service's archive, which keeps what the panel overwrites. */
  archive: boolean
  /** When the service last read this log from the panel. */
  read_at?: string | null
  entries: LogEntry[]
  /** Cursor for older entries ("" or absent when there are none). */
  next?: string
  total?: number
}

export interface Snapshot {
  id: number
  taken: string
  reason: string
  panel: string
  firmware: string
}

export interface SnapshotDiff {
  from: Snapshot
  to: Snapshot
  changes: Array<{
    resource: string
    number: number
    item: string
    field: string
    old: FieldValue
    new: FieldValue
  }>
  /** Changed bytes no field covers yet, as hex. */
  unmapped: Array<{ address: number, old: string, new: string }>
}

/** GET /v1/alerts: what the keypad's SYSTEM ALERTS would show. */
export interface Alerts {
  areas: Array<{ area: number, state: string, alarm: boolean, reset_required: boolean, resettable: boolean }>
  /** Alarms since the last reset, newest first (from the panel's alarm log). */
  alarms: LogEntry[]
  alarms_error: string | null
  alarms_error_code?: string
  last_reset: string | null
  /** The last arming attempt, when it failed. */
  arm_failed: LogEntry | null
  conditions: StateSnapshot['conditions']
  /** Connect's system flags, raw: not decoded yet. */
  system_flags: string | null
  /** Whether the service lets the app reset (gateway.reset). */
  reset: boolean
}

/** GET /v1/clock. */
export interface Clock {
  panel_time: string
  server_time: string
  /** Positive: the panel is ahead. */
  drift_seconds: number
  drift_before_seconds?: number
  time_zone: string
  /** Whether the service lets the app set it (gateway.clock). */
  settable: boolean
}

export type PanelEvent
  = | ({ type: 'zone', zone: number, active: boolean } & Omit<Partial<ZoneState>, 'type'>)
    | { type: 'area', area: number, state: string }
    | { type: 'user', user: number, name: string | null, method: string }
    | ({ type: 'log' } & LogEntry)
    | ({ type: 'power', mains: boolean | null } & Power)

/** What the keypad shows: two lines of 16 characters. */
export interface Screen {
  lines: [string, string]
  /** The 32 bytes in hex, for characters the text can't show. */
  raw: string
  source: 'connect' | 'udl'
  at: string
}

/** A keypad whose screen the app can show (GET /v1/display/screens). */
export interface KeypadScreen {
  id: string
  label: string
  /** Whether the app can press its keys: only the panel's virtual keypad. */
  keys: boolean
}

export interface DisplayUpdate {
  screen?: Screen
  error?: string
}
