// Moments along a strip of time, with those too close to tell apart gathered into one dot.

export interface Moment {
  id: number
  at: number
}
export interface Cluster<T extends Moment> {
  /** Where its dot goes, 0 to 1. */
  x: number
  items: T[]
}

/**
 * Dots for the moments between two times, on a strip where one dot takes `size` of the width
 * (0 to 1). A dot starts a new one only once it's clear of the last, so they never overlap.
 */
export function clusters<T extends Moment>(moments: T[], from: number, to: number, size: number): Cluster<T>[] {
  const out: Cluster<T>[] = []
  const inside = moments.filter(m => m.at >= from && m.at <= to).sort((a, b) => a.at - b.at || a.id - b.id)
  for (const m of inside) {
    const x = (m.at - from) / (to - from || 1)
    const last = out.at(-1)
    if (last && x - last.x < size) {
      last.items.push(m)
    }
    else {
      out.push({
        x,
        items: [m],
      })
    }
  }
  return out
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Leave room for the markers in CSS. Padding the time range would include older changes. */
export function stripSpan(moments: Moment[], now: number, days: number | null) {
  if (days)
    return { from: now - days * DAY, to: now }
  const times = moments.map(m => m.at).filter(Number.isFinite)
  const to = times.reduce((last, at) => Math.max(last, at), now)
  return {
    from: times.reduce((first, at) => Math.min(first, at), to - HOUR),
    to,
  }
}
