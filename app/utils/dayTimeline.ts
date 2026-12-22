import type { HistoryState } from './homeAssistant'
import type { LogEntry } from './types'
import { parseDate, parseDateTime } from '@internationalized/date'

// One day drawn as a timeline: when each area was armed (from the panel's log) and when each zone
// was active (from Home Assistant). The day is the panel's own, midnight to midnight where the
// panel is, so a day the clocks change is 23 or 25 hours long.

export interface Bounds {
  from: number
  to: number
}
export interface Span extends Bounds {
  /** How many separate times are drawn together. */
  count: number
}
export type Armed = 'armed' | 'part' | 'unknown'
export interface ArmedSpan extends Bounds {
  state: Armed
}

const DISARMED = 5
const ARMED = 6
const PART_CODES = new Set([35, 38]) // Part Arm Suite, Part Armed
const REARM = 29
/** Days of log to read before the day, to know how it began. */
export const LOOK_BACK_DAYS = 7

export function dayBounds(day: string, zone: string): Bounds {
  const date = parseDate(day)
  return {
    from: date.toDate(zone).getTime(),
    to: date.add({ days: 1 }).toDate(zone).getTime(),
  }
}

/** The panel's own wall-clock time ("2026-12-03 19:35:54") as a moment (ms). */
export function panelMoment(time: string, zone: string) {
  try {
    return parseDateTime(time.replace(' ', 'T')).toDate(zone).getTime()
  }
  catch {
    // An unset panel clock can leave entries without a usable calendar date.
    return NaN
  }
}

/** Marks for the hour axis: midnight to midnight, every few hours. */
export function hourMarks(day: string, zone: string, every = 3) {
  const { to } = dayBounds(day, zone)
  const marks = []
  for (let h = 0; h < 24; h += every) {
    const label = `${String(h).padStart(2, '0')}:00`
    marks.push({
      at: panelMoment(`${day} ${label}:00`, zone),
      label,
    })
  }
  return [
    ...marks,
    { at: to, label: '24:00' },
  ]
}

type AreaState = Armed | 'disarmed'

function stateAfter(e: LogEntry, previous: AreaState): AreaState {
  if (e.group === DISARMED)
    return 'disarmed'
  return PART_CODES.has(e.code) || (e.code === REARM && previous === 'part')
    ? 'part'
    : 'armed'
}

const has = (e: LogEntry, area: number) => (e.areas & (1 << (area - 1))) !== 0

/**
 * When an area was armed in the day, from the log's entries (newest first, as the service gives
 * them, starting some days before). A complete log lets us infer the state
 * before the first change. A truncated or overwritten one cannot. Offline,
 * stop at the last time the archive can account for.
 */
export function armedSpans(entries: LogEntry[], area: number, zone: string, bounds: Bounds, now: number, current?: AreaState, history?: { partial: boolean, through?: number }): ArmedSpan[] {
  const end = Math.min(bounds.to, now)
  const through = Math.max(bounds.from, Math.min(end, history?.through ?? end))
  const changes = entries
    .filter(e => has(e, area) && (e.group === ARMED || e.group === DISARMED))
    .map(e => ({
      ...e,
      at: panelMoment(e.panel_time, zone),
    }))
    .filter(e => Number.isFinite(e.at) && e.at < end && e.at <= through)
    .reverse()
  let state: AreaState = changes.length && !history?.partial
    ? changes[0]!.group === DISARMED
      ? 'armed'
      : 'disarmed'
    : 'unknown'
  let since = bounds.from
  const spans: ArmedSpan[] = []
  const close = (at: number) => {
    const to = Math.min(at, end)
    if (state !== 'disarmed' && to > since)
      spans.push({ from: since, to, state })
    since = Math.max(since, Math.min(at, end))
  }
  for (const e of changes) {
    const next = stateAfter(e, state)
    if (next === state)
      continue
    close(e.at)
    state = next
  }
  // A live state can disprove the last stretch but cannot date the missing change.
  if (current && state !== current && now >= bounds.from && now < bounds.to)
    state = 'unknown'
  if (through < end && state !== 'unknown') {
    close(through)
    state = 'unknown'
  }
  close(end)
  return spans
}

export type MarkKind = 'alarm' | 'fault'
const MARKS: Record<number, MarkKind> = {
  1: 'alarm',
  3: 'alarm',
  11: 'alarm',
  9: 'fault',
} // log groups: alarms, tampers, faults

/** The day's alarms, tampers and faults, oldest first. */
export function dayMarks(entries: LogEntry[], zone: string, bounds: Bounds) {
  return entries
    .flatMap((entry) => {
      const kind = MARKS[entry.group]
      if (!kind)
        return []
      const at = panelMoment(entry.panel_time, zone)
      return at >= bounds.from && at < bounds.to
        ? [
            { entry, kind, at },
          ]
        : []
    })
    .reverse()
}

/** When a zone was active, and when Home Assistant didn't know. */
export function activeSpans(states: HistoryState[], bounds: Bounds, now: number): { on: Span[], unknown: Bounds[] } {
  const end = Math.min(bounds.to, now)
  const on: Span[] = []
  const unknown: Bounds[] = []
  const ordered = states.filter(s => Number.isFinite(s?.lu)).sort((a, b) => a.lu - b.lu)
  if (end <= bounds.from)
    return { on, unknown }
  if (!ordered.length || ordered[0]!.lu * 1000 > bounds.from) {
    unknown.push({
      from: bounds.from,
      to: ordered.length
        ? Math.min(ordered[0]!.lu * 1000, end)
        : end,
    })
  }
  ordered.forEach((state, i) => {
    const from = Math.max(state.lu * 1000, bounds.from)
    const to = Math.min((ordered[i + 1]?.lu ?? Infinity) * 1000, end)
    if (to <= from || from >= end)
      return
    if (state.s === 'on')
      on.push({ from, to, count: 1 })
    else if (state.s !== 'off')
      unknown.push({ from, to })
  })
  return { on, unknown }
}

/**
 * The two reads finish independently. For End, use the earlier cutoff when
 * they're less than one displayed second apart. A genuinely older source
 * mustn't hold back the newer one or have its state extended past its read.
 */
export function lastReading(panelEnd: number, zoneEnd: number) {
  return Math.abs(panelEnd - zoneEnd) < 1000
    ? Math.min(panelEnd, zoneEnd)
    : Math.max(panelEnd, zoneEnd)
}

/** Read the last recorded instant at the right edge of a half-open interval. */
export function inspectionTime(at: number, bounds: Bounds, until: number) {
  const end = Math.min(bounds.to, until)
  return at < bounds.from || at > end || end <= bounds.from
    ? null
    : Math.min(at, end - 1)
}

export function containsTime(span: Bounds, at: number) {
  return span.from <= at && at < span.to
}

/** Joins spans with less than `gap` ms between them: they'd draw on top of each other. */
export function mergeSpans(spans: Span[], gap: number): Span[] {
  const merged: Span[] = []
  for (const span of spans) {
    const last = merged.at(-1)
    if (last && span.from - last.to < gap) {
      last.to = Math.max(last.to, span.to)
      last.count += span.count
    }
    else {
      merged.push({ ...span })
    }
  }
  return merged
}
