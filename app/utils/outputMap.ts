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
  timer?: number
  area?: number
  user?: number
}
export interface MapLink {
  from: string
  to: string
  on: boolean | null
}
export interface OutputMap {
  triggers: MapNode[]
  targets: MapNode[]
  links: MapLink[]
}

type Row = Pick<Outputs['outputs'][number], 'number' | 'name' | 'function' | 'group' | 'on'> & { location?: number | null }
const AREA_GROUP = 2
function letters(areas: number[]) {
  return `${areas.length === 1
    ? 'Area'
    : 'Areas'} ${areas.map(areaLetter).join(', ')}`
}

/**
 * Only merge area triggers when their area assignments are known and agree.
 * A timer's current state doesn't say whether an arm or disarm action succeeded.
 */
export function outputMap(rows: Row[], timers: Outputs['control_timers'], settings: Item[]): OutputMap {
  const triggers = new Map<string, MapNode>()
  const targets: MapNode[] = []
  const links: MapLink[] = []
  const timerOf = new Map(timers.flatMap(t => t.outputs.map(o => [o, t] as const)))
  const areasOf = new Map(settings.map(i => [
    i.number,
    Array.isArray(i.values.areas)
      ? [...i.values.areas].sort((a, b) => a - b)
      : undefined,
  ]))

  const timerNode = (t: Outputs['control_timers'][number]) => {
    const key = `timer:${t.number}`
    if (!triggers.has(key)) {
      triggers.set(key, {
        key,
        label: `Control timer ${t.number}`,
        detail: 'Schedule',
        timer: t.number,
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
      label: row.name || `Output ${row.number}`,
      detail: row.location === null
        ? 'Not mapped'
        : 'Not reported',
      on: row.on,
      output: row.number,
    })
    const timer = timerOf.get(row.number)
    if (timer) {
      links.push({
        from: timerNode(timer),
        to,
        on: row.on,
      })
      continue
    }
    const [kind, ...rest] = row.function.split(': ')
    const areas = row.group === AREA_GROUP
      ? areasOf.get(row.number)
      : []
    const detail = row.group === AREA_GROUP
      ? !areas
          ? 'Areas unavailable'
          : areas.length
            ? letters(areas)
            : 'No areas assigned'
      : rest.length ? kind! : ''
    const label = rest.join(': ') || kind!
    const key = `${row.group}:${label}:${areas
      ? areas.join()
      : `unknown-${row.number}`}`
    const known = triggers.get(key)
    if (known) {
      known.on = known.on || row.on || (known.on === null || row.on === null
        ? null
        : false)
    }
    else {
      triggers.set(key, { key, label, detail, on: row.on })
    }
    links.push({ from: key, to, on: row.on })
  }

  for (const t of timers) {
    const actions = [
      ...t.arms.map(a => ({ key: `arm:${a}`, area: a, label: `Arms Area ${areaLetter(a)}` })),
      ...t.disarms.map(a => ({ key: `disarm:${a}`, area: a, label: `Disarms Area ${areaLetter(a)}` })),
      ...t.locks_out.map(u => ({ key: `lock:${u.number}`, user: u.number, label: `Locks out ${u.name || `user ${u.number}`}` })),
    ]
    for (const action of actions) {
      if (!targets.some(n => n.key === action.key)) {
        targets.push({
          ...action,
          detail: 'user' in action
            ? `User ${action.user}`
            : '',
          on: null,
        })
      }
      links.push({
        from: timerNode(t),
        to: action.key,
        on: null,
      })
    }
  }

  // Preserve the first occurrence of each trigger in output order.
  return {
    triggers: [
      ...triggers.values(),
    ],
    targets,
    links,
  }
}

/** Keep each matching destination beside its trigger. A shared action can belong to several timers. */
export function outputBranches(map: OutputMap, search = '') {
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const destinations = new Map(map.targets.map(n => [n.key, n]))
  const rows = new Map<string, MapNode[]>()
  for (const link of map.links) {
    const target = destinations.get(link.to)
    if (!target)
      continue
    const targets = rows.get(link.from) ?? []
    targets.push(target)
    rows.set(link.from, targets)
  }
  return map.triggers.flatMap((trigger) => {
    const targets = (rows.get(trigger.key) ?? []).filter((target) => {
      const detail = target.output && target.on !== null
        ? ''
        : target.detail
      const text = [
        trigger.label,
        trigger.detail,
        target.label,
        detail,
        target.output
          ? `#${target.output}`
          : '',
      ].join(' ').toLowerCase()
      return terms.every(term => text.includes(term))
    })
    return targets.length
      ? [
          { trigger, targets },
        ]
      : []
  })
}
