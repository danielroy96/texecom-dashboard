import type { ArmMode, Item, Values } from './types'

// Which zones each kind of arming watches, from each zone's type and attributes as the panel's
// help describes them. Zones that watch day and night do so however the area is armed.

/** entry: watched, starting the entry delay; alarm: watched, alarming at once; out: left out; always: day and night. */
export type Coverage = 'entry' | 'alarm' | 'out' | 'always' | 'omitted'

export const ARM_MODES: ArmMode[] = ['full', 'part1', 'part2', 'part3']

const ENTRY = [1, 2]
const GUARD = 3
const GUARD_ACCESS = 4
const CUSTOM = 19
const ALWAYS = new Set([5, 6, 7, 8, 9, 10, 11, 12, 13, 20, 21])
const PART_OMIT: Partial<Record<ArmMode, number>> = { part1: 3, part2: 4, part3: 5 }
const ENTRY_2_ATTRIBUTE = 7
const GUARD_ATTRIBUTE = 8
const MONITOR_24_HR = 6

/** A zone's coverage when armed this way; null for one that isn't a detector (unused, a key switch). */
export function coverage(values: Values, mode: ArmMode): Coverage | null {
  const type = Number(values.type)
  if (ALWAYS.has(type) || (type === CUSTOM && Array.isArray(values.custom_attributes) && values.custom_attributes.includes(MONITOR_24_HR)))
    return 'always'
  if (![...ENTRY, GUARD, GUARD_ACCESS, CUSTOM].includes(type))
    return null
  const attributes = Array.isArray(values.attributes_1)
    ? values.attributes_1
    : []
  const part = mode !== 'full'
  if (part && attributes.includes(PART_OMIT[mode]!))
    return 'out'
  if (ENTRY.includes(type)) {
    return part && attributes.includes(GUARD_ATTRIBUTE)
      ? 'alarm'
      : 'entry'
  }
  return part && (type === GUARD_ACCESS || attributes.includes(ENTRY_2_ATTRIBUTE))
    ? 'entry'
    : 'alarm'
}

export interface CoverageRow {
  zone: number
  name: string
  modes: Record<ArmMode, Coverage>
}

/** The zones in an area with what each kind of arming does about them, by number. */
export function coverageRows(zones: Item[], area: number, omitted?: ReadonlySet<number>): CoverageRow[] {
  return zones.flatMap(({ number, values }) => {
    if (!Array.isArray(values.areas) || !values.areas.includes(area) || coverage(values, 'full') === null)
      return []
    return [
      {
        zone: number,
        name: String(values.name ?? '').trim() || `Zone ${number}`,
        modes: Object.fromEntries(ARM_MODES.map(mode => [
          mode,
          omitted?.has(number)
            ? 'omitted'
            : coverage(values, mode),
        ])) as Record<ArmMode, Coverage>,
      },
    ]
  })
}

export function watched(c: Coverage) {
  return c !== 'out' && c !== 'omitted'
}

/** The part arms' names: the panel's own text with the number, else just the number. */
export function partArmNames(messages: Values | undefined): Record<ArmMode, string> {
  const names: Record<ArmMode, string> = {
    full: 'Full arm',
    part1: 'Part arm 1',
    part2: 'Part arm 2',
    part3: 'Part arm 3',
  }
  for (const n of [1, 2, 3] as const) {
    const text = String(messages?.[`part_arm_${n}`] ?? '').trim()
    if (text)
      names[`part${n}`] = `${text} (part arm ${n})`
  }
  return names
}
