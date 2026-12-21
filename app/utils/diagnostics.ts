import type { OutputLocation, Outputs, RicochetStatus, WirelessDiagnostics } from './types'
import { areaList } from './format'

// A dashboard warning on the keypad's 0–100 scale. A weak link or slow
// check-in is worth a look even without a panel supervision fault.
export const WEAK_SIGNAL = 30

type Reading = Pick<WirelessDiagnostics['zones'][number], 'low_battery' | 'signal' | 'supervision_fault'> & {
  radio: Pick<RicochetStatus, 'low_battery' | 'tamper' | 'over_an_hour'> | null
}

export function wirelessWarnings(zone: Reading) {
  const flags = {
    supervision: zone.supervision_fault,
    battery: zone.low_battery || !!zone.radio?.low_battery,
    tamper: !!zone.radio?.tamper,
    weak: zone.signal !== null && zone.signal < WEAK_SIGNAL,
    late: !!zone.radio?.over_an_hour,
  }
  return {
    ...flags,
    needsAttention: Object.values(flags).some(Boolean),
  }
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
