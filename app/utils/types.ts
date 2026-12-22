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
  /**
   * verified: checked on a panel; derived: placed on this model from Wintex's tables, not checked
   *  on one; inferred: decoded against the manual, not checked.
   */
  status: 'verified' | 'derived' | 'inferred'
  writable: boolean
  /** What a change could do that's hard to see or undo. Sending one needs confirming. */
  risk?: string
  /** Where the manual and the keypad menu describe it: "Area options 05". */
  ref?: string
  /** Groups fields in the editor. */
  section?: string
  /** Only applies to items where another field has this value (wiring: wired zones only). */
  exclude_when?: { field: string, in: FieldValue[] }
  when?: { field: string, equals: FieldValue }
  /** What each option means, by value (JSON keys are strings). */
  option_help?: Record<string, string>
  /** The setting that names each option, by value: area A's text for option A. */
  option_names?: Record<string, FieldLink>
  /** A setting elsewhere that decides whether this one is used at all. */
  used_if?: FieldLink & { equals: FieldValue }
  /** Used only while another field of the same item has one of these values (exit delay: Timed exit or Deferred). */
  used_when?: { field: string, in: FieldValue[] }
  /** Few people need it: kept out of the way. */
  detail?: boolean
}

/** A field of one item of another resource: areas/1/name. */
export interface FieldLink {
  resource: string
  number: number
  field: string
}

export interface Resource {
  key: string
  label: string
  count: number
  first: number
  /** Item names, when items aren't simply numbered (output banks). */
  names?: string[]
  fields: Field[]
  /** Named sets of values an item can be given in one go (the keypad's user types). */
  presets?: Preset[]
}

export interface Preset {
  name: string
  help: string
  values: Values
}

export interface LogInfo {
  key: string
  label: string
  capacity: number
}

export interface Schema {
  walk_types?: number[]
  panel: string
  firmware: string
  writes: boolean
  /**
   * exact: the map was made for this model and firmware; compatible: another firmware, so
   *  nothing is writable.
   */
  match?: 'exact' | 'compatible'
  /** Settings not checked on this model (derived) can be changed. */
  writes_unverified?: boolean
  resources: Resource[]
  logs: LogInfo[]
}

export type FieldValue = string | number | boolean | number[]
export type Values = Record<string, FieldValue>

export interface Item {
  available?: boolean
  number: number
  values: Values
}

export interface PanelInfo {
  time_zone?: string
  link: boolean
  panel: { model: string, zones: number, firmware: string } | null
  memory_map: { panel: string, firmware: string } | null
  udl: { logged_in: boolean, banner: string }
  writes: boolean
  /** What the service lets the app do besides settings (gateway.keypad, .reset, .clock, .control, .chime, .tests, .codes). */
  controls?: { keypad: boolean, reset: boolean, clock: boolean, control?: boolean, chime?: boolean, tests?: boolean, codes?: boolean }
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
  /** Output locations read or reported since the service connected (older services: absent). */
  outputs?: OutputLocation[]
}

/** One output location's state: a bit per output. */
export interface OutputLocation {
  location: number
  name: string
  state: number
  at: string
  /** "read" (Get Outputs, when the service connects) or "message" (the panel reported a change). Older services: absent. */
  source?: 'read' | 'message'
}

/** GET /v1/outputs. */
export interface Outputs {
  locations: Array<OutputLocation & { bits: number[] | null }>
  outputs: Array<{
    number: number
    name: string
    /** Its output type, from the settings ("System: Bell"), when they could be read. */
    function: string | null
    group: number | null
    /** Where its state arrives; null when that isn't known (keypad outputs). */
    location: number | null
    bit: number | null
    /** null until its location has been read or reported. */
    on: boolean | null
    at: string | null
  }>
  config_error: DiagError | null
  /** Whether which bit is which output has been checked on the panel. */
  bits_mapped: boolean
  /** Whether PC control outputs can be switched from the app (gateway.control). */
  pc_control: boolean
  /** PC control outputs 1-8: the panel's own bits, which outputs set to that PC control type follow. */
  pc_outputs: Array<{
    number: number
    name: string
    /** Its PC output text (1-4), when set. */
    text?: string
    /** null if it couldn't be read. */
    on: boolean | null
    /** The outputs set to follow it. */
    outputs: number[]
  }>
  pc_error: DiagError | null
  /** Control timers 1-4: on or off now, and what each drives. Switched with pc_control too. */
  control_timers: Array<{
    number: number
    on: boolean
    /** Outputs of the Control timer type for it. */
    outputs: number[]
    /** Areas it arms or disarms (Time Arm Areas): the app won't switch those. */
    arms: number[]
    disarms: number[]
    /** Users whose codes don't work while it's on. */
    locks_out: Array<{ number: number, name: string }>
  }>
  timers_error: DiagError | null
}

/** One of the panel's own tests (GET /v1/tests). */
export interface SystemTest {
  key: 'bell' | 'strobe' | 'speaker' | 'panel_outputs' | 'digi_outputs' | 'walk'
  label: string
  help: string
  /** Heard or seen from outside (bell, strobe). */
  outside: boolean
  /** Heard (bell, speaker). */
  loud: boolean
  default_seconds: number
  max_seconds: number
  /** An output test's outputs, with what each is programmed to do. */
  outputs?: Array<{ number: number, label: string, function?: string }>
}

/**
 * A run of a test from the app. Runs from before the tests used the panel's test command alone
 * may have a method, the user whose code it was, and the keypad screens they saw.
 */
export interface TestRun {
  test: string
  label: string
  method?: string
  outputs?: number[]
  by?: string
  user?: string
  started: string
  ends?: string
  ended?: string
  running: boolean
  /** stopped, timed_out, area_set, not_started, stop_failed, interrupted */
  result?: string
  message?: string
  stopped_by?: string
  screens?: Array<{ step: string, lines: [string, string], at: string }>
}

/** GET /v1/tests. */
export interface Tests {
  /** Whether the app may run tests (gateway.tests). */
  enabled: boolean
  tests: SystemTest[]
  running: TestRun | null
  runs: TestRun[]
  soak: {
    error?: { error: string }
    /** Zones with the On test attribute. */
    zones?: Array<{ number: number, name: string, failed?: boolean }>
    /** The soak test time (system timer 18), in days. */
    days?: number
    areas?: Record<string, { on_test: boolean, test_fail: boolean, walk_test: boolean }>
    /** Recent soak test alarms and walk test starts and ends, from the archive. */
    events?: LogEntry[]
  }
}

/** GET /v1/chime. */
export interface Chime {
  /** Whether the service knows where the panel keeps chime on or off. */
  mapped: boolean
  areas: Record<string, boolean> | null
  /** Whether the app may turn it on and off (gateway.chime). */
  chime: boolean
}

export interface LogEntry {
  slot?: number
  /** Archived entries: the archive's own ID. */
  id?: number
  code: number
  name: string
  group: number
  /** What the keypad says after the event for its group ("Armed", "Alarm", "Restore"), or "". */
  group_word?: string
  parameter: number
  areas: number
  panel_time: string
  /** Archived entries: whether the panel still holds it (null until the service has read it). */
  on_panel?: boolean | null
  /**
   * True when the entry records a command the alarm service itself sent (arm, part arm, disarm,
   * omit, reset and the like). Absent from an older service, and on entries it didn't cause.
   */
  from_app?: boolean
  /** With from_app: who in the app sent the command, when the service knows. */
  app_user?: string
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
  /** It holds the codes, tags and UDL password. Missing or false on one taken before they were kept. */
  secrets?: boolean
}

/** One write to the panel, from the service's journal: the bytes before and after, as hex. */
export interface WriteEntry {
  id: number
  time: string
  resource: string
  number: number
  fields: string[]
  address: number
  old: string
  new: string
  by?: string
  /** This write put another one back. */
  undo_of?: number
  /** Writes made together (a restore's), undone together. */
  group?: string
  /** A code, tag or password: hide it until asked. Older ones kept no bytes, so can't be undone. */
  secret?: boolean
  /** How it went: "sent", or "failed" (with `error`), so never made. Missing on older entries. */
  result?: 'sent' | 'failed'
  error?: string
  /** The fields the write covers whole, decoded. */
  values?: Record<string, { old: FieldValue, new: FieldValue }>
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
  unmapped: Array<{ address: number, old: string, new: string, /** A key or PIN: hide it until asked. */ secret?: boolean }>
}

/** One item's settings a restore would put back: a PATCH's values and expect. */
export interface PlanItem {
  resource: string
  number: number
  item?: string
  /** The backup's values. */
  values: Record<string, FieldValue>
  /** The panel's, as the latest snapshot has them: the restore stops if they've changed. */
  expect: Record<string, FieldValue>
  /** What changing a risky field risks, by field. */
  risks?: Record<string, string>
}

/** A backup compared with the panel (POST backups/compare): old is the panel's, new the backup's. */
export interface BackupCompare {
  file: {
    kind: 'def' | 'tdf' | 'account' | 'snapshot'
    name?: string
    /** The model and firmware the file says it's for, when it says. */
    model?: string
    version?: string
    /** Wintex's own labels in the file: kept by Wintex, never sent to the panel. */
    records?: number
    snapshot?: number
    /** It holds the codes, tags and UDL password. */
    secrets?: boolean
  }
  /** The snapshot the panel's side comes from. */
  panel: Snapshot
  changes: SnapshotDiff['changes']
  /** How many changed memory ranges no setting covers: not put back. */
  unmapped: number
  plan: PlanItem[]
  /** Differences a restore won't put back, and why. */
  held: Array<SnapshotDiff['changes'][number] & { reason: string }>
}

/** A panel-wide condition (one of 64 system flags, named as the system output types). */
export interface SystemFlag {
  flag: number
  name: string
  /** fault: something's wrong; attention: needs someone (service due); status: nothing to do. */
  kind: 'fault' | 'attention' | 'status'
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
  /** Connect's area flags, raw (hex): the keypad sounder takes chime from them. */
  area_flags?: string
  /** Connect's system flags, raw (8 bytes in hex). */
  system_flags: string | null
  /** The system flags that are set, decoded; null when they couldn't be read (or an older service). */
  system?: SystemFlag[] | null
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
    /** Readings sent independently of activity, including while the panel link is down. */
    | ({ type: 'status' } & Pick<StateSnapshot, 'link' | 'areas' | 'conditions'>)
    | { type: 'area', area: number, state: string }
    | { type: 'user', user: number, name: string | null, method: string }
    | ({ type: 'log' } & LogEntry)
    | ({ type: 'power', mains: boolean | null } & Power)
    | { type: 'output', location: number, name: string, state: number }
    /** The service read a resource's settings again: `items` changed (often none), or it couldn't (`error`). */
    | { type: 'config', resource: string, items?: number[], read_at?: string, error?: string }
    /** Too many wrong codes, from the app or Home Assistant: codes are locked out until `until`. */
    | { type: 'security', what: 'code_lockout', source: 'app' | 'home_assistant', lockouts: number, seconds: number, until: string }

/** The events the Overview lists as they happen: every kind but `config`, which is for settings pages. */
export type LiveEvent = Exclude<PanelEvent, { type: 'config' | 'status' }>

/** What the keypad shows: two lines of 16 characters. */
export interface Screen {
  lines: [string, string]
  /** The 32 bytes in hex, for characters the text can't show. */
  raw: string
  source: 'connect' | 'udl'
  at: string
  /** The keypad's lights, when the service has read them lately (an older service never sends them). */
  leds?: KeypadLEDs
}

/** The keypad's lights, as the panel sends them to its keypads (texecom-service display.LEDs). */
export interface KeypadLEDs {
  raw: number
  mains_off: boolean
  armed: boolean
  /** Flashes (on and off between reads) while an area can only be force set. */
  ready: boolean
  /** Reset required, or flashing for service due, confirm devices or a failed soak test. */
  attention: boolean
  omitted: boolean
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
  /** The error's code: "udl_busy" while the panel ignores UDL logins (after a keypress). */
  code?: string
}

/** How an area is armed: full, or one of the three part arms. */
export type ArmMode = 'full' | 'part1' | 'part2' | 'part3'

/** A zone that's open (or in tamper) when an area is about to be armed. */
export interface OpenZone {
  zone: number
  name: string
  condition: string
}

/** POST /v1/areas/{n}/arm. */
export interface ArmResult {
  ok: boolean
  area: number
  mode: ArmMode
  /** The area's exit delay, when it could be read. */
  exit_seconds: number | null
  /** Entry/exit and access zones open as it started: fine if that's the way out. */
  open_exit_route: OpenZone[] | null
  /** Open Force omit zones: the panel omits them if they're still open when the exit time ends. */
  force_omit?: OpenZone[] | null
}

/** An entry from the service's log archive, as the diagnostics give them. */
export type ArchivedEntry = LogEntry & { id: number, source: string }

/** An error the diagnostics carry when the panel's settings couldn't be read. */
export interface DiagError {
  error: string
  code?: string
}

/** GET /v1/diagnostics/devices. */
/** A wired keypad's or expander's live status (the keypad's View RKP / View Exp. Status). */
export interface DeviceStatus {
  slot: number
  network: number
  device: number
  fitted: boolean
  present: boolean
  /** Recorded by Confirm Devices: the panel expects it. */
  confirmed: boolean
  /** Confirmed but not present: the panel's "LOST" fault. */
  missing: boolean
  tamper: boolean
  errors: number
  /** Keypads: the keypad's output. */
  output?: boolean
  /** Expanders: the outputs that are on, supply volts (absent when not reported), aux input, PSU. */
  outputs?: number[] | null
  volts?: number
  aux_input_low?: boolean
  psu?: { volts: number, current_ma: number, flags: string }
}

export interface DeviceDiagnostics {
  power: (Power & { mains: boolean | null, read_at: string, raw: string }) | null
  keypads: Array<{
    number: number
    name: string
    areas: number[]
    volume: number
    options: number[]
    /** Whether the app can show this keypad's screen. */
    screen: boolean
    /** Named in the service's config, or its screen is known: it's fitted. */
    known: boolean
    status: DeviceStatus | null
  }>
  expanders: Array<{ number: number, name: string, areas: number[], aux_input: number, volume: number, status: DeviceStatus | null }>
  /** Whether live per-device status could be read. */
  status_mapped: boolean
  status_error: DiagError | null
  /** Every keypad and expander slot that's fitted, present or confirmed. */
  network: DeviceStatus[]
  config_error: DiagError | null
  /** Recent device tampers and trouble from the archive. */
  events: ArchivedEntry[] | null
  archive: boolean
  conditions: StateSnapshot['conditions']
}

/** One zone in GET /v1/diagnostics/zones. */
export interface ZoneDiagnostics extends Partial<ZoneState> {
  zone: number
  name: string
  type: number
  type_name: string
  areas: number
  wireless: boolean | null
  activations: number | null
  last_active: string | null
  last_tamper: string | null
  last_alarm: ArchivedEntry | null
}

export interface ZonesDiagnostics {
  /** When the service started counting activations. */
  since: string | null
  /** Whether the counts survive a restart (data_dir). */
  persisted: boolean
  counting: boolean
  archive: boolean
  zones: ZoneDiagnostics[]
  config_error: DiagError | null
}

/** GET /v1/diagnostics/wireless. */
/** A Ricochet device's live state, from the records the keypad's Ricochet diagnostics read. */
export interface RicochetStatus {
  type: number
  type_name: string
  /** Texecom's name for the exact model, or "". This and the other optional ones: missing from an older service. */
  model?: string
  alarm: boolean
  tamper: boolean
  /** The device reports a fault in itself. */
  fault?: boolean
  /** The status flag the keypad shows for a low battery (probably: decoded from the firmware). */
  low_battery: boolean
  flags: number
  /** How the device says it's running; "" if it hasn't said, or its model doesn't. Missing from an older service, as are the next two. */
  mode?: '' | 'asleep' | 'awake' | 'auto'
  walk_test?: boolean
  /** The panel has asked it to change mode, and it hasn't confirmed that yet. */
  updating?: boolean
  /** Seconds since the device last sent anything (to 15 s); null if not since the panel started. */
  last_message_seconds: number | null
  /** The panel stopped counting: over an hour since its last message. */
  over_an_hour: boolean
  /** Each hop's signal in percent, the last into the receiver. */
  signal: number[] | null
  repeaters: number | null
  /** The zones of the devices that relayed its last message, in order. */
  via?: number[] | null
  /** The zones of the other devices in range, which could relay for it; null if not reported yet. */
  in_range?: number[] | null
  /** What the device can detect, as of its last message; several for a multi-sensor device. */
  sensors?: Array<{ label: string, active: boolean }> | null
  /** What this model can report about its own state, tamper aside: "battery", "fault", "dirty"… */
  conditions?: Array<{ key: string, label: string, active: boolean }>
}

/** A Ricochet receiver: one of the panel's expanders, with the wireless zones it looks after. */
export interface WirelessReceiver {
  name: string
  expander: number
  first_zone: number
  last_zone: number
  /** Its firmware, or "" until it has told the panel. */
  version: string
  network: number
  frequency_mhz: number | null
  tamper: boolean
  jamming: boolean
  /** Another receiver on the panel has the same network number. */
  network_clash: boolean
}

/** GET /v1/diagnostics/wireless/history. */
export interface WirelessHistory {
  /** Whether the service keeps them (it has somewhere to). */
  kept: boolean
  /** Oldest first. A device that hadn't reported within the hour isn't in a sample. */
  samples: { at: string, zones: Record<string, { signal?: number, temperature_c?: number }> }[]
}

export interface WirelessDiagnostics {
  devices: Array<{ number: number, device_id: string, raw: string | null, raw_address?: number, signal: null, battery: null }>
  zones: Array<{
    zone: number
    name: string
    device_mode: number | null
    type_name: string
    condition: ZoneState['condition'] | null
    last_active: string | null
    activations: number | null
    /** The weakest hop's signal in percent, as the keypad's Ricochet diagnostics show it. */
    signal: number | null
    /** Live radio state from the panel's memory; null if it couldn't be read. */
    radio: RicochetStatus | null
    supervision_fault: boolean
    low_battery: boolean
    last_supervision: ArchivedEntry | null
    last_low_battery: ArchivedEntry | null
    /** From the receiver's report, probably (not confirmed). Missing from an older service. */
    temperature_c?: number | null
  }>
  /** Missing from an older service. */
  receivers?: WirelessReceiver[]
  /** When the service started counting activations. Missing from an older service. */
  since?: string | null
  /** Whether signal levels have been mapped yet. */
  signal_mapped: boolean
  /** Why the live radio state couldn't be read, if it couldn't. */
  live_error: DiagError | null
  archive: boolean
  jamming: boolean | null
  jamming_events: ArchivedEntry[] | null
  config_error: DiagError | null
}
