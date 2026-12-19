import type { AreaState, FieldValue, ZoneState } from './types'

export function walkExclusion(z: Pick<ZoneState, 'areas' | 'type'>, areas: Record<string, AreaState>, types: number[]) {
  if (!types.includes(z.type))
    return 'Excluded from passive checks'
  if (!Number.isSafeInteger(z.areas) || z.areas <= 0)
    return 'Area assignment unknown'
  for (let mask = z.areas, n = 1; mask; mask = Math.floor(mask / 2), n++) {
    if (mask % 2 && areas[n]?.state !== 'disarmed')
      return 'Every assigned area must be confirmed disarmed'
  }
  return ''
}

export function toggleFlag(value: FieldValue | undefined, flag: number, on: boolean) {
  const flags = new Set(Array.isArray(value)
    ? value
    : [])
  if (on)
    flags.add(flag)
  else flags.delete(flag)
  return [...flags].sort((a, b) => a - b)
}
