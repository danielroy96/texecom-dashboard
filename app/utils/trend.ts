// The sums behind TrendChart: scales, marks on the axes, and lines that break where there was
// nothing to read.

export interface TrendPoint {
  /** When (ms). */
  t: number
  v: number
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
    const step = [1, 2, 3, 6].find(n => span / (30.4 * DAY * n) <= most) ?? 12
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
    const step = [1, 2, 3, 7, 14, 28].find(n => span / (DAY * n) <= most) ?? 60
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

/** The points as runs with no gap longer than `gap` ms: a line shouldn't cross time with no readings. */
export function runs(points: TrendPoint[], gap: number): TrendPoint[][] {
  const out: TrendPoint[][] = []
  for (const p of points) {
    const last = out.at(-1)?.at(-1)
    if (last && p.t - last.t <= gap)
      out.at(-1)!.push(p)
    else
      out.push([p])
  }
  return out
}

/** The point nearest a time, if one is within `reach` ms. */
export function nearest(points: TrendPoint[], t: number, reach = Infinity): TrendPoint | null {
  let best: TrendPoint | null = null
  for (const p of points) {
    if (Math.abs(p.t - t) <= Math.min(reach, best
      ? Math.abs(best.t - t)
      : Infinity)) {
      best = p
    }
  }
  return best
}

/**
 * Fewer points for a small chart: more than `most` are averaged into that many equal slices of the
 * time, each keeping its lowest and highest so a short dip still shows.
 */
export function thin(points: TrendPoint[], from: number, to: number, most: number): TrendPoint[] {
  if (points.length <= most)
    return points
  const slices = new Map<number, TrendPoint[]>()
  for (const p of points) {
    const slice = Math.min(most - 1, Math.floor((p.t - from) / (to - from) * most))
    slices.set(slice, [
      ...slices.get(slice) ?? [],
      p,
    ])
  }
  return [...slices].sort(([a], [b]) => a - b).map(([, inside]) => ({
    t: inside.reduce((sum, p) => sum + p.t, 0) / inside.length,
    v: inside.reduce((sum, p) => sum + p.v, 0) / inside.length,
    low: Math.min(...inside.map(p => p.low ?? p.v)),
    high: Math.max(...inside.map(p => p.high ?? p.v)),
  }))
}
