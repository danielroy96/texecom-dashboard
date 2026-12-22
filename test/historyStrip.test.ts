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

  it('never draws two dots closer than a dot, however many there are', () => {
    const found = clusters(Array.from({ length: 500 }, (_, i) => at(i, i)), 0, 500, 0.04)
    expect(found.every((c, i) => !i || c.x - found[i - 1]!.x >= 0.04)).toBe(true)
    expect(found.flatMap(c => c.items)).toHaveLength(500)
  })

  it('covers everything, and at least a day', () => {
    const DAY = 86_400_000
    const now = 100 * DAY
    const all = stripSpan([
      at(1, 20 * DAY),
      at(2, 90 * DAY),
    ], now, null)
    expect(all.from).toBeLessThan(20 * DAY)
    expect(all.to).toBeGreaterThan(now)
    expect(now - stripSpan([
      at(1, now - 5),
    ], now, null).from).toBeGreaterThanOrEqual(DAY)
    expect(stripSpan([
      at(1, 0),
    ], now, 30).from).toBeCloseTo(now - 30.9 * DAY, -3)
  })
})
