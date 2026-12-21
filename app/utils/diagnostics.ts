import type { RicochetStatus, WirelessDiagnostics } from './types'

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
