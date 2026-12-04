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
  code: number
  name: string
  group: number
  parameter: number
  areas: number
  panel_time: string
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
  /** Read over UDL, which the panel refuses while an area is set. */
  needs_unset: boolean
}

export interface DisplayUpdate {
  screen?: Screen
  error?: string
}
