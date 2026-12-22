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
  const out: (Cluster<T> & { first: number })[] = []
  const inside = moments.filter(m => m.at >= from && m.at <= to).sort((a, b) => a.at - b.at)
  for (const m of inside) {
    const x = (m.at - from) / (to - from || 1)
    const last = out.at(-1)
    if (last && x - last.first < size) {
      last.items.push(m)
    }
    else {
      out.push({
        x,
        first: x,
        items: [m],
      })
    }
  }
  return out.map(({ x, items }) => ({ x, items }))
}

const DAY = 24 * 3_600_000
/** From the first moment to now, with a little room, and at least a day. */
export function stripSpan(moments: Moment[], now: number, days: number | null) {
  const first = moments.reduce((a, m) => Math.min(a, m.at), now)
  const from = days === null
    ? first
    : now - days * DAY
  const span = Math.max(DAY, now - from)
  return { from: now - span * 1.03, to: now + span * 0.02 }
}
