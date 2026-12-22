import type { DeviceDiagnostics, DeviceStatus, OutputLocation, Outputs, RicochetStatus, WirelessDiagnostics, WirelessReceiver, ZoneDiagnostics } from './types'
import { areaList } from './format'

// A present device may be awaiting Confirm Devices. A confirmed one
// stays on the list even when the panel reports it as lost.
export function networkDeviceInUse(status: Pick<DeviceStatus, 'fitted' | 'present' | 'confirmed'> | null, known: boolean) {
  return status
    ? status.fitted || status.present || status.confirmed
    : known
}

// Settings are a snapshot. An unavailable read must never make a device
// appear to have been removed. Keep a keypad's configured name in that case.
export function deviceReading(kind: 'keypads' | 'expanders', number: number, data: DeviceDiagnostics | undefined, unavailable: boolean) {
  const device = data?.[kind].find(d => d.number === number)
  const name = kind === 'keypads'
    ? device?.name.trim()
    : undefined
  const status = data?.status_mapped && !data.status_error && !unavailable
    ? device?.status
    : null
  const badges = deviceBadges(status)
  return {
    name,
    badges,
    search: [
      name,
      ...badges.map(b => b.label),
    ].filter(Boolean).join(' '),
  }
}

export function deviceBadges(status?: Pick<DeviceStatus, 'fitted' | 'present' | 'confirmed' | 'missing' | 'tamper'> | null) {
  const badges: { label: string, color: 'success' | 'warning' | 'error' | 'neutral' }[] = []
  if (!status) {
    badges.push({ label: 'Unknown', color: 'neutral' })
  }
  else {
    if (status.missing)
      badges.push({ label: 'Lost', color: 'error' })
    else if (!networkDeviceInUse(status, false) && !status.tamper)
      badges.push({ label: 'Not fitted', color: 'neutral' })
    else if (!status.present)
      badges.push({ label: 'Not present', color: 'warning' })
    else if (!status.confirmed)
      badges.push({ label: 'Unconfirmed', color: 'warning' })
    else if (!status.tamper)
      badges.push({ label: 'Present', color: 'success' })
    if (status.tamper)
      badges.push({ label: 'Tamper', color: 'error' })
  }
  return badges
}

// A dashboard warning on the keypad's 0–100 scale. A weak link or slow
// check-in is worth a look even without a panel supervision fault.
export const WEAK_SIGNAL = 30

/** Minutes without a message before a device counts as quiet: they check in every 15 or so (INS176, Ricochet device mode), and the panel's countdown for Texecom's Ricochet Monitor runs out at 20. */
export const QUIET_MINUTES = 20

type Reading = Pick<WirelessDiagnostics['zones'][number], 'low_battery' | 'signal' | 'supervision_fault'> & {
  radio: Pick<RicochetStatus, 'low_battery' | 'tamper' | 'fault' | 'over_an_hour' | 'conditions'> & Partial<Pick<RicochetStatus, 'last_message_seconds' | 'in_range' | 'via'>> | null
}

/** hasNeighbours: the receiver has other devices, so having none in range says something about this one. */
export function wirelessWarnings(zone: Reading, hasNeighbours = false) {
  const flags = {
    supervision: zone.supervision_fault,
    battery: zone.low_battery || !!zone.radio?.low_battery,
    tamper: !!zone.radio?.tamper,
    fault: !!zone.radio?.fault,
    weak: zone.signal !== null && zone.signal < WEAK_SIGNAL,
    late: !!zone.radio && (zone.radio.over_an_hour || (zone.radio.last_message_seconds ?? 0) > QUIET_MINUTES * 60),
    alone: hasNeighbours && backupRoutes(zone.radio)?.length === 0,
  }
  // What only some models report: a dirty smoke head, a masked detector, which battery is low.
  const others = (zone.radio?.conditions ?? []).filter(c => c.active && c.key !== 'battery' && c.key !== 'fault')
  return {
    ...flags,
    others,
    needsAttention: !!others.length || Object.values(flags).some(Boolean),
  }
}

export type WirelessWarnings = ReturnType<typeof wirelessWarnings>

// What to do about each thing only some models report, by the service's key.
const CONDITION_ADVICE: Record<string, string> = {
  power: 'The module has lost its power supply, or the supply has a fault.',
  dirty: 'The detector needs cleaning. Until then it may give false alarms, or miss smoke.',
  masked: 'Something is covering the detector. Clear whatever is in front of it.',
  disqualified: 'Fog, rain or snow has made the beam too weak to trust. If it stays like this in clear weather, clean the lenses and check that both ends line up.',
  sensor_battery: 'Replace the battery in the sensor.',
  module_battery: 'Replace the battery in the radio module.',
  low_fluid: 'The fog unit needs a refill before it can be relied on.',
}

/** What's wrong with a wireless device, worst first: a badge for each, and what to do about it. */
export function wirelessProblems(warnings: WirelessWarnings) {
  return [
    warnings.tamper && {
      label: 'Tamper',
      color: 'error' as const,
      advice: 'Its cover is open, or it has come away from the wall. Close it and check it’s fixed firmly.',
    },
    warnings.supervision && {
      label: 'Supervision fault',
      color: 'error' as const,
      advice: 'It has missed its check-ins, so the panel can’t rely on it. Check its battery, then whether something new is blocking its signal.',
    },
    warnings.fault && {
      label: 'Device fault',
      color: 'error' as const,
      advice: 'It has found something wrong with itself. If this won’t clear, it needs relearning or replacing.',
    },
    ...warnings.others.map(c => ({
      label: c.label,
      color: c.key === 'power'
        ? 'error' as const
        : 'warning' as const,
      advice: CONDITION_ADVICE[c.key] ?? '',
    })),
    // Unless it said which battery.
    warnings.battery && !warnings.others.some(c => c.key.endsWith('_battery')) && {
      label: 'Low battery',
      color: 'warning' as const,
      advice: 'Replace its battery soon. Opening the cover can set off a tamper alarm.',
    },
    warnings.weak && {
      label: 'Weak signal',
      color: 'warning' as const,
      advice: `Part of its route to the receiver is below ${WEAK_SIGNAL}%. Moving it, or adding a wireless device between them, can help.`,
    },
    warnings.late && {
      label: 'Not heard from',
      color: 'warning' as const,
      advice: `It hasn’t sent anything for over ${QUIET_MINUTES} minutes, and devices usually check in every 15. Give it another 15. If it stays quiet, check its battery and whether something new is blocking its signal: the panel will report a supervision fault in time.`,
    },
    warnings.alone && {
      label: 'No backup route',
      color: 'warning' as const,
      advice: 'If its route to the receiver is blocked, no other wireless device is in range to pass its messages on. Adding one between them can help.',
    },
  ].filter(p => !!p)
}

/** What a device is in the middle of. Nothing's wrong, so it doesn't ask for attention. */
export function wirelessNotes(radio: Pick<RicochetStatus, 'walk_test' | 'updating'> | null) {
  return [
    radio?.walk_test && {
      label: 'Walk test',
      icon: 'i-lucide-footprints',
      advice: 'It’s in walk test, so it reports everything it detects. It goes back to normal when the test ends.',
    },
    radio?.updating && {
      label: 'Updating',
      icon: 'i-lucide-hourglass',
      advice: 'The panel has asked it to change mode and it hasn’t confirmed yet. That’s normal for a while after a settings change, or after arming or disarming.',
    },
  ].filter(n => !!n)
}

const DEVICE_MODES = { asleep: 'Asleep', awake: 'Awake', auto: 'Auto' }

/** How a device says it's running, or null if it hasn't said. */
export function reportedMode(radio: Pick<RicochetStatus, 'mode'> | null) {
  return radio?.mode
    ? DEVICE_MODES[radio.mode]
    : null
}

/** The battery and fault rows for a device: those its model can report, or the usual two if the service doesn't say. */
export function deviceConditions(radio: Pick<RicochetStatus, 'conditions' | 'low_battery' | 'fault'>, warnings: WirelessWarnings) {
  const conditions = radio.conditions ?? [
    { key: 'battery', label: 'Low battery', active: radio.low_battery },
    ...(typeof radio.fault === 'boolean'
      ? [
          { key: 'fault', label: 'Device fault', active: radio.fault },
        ]
      : []),
  ]
  const batteries: Record<string, string> = {
    battery: 'Battery',
    sensor_battery: 'Sensor battery',
    module_battery: 'Radio module battery',
  }
  return conditions.map((c) => {
    if (c.key in batteries) {
      // The panel's log can say the battery is low when the device's last message didn't.
      const low = c.active || (c.key === 'battery' && warnings.battery)
      return {
        key: c.key,
        name: batteries[c.key]!,
        value: low ? 'Low' : 'OK',
        color: low ? 'warning' as const : 'success' as const,
      }
    }
    const error = c.key === 'fault' || c.key === 'power'
    return {
      key: c.key,
      name: c.label,
      value: c.active ? 'Yes' : 'No',
      color: !c.active
        ? 'success' as const
        : error
          ? 'error' as const
          : 'warning' as const,
    }
  }).sort((a, b) => Number(!(a.key in batteries)) - Number(!(b.key in batteries)))
}

// By the panel's device types (the wireless settings' "Type" options).
const DEVICE_ICONS: Record<number, string> = {
  1: 'i-lucide-person-walking', // PIR
  2: 'i-lucide-door-closed', // contact
  3: 'i-lucide-vibrate', // shock, glass break
  4: 'i-lucide-alarm-smoke', // smoke, heat, gas
  5: 'i-lucide-bell', // sounder
  6: 'i-lucide-hand', // panic button
  7: 'i-lucide-cable', // input
  9: 'i-lucide-person-walking', // external PIR
  10: 'i-lucide-scan-line', // beam
  13: 'i-lucide-cable', // input and output
}

/** An icon for what a wireless device is. Anything with a door contact is a door, open or closed as its zone is now. */
export function deviceIcon(radio: Pick<RicochetStatus, 'type' | 'sensors'> | null, open = false) {
  const contact = radio?.type === 2 || radio?.sensors?.some(s => /contact/i.test(s.label))
  if (contact)
    return open ? 'i-lucide-door-open' : 'i-lucide-door-closed'
  return DEVICE_ICONS[radio?.type ?? 0] ?? 'i-lucide-radio'
}

/** Which of a multi-sensor device's sensors are detecting; nothing for a device with one, whose zone says it. */
export function activeSensors(radio: Pick<RicochetStatus, 'sensors'> | null) {
  const sensors = radio?.sensors ?? []
  return sensors.length > 1
    ? sensors.filter(s => s.active).map(s => s.label)
    : []
}

interface DeviceHealth { reported: boolean, problems: { color: string }[] }

/**
 * When sorting by health, faults outrank any number of warnings.
 * Missing readings come between warnings and a confirmed OK.
 */
export function compareWirelessHealth(a: DeviceHealth, b: DeviceHealth) {
  const faults = (d: DeviceHealth) => d.problems.filter(p => p.color === 'error').length
  return faults(a) - faults(b) || a.problems.length - b.problems.length || Number(b.reported) - Number(a.reported)
}

type MessageTime = Pick<RicochetStatus, 'over_an_hour' | 'last_message_seconds'>

/**
 * Both the one-hour limit and no message since power-up have a null age.
 * Only the first represents an actual report from the device.
 */
export function hasWirelessReport(radio: MessageTime | null) {
  return !!radio && (radio.over_an_hour || radio.last_message_seconds !== null)
}

/**
 * The table and the diagnostics summary use the same ordering for a panel
 * that has heard nothing since start-up or stopped counting at an hour.
 */
export function messageAge(radio: MessageTime) {
  return radio.over_an_hour
    ? 3600
    : radio.last_message_seconds ?? Infinity
}

type SummaryRow = Pick<WirelessDiagnostics['zones'][number], 'zone' | 'name' | 'signal' | 'radio'> & { warnings: WirelessWarnings }

/** All the wireless devices at a glance: a count for each check, the weakest signal and the one quiet for longest. */
export function wirelessSummary(rows: SummaryRow[], stale = false) {
  const withRadio = rows.filter(z => z.radio)
  const reported = withRadio.filter(z => hasWirelessReport(z.radio))
  const check = (name: string, bad: (w: WirelessWarnings) => boolean, badly: string, color: 'error' | 'warning') => {
    const count = rows.filter(z => bad(z.warnings)).length
    if (count)
      return { name, value: `${count} ${badly}`, color }
    if (!reported.length)
      return { name, value: 'Unknown', color: 'neutral' as const }
    if (reported.length < rows.length)
      return { name, value: `${reported.length} of ${rows.length} OK`, color: 'neutral' as const }
    return stale
      ? { name, value: 'OK at last read', color: 'neutral' as const }
      : { name, value: 'All OK', color: 'success' as const }
  }
  const quietFor = (z: SummaryRow) => messageAge(z.radio!)
  return {
    checks: [
      check('Batteries', w => w.battery || w.others.some(c => c.key.endsWith('_battery')), 'low', 'warning'),
      check('Supervision', w => w.supervision, 'in fault', 'error'),
      check('Tampers', w => w.tamper, 'open', 'error'),
    ],
    weakest: rows.filter(z => z.signal !== null).sort((a, b) => a.signal! - b.signal!)[0] ?? null,
    quietest: withRadio.sort((a, b) => quietFor(a) === quietFor(b)
      ? 0
      : quietFor(b) - quietFor(a))[0] ?? null,
  }
}

/** An unsuccessful read is different from a successful read that found no wireless zones. */
export function wirelessReadNotice(data: Pick<WirelessDiagnostics, 'config_error' | 'live_error' | 'signal_mapped' | 'zones'> | null, error: { message: string } | null) {
  if (error) {
    return {
      title: data ? 'Showing the last wireless readings' : 'Wireless readings unavailable',
      description: error.message,
      icon: 'i-lucide-circle-x',
      color: data ? 'warning' as const : 'error' as const,
    }
  }
  const problem = data?.live_error ?? data?.config_error
  if (problem) {
    const busy = problem.code === 'udl_busy'
    return {
      title: data?.zones.length ? 'Some wireless readings are unavailable' : 'Wireless readings unavailable',
      description: busy
        ? 'The panel is busy. Try reading again in a minute.'
        : problem.error,
      icon: busy ? 'i-lucide-hourglass' : 'i-lucide-triangle-alert',
      color: 'warning' as const,
    }
  }
  if (data?.zones.length && !data.signal_mapped && !data.zones.some(z => z.radio)) {
    return {
      title: 'Live radio readings unavailable',
      description: 'The alarm service can’t read signal levels or routes on this panel.',
      icon: 'i-lucide-unplug',
      color: 'neutral' as const,
    }
  }
  return null
}

// The panel-wide flag is inferred from the last archived event. Only
// the individual receivers report whether they detect jamming.
export function radioJamming(data: Pick<WirelessDiagnostics, 'receivers' | 'jamming'> | null) {
  if (data?.receivers?.some(r => r.jamming)) {
    return {
      label: 'Radio jamming',
      description: 'A receiver reported interference that could block messages from its devices.',
      color: 'error' as const,
    }
  }
  if (data?.jamming) {
    return {
      label: 'Radio jamming · no restore logged',
      description: 'The event log shows a radio jamming event with no later restore. Check the receiver status.',
      color: 'warning' as const,
    }
  }
  return null
}

export function receiverProblems(r: WirelessReceiver) {
  return [
    r.tamper && { label: 'Tamper', color: 'error' as const },
    r.jamming && { label: 'Radio jamming', color: 'error' as const },
    r.network_clash && { label: 'Network number clash', color: 'warning' as const },
  ].filter(p => !!p)
}

/** A wireless device's number: device 1 is zone 9, as the panel's first eight zones are wired. */
export const wirelessDevice = (zone: number) => zone - 8

/** Search device identity and the warnings and notes actually shown in the table. */
export function matchesWireless(row: {
  zone: number
  name: string
  type_name: string
  device: { device_id: string } | null
  radio: { type_name?: string | null, model?: string | null } | null
  problems: { label: string }[]
  notes?: { label: string }[]
}, search: string, type?: string) {
  const q = search.trim().toLowerCase()
  if (!q)
    return true
  const zone = /^(?:zone\s*|z|#)?(\d{1,3})$/.exec(q)
  if (zone)
    return row.zone === Number(zone[1])
  const device = /^device\s*(\d+)$/.exec(q)
  if (device)
    return wirelessDevice(row.zone) === Number(device[1])
  const text = [
    row.name,
    row.type_name,
    type || row.radio?.type_name,
    row.radio?.model,
    row.device?.device_id,
    ...row.problems.map(p => p.label),
    ...(row.notes ?? []).map(n => n.label),
  ].join(' ').toLowerCase()
  return q.split(/\s+/).every(word => text.includes(word))
}

export function lastMessage(radio: MessageTime | null, stale = false) {
  if (!radio)
    return '—'
  const when = stale ? 'before last read' : 'ago'
  if (radio.over_an_hour)
    return `Over an hour ${when}`
  if (radio.last_message_seconds === null)
    return 'Not since the panel started'
  const m = Math.round(radio.last_message_seconds / 60)
  return m < 1
    ? `Under a minute ${when}`
    : `${m} min ${when}`
}

/** Each hop of a device's last message: where it goes (with its icon, if asked for) and its signal, the last into the receiver. */
export function signalPath(radio: Pick<RicochetStatus, 'signal' | 'via'> | null, zoneName: (zone: number) => string, zoneIcon?: (zone: number) => string) {
  const levels = radio?.signal ?? []
  return levels.map((level, i) => {
    if (i === levels.length - 1)
      return { to: 'The receiver', level, icon: 'i-lucide-radio-tower' }
    const zone = radio?.via?.[i]
    return {
      to: zone
        ? zoneName(zone)
        : `Repeater ${i + 1}`,
      level,
      icon: zone && zoneIcon
        ? zoneIcon(zone)
        : 'i-lucide-repeat-2',
    }
  })
}

/** The other devices in range that could relay for this one, bar any that do now; null if not reported. */
export function backupRoutes(radio: Pick<RicochetStatus, 'in_range' | 'via'> | null) {
  return radio?.in_range?.filter(zone => !radio.via?.includes(zone)) ?? null
}

/** How well covered a device is if its route is blocked; null if not reported. */
export function backupRating(radio: Parameters<typeof backupRoutes>[0]) {
  const count = backupRoutes(radio)?.length
  if (count === undefined)
    return null
  if (!count)
    return { count, label: 'None', color: 'warning' as const }
  return count === 1
    ? { count, label: 'Fair', color: 'neutral' as const }
    : { count, label: 'Good', color: 'success' as const }
}

/** Zone numbers are exact. Other words can span a name, zone type and current state. */
export function matchesActivity(zone: Pick<ZoneDiagnostics, 'zone' | 'name' | 'type_name' | 'wireless'>, status: string, search: string) {
  const q = search.toLowerCase().trim()
  if (!q)
    return true
  const n = /^(?:zone\s*(?:#\s*)?|z|#)?(\d{1,3})$/.exec(q)
  if (n)
    return zone.zone === Number(n[1])
  const text = [
    zone.name,
    zone.type_name,
    zone.wireless ? 'wireless' : '',
    status,
  ].join(' ').toLowerCase()
  return q.split(/\s+/).every(word => text.includes(word))
}

/** A diagnostic read can race a streamed update. Retain the latest report for each bank. */
export function latestOutputs(readings: OutputLocation[], live: OutputLocation[]) {
  const locations = new Map<number, OutputLocation>()
  for (const reading of [
    ...readings,
    ...live,
  ]) {
    const current = locations.get(reading.location)
    if (!current || Date.parse(reading.at) >= Date.parse(current.at))
      locations.set(reading.location, reading)
  }
  return locations
}

export function timerActions(timer: Outputs['control_timers'][number], outputName: (n: number) => string, partial: boolean) {
  const actions: string[] = []
  if (timer.outputs.length)
    actions.push(`Drives ${timer.outputs.map(outputName).join(', ')}`)
  if (timer.arms.length)
    actions.push(`Arms ${areaList(timer.arms)}`)
  if (timer.disarms.length)
    actions.push(`Disarms ${areaList(timer.disarms)}`)
  if (timer.locks_out.length)
    actions.push(`Locks out ${timer.locks_out.map(u => u.name || `user ${u.number}`).join(', ')} while on`)
  if (!actions.length)
    return partial ? 'Assignments unavailable' : 'No assignments'
  return actions.join(' · ')
}
