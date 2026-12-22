import { describe, expect, it } from 'vitest'
import { clusters, stripSpan } from '~/utils/historyStrip'

const at = (id: number, t: number) => ({ id, at: t })

describe('the history strip', () => {
  it('gathers moments too close to tell apart, and leaves out those off the strip', () => {
    const found = clusters([
      at(4, 90),
      at(1, 10),
      at(2, 12),
      at(3, 50),
      at(9, 200),
    ], 0, 100, 0.05)
    expect(found.map(c => c.items.map(i => i.id))).toEqual([
      [1, 2],
      [3],
      [4],
    ])
    expect(found.map(c => c.x)).toEqual([0.1, 0.5, 0.9])
  })

  it('uses the record number to order writes made in the same second', () => {
    expect(clusters([
      at(32, 2),
      at(31, 2),
    ], 0, 10, 0.1)[0]!.items.map(m => m.id)).toEqual([31, 32])
  })

  it('never draws two dots closer than a dot, however many there are', () => {
    const found = clusters(Array.from({ length: 500 }, (_, i) => at(i, i)), 0, 500, 0.04)
    expect(found.every((c, i) => !i || c.x - found[i - 1]!.x >= 0.04)).toBe(true)
    expect(found.flatMap(c => c.items)).toHaveLength(500)
  })

  it('shows recent changes in detail and ignores invalid dates', () => {
    const now = Date.UTC(2026, 5, 5)
    const s = stripSpan([
      at(1, NaN),
      at(2, now - 3),
    ], now, null)
    expect(s).toEqual({ from: now - 3_600_000, to: now })
    expect(clusters([
      at(1, NaN),
      at(2, now),
    ], s.from, s.to, 0.1)).toMatchObject([
      { x: 1 },
    ])
  })

  it('covers everything, and restricts a selected period to its exact limits', () => {
    const DAY = 86_400_000
    const now = 100 * DAY
    const all = stripSpan([
      at(1, 20 * DAY),
      at(2, 90 * DAY),
    ], now, null)
    expect(all.from).toBe(20 * DAY)
    expect(all.to).toBe(now)
    expect(now - stripSpan([
      at(1, now - 5),
    ], now, null).from).toBeGreaterThanOrEqual(3_600_000)
    expect(stripSpan([
      at(1, 0),
    ], now, 30).from).toBe(now - 30 * DAY)
    const seven = stripSpan([], now, 7)
    expect(clusters([
      at(1, now - 7 * DAY - 1),
      at(2, now - 7 * DAY),
      at(3, now),
      at(4, now + 1),
    ], seven.from, seven.to, 0.1).flatMap(c => c.items.map(i => i.id))).toEqual([2, 3])
  })
})
