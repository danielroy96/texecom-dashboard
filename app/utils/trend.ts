import type { Statistic } from './homeAssistant'
import type { WirelessHistory } from './types'

// The sums behind TrendChart: scales, marks on the axes, and lines that break where there was
// nothing to read.

export interface TrendPoint {
  /** When (ms). */
  t: number
  v: number
  /** The interval represented by an average. A single reading has just t. */
  start?: number
  end?: number
  /** The recorder sampled other devices but had no reading for this one. */
  breakBefore?: boolean
  /** The lowest and highest around then, when `v` is an average. */
  low?: number
  high?: number
}
export interface TrendSeries {
  key: string
  label: string
  /** Its colour, from the chart colours in main.css. */
  tone: 1 | 2 | 3 | 4
  points: TrendPoint[]
}

/** Round values covering low to high, `count` or so of them. */
export function valueMarks(low: number, high: number, count = 4): number[] {
  const span = high - low || 1
  const rough = span / count
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map(n => n * power).find(s => s >= rough)!
  const first = Math.floor(low / step)
  const last = Math.ceil(high / step)
  return Array.from({ length: Math.max(last - first, 1) + 1 }, (_, i) => Number(((first + i) * step).toPrecision(10)))
}

/** The values' lowest and highest, at least `least` apart so a steady line isn't drawn as a wild one. */
export function valueRange(series: TrendSeries[], least: number, include: number[] = []): [number, number] {
  const all = [
    ...include,
    ...series.flatMap(s => s.points.flatMap(p => [p.low ?? p.v, p.high ?? p.v])),
  ]
  if (!all.length)
    return [0, least]
  const low = all.reduce((a, b) => Math.min(a, b))
  const high = all.reduce((a, b) => Math.max(a, b))
  const short = Math.max(0, least - (high - low)) / 2
  return [low - short, high + short]
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const month = new Intl.DateTimeFormat('en-GB', { month: 'short' })
const monthYear = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' })
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

/** Marks along the time axis on round local times: hours, days or months, no more than `most`. */
export function timeMarks(from: number, to: number, most: number): { at: number, label: string }[] {
  const span = to - from
  const marks: { at: number, label: string }[] = []
  const at = new Date(from)
  if (span < 4 * HOUR) {
    const minute = 60_000
    const step = [1, 2, 5, 10, 15, 30, 60].find(n => span / (minute * n) <= most) ?? 60
    const first = Math.ceil(from / (step * minute)) * step * minute
    for (let t = first; t <= to; t += step * minute) {
      marks.push({
        at: t,
        label: clock.format(t),
      })
    }
  }
  else if (span > 2 * 365 * DAY) {
    const step = Math.max(1, Math.ceil(span / (365.25 * DAY * most)))
    at.setHours(0, 0, 0, 0)
    at.setMonth(0, 1)
    if (at.getTime() < from)
      at.setFullYear(at.getFullYear() + 1)
    for (; at.getTime() <= to; at.setFullYear(at.getFullYear() + step)) {
      marks.push({
        at: at.getTime(),
        label: String(at.getFullYear()),
      })
    }
  }
  else if (span > 120 * DAY) {
    const step = [1, 2, 3, 4, 6].find(n => span / (30.5 * DAY * n) <= most) ?? 12
    at.setHours(0, 0, 0, 0)
    at.setDate(1)
    while (at.getMonth() % step || at.getTime() < from)
      at.setMonth(at.getMonth() + 1)
    for (; at.getTime() <= to; at.setMonth(at.getMonth() + step)) {
      marks.push({
        at: at.getTime(),
        label: (span > 365 * DAY
          ? monthYear
          : month).format(at),
      })
    }
  }
  else if (span > 2.5 * DAY) {
    const step = [1, 2, 3, 5, 7, 10, 14, 28].find(n => span / (DAY * n) <= most) ?? 60
    at.setHours(24, 0, 0, 0)
    for (; at.getTime() <= to; at.setDate(at.getDate() + step)) {
      marks.push({
        at: at.getTime(),
        label: day.format(at),
      })
    }
  }
  else {
    const step = [1, 2, 3, 6, 12].find(n => span / (HOUR * n) <= most) ?? 24
    at.setMinutes(0, 0, 0)
    while (at.getHours() % step || at.getTime() < from)
      at.setHours(at.getHours() + 1)
    for (; at.getTime() <= to; at.setHours(at.getHours() + step)) {
      marks.push({
        at: at.getTime(),
        label: at.getHours()
          ? clock.format(at)
          : day.format(at),
      })
    }
  }
  return marks
}

/**
 * Anchor week and month charts at both ends. Keep whole local dates
 * readable on narrow plots, where the first and last labels face inwards.
 */
export function trendMarks(from: number, to: number, width: number) {
  const span = to - from
  const days = span / DAY
  if (days !== 7 && days !== 30)
    return timeMarks(from, to, Math.max(3, Math.floor(width / 56)))
  const intervals = Math.min(days, Math.max(1, Math.floor((width - 52) / 60)))
  const marks: { at: number, label: string }[] = []
  for (let i = 0; i <= intervals; i++) {
    const at = from + Math.round(days * i / intervals) * DAY
    const label = day.format(at)
    // A 25-hour day can contain two points exactly 24 hours apart.
    if (marks.at(-1)?.label !== label)
      marks.push({ at, label })
  }
  return marks
}

/** The points as runs with no gap longer than `gap` ms: a line shouldn't cross time with no readings. */
export function runs(points: TrendPoint[], gap: number): TrendPoint[][] {
  const out: TrendPoint[][] = []
  for (const p of points) {
    const last = out.at(-1)?.at(-1)
    if (last && !p.breakBefore && (p.start ?? p.t) - (last.end ?? last.t) <= gap)
      out.at(-1)!.push(p)
    else
      out.push([p])
  }
  return out
}

/** Nearest in chronological data, preferring the later point on a tie. */
export function nearest(points: TrendPoint[], t: number, reach = Infinity): TrendPoint | null {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid]!.t < t)
      lo = mid + 1
    else
      hi = mid
  }
  const before = points[lo - 1]
  const after = points[lo]
  const best = before && (!after || t - before.t < after.t - t)
    ? before
    : after
  return best && Math.abs(best.t - t) <= reach
    ? best
    : null
}

/**
 * Group a long run into time slices. Keep the low and high so a brief dip
 * survives averaging. Never put readings from either side of a gap together.
 */
export function thin(points: TrendPoint[], from: number, to: number, most: number, gap = Infinity): TrendPoint[] {
  if (points.length <= most)
    return points
  const slice = (t: number) => Math.min(most - 1, Math.floor((t - from) / (to - from) * most))
  const out: TrendPoint[] = []
  for (let i = 0; i < points.length;) {
    const first = points[i]!
    const bucket = slice(first.t)
    let low = first.low ?? first.v
    let high = first.high ?? first.v
    let sum = first.v
    let j = i + 1
    while (j < points.length) {
      const p = points[j]!
      if (p.breakBefore || p.t - points[j - 1]!.t > gap || slice(p.t) !== bucket)
        break
      low = Math.min(low, p.low ?? p.v)
      high = Math.max(high, p.high ?? p.v)
      sum += p.v
      j++
    }
    const last = points[j - 1]!
    out.push(first === last
      ? first
      : {
          ...first,
          start: first.t,
          end: last.t,
          t: (first.t + last.t) / 2,
          v: sum / (j - i),
          low,
          high,
        })
    i = j
  }
  return out
}

export type WirelessKind = 'signal' | 'temperature_c'
export interface TrendSample { t: number, zones: WirelessHistory['samples'][number]['zones'] }
// Samples are hourly with the dashboard open and up to six hours apart otherwise.
export const WIRELESS_GAP = 13 * HOUR

/** Keep the newest reading separate so “Latest” always matches the archive. */
export function wirelessPoints(data: { samples: TrendSample[], from: number, to: number }, zone: number, kind: WirelessKind, most: number): TrendPoint[] {
  const points: TrendPoint[] = []
  let missing = false
  for (const { zones, t } of data.samples) {
    const v = zones?.[zone]?.[kind]
    if (!Number.isFinite(t) || t < data.from || t > data.to)
      continue
    if (v === undefined || !Number.isFinite(v)) {
      missing = true
      continue
    }
    const p: TrendPoint = { t, v }
    if (missing)
      p.breakBefore = true
    points.push(p)
    missing = false
  }
  if (points.length <= most)
    return points
  const latest = points.pop()!
  return [
    ...thin(points, data.from, data.to, most, WIRELESS_GAP),
    latest,
  ]
}

/** Keep partially overlapping Home Assistant intervals inside the plot. */
export function voltagePoints(stats: Statistic[], from: number, to: number): TrendPoint[] {
  const points: TrendPoint[] = []
  for (const { start, end, mean, min, max } of stats) {
    if (mean == null || !Number.isFinite(mean) || !(start < end && start < to && end > from))
      continue
    points.push({
      t: (Math.max(from, start) + Math.min(to, end)) / 2,
      start,
      end: Math.min(end, to),
      v: mean,
      low: min ?? undefined,
      high: max ?? undefined,
    })
  }
  return points.sort((a, b) => a.t - b.t)
}
