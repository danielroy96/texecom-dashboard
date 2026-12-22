import type { Item, Outputs } from './types'
import { areaLetter } from './format'

// What makes each output switch, as two columns to draw lines between: triggers on the left,
// what they switch on the right.

export interface MapNode {
  key: string
  label: string
  /** What kind of trigger ("System", "Area A"), or what kind of output. */
  detail: string
  /** On now; null when that isn't known. */
  on: boolean | null
  /** The output's number, for a link to its settings. */
  output?: number
}
export interface MapLink {
  from: string
  to: string
  on: boolean
}
export interface OutputMap {
  triggers: MapNode[]
  targets: MapNode[]
  links: MapLink[]
}

type Row = Pick<Outputs['outputs'][number], 'number' | 'name' | 'function' | 'group' | 'on'>
const AREA_GROUP = 2
function letters(areas: number[]) {
  return `${areas.length === 1
    ? 'Area'
    : 'Areas'} ${areas.map(areaLetter).join(', ')}`
}

/**
 * The outputs in use with what drives them, and the control timers with what else they do.
 * Outputs with the same trigger share it: an area type counts as the same only for the same areas.
 * `settings` are the outputs' own, for those areas; without them the areas are left out.
 */
export function outputMap(rows: Row[], timers: Outputs['control_timers'], settings: Item[]): OutputMap {
  const triggers = new Map<string, MapNode>()
  const targets: MapNode[] = []
  const links: MapLink[] = []
  const timerOf = new Map(timers.flatMap(t => t.outputs.map(o => [o, t] as const)))
  const areasOf = new Map(settings.map(i => [
    i.number,
    Array.isArray(i.values.areas)
      ? i.values.areas as number[]
      : [],
  ]))

  const timerNode = (t: Outputs['control_timers'][number]) => {
    const key = `timer:${t.number}`
    if (!triggers.has(key)) {
      triggers.set(key, {
        key,
        label: `Control timer ${t.number}`,
        detail: 'Schedule',
        on: t.on,
      })
    }
    return key
  }

  for (const row of [...rows].sort((a, b) => a.number - b.number)) {
    if (!row.group || !row.function)
      continue
    const to = `output:${row.number}`
    targets.push({
      key: to,
      label: row.name,
      detail: '',
      on: row.on,
      output: row.number,
    })
    const timer = timerOf.get(row.number)
    if (timer) {
      links.push({
        from: timerNode(timer),
        to,
        on: !!row.on,
      })
      continue
    }
    const [kind, ...rest] = row.function.split(': ')
    const areas = row.group === AREA_GROUP
      ? areasOf.get(row.number) ?? []
      : []
    const detail = areas.length
      ? letters(areas)
      : kind!
    const label = rest.join(': ') || kind!
    const key = `${kind}:${label}:${areas.join()}`
    const known = triggers.get(key)
    if (known)
      known.on ||= row.on
    else
      triggers.set(key, { key, label, detail, on: row.on })
    links.push({ from: key, to, on: !!row.on })
  }

  for (const t of timers) {
    const actions = [
      ...t.arms.map(a => ({ key: `arm:${a}`, label: `Arms Area ${areaLetter(a)}` })),
      ...t.disarms.map(a => ({ key: `disarm:${a}`, label: `Disarms Area ${areaLetter(a)}` })),
      ...t.locks_out.map(u => ({ key: `lock:${u.number}`, label: `Locks out ${u.name || `user ${u.number}`}` })),
    ]
    for (const action of actions) {
      if (!targets.some(n => n.key === action.key))
        targets.push({ ...action, detail: '', on: null })
      links.push({
        from: timerNode(t),
        to: action.key,
        on: t.on,
      })
    }
  }

  // Each trigger beside the middle of what it switches, so fewer lines cross.
  const place = new Map(targets.map((n, i) => [n.key, i]))
  const middle = (key: string) => {
    const at = links.filter(l => l.from === key).map(l => place.get(l.to)!)
    return at.reduce((a, b) => a + b, 0) / at.length
  }
  return {
    triggers: [
      ...triggers.values(),
    ].sort((a, b) => middle(a.key) - middle(b.key)),
    targets,
    links,
  }
}
