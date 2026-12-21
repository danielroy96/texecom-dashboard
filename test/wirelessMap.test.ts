import { describe, expect, it } from 'vitest'
import { wirelessMap } from '~/utils/wirelessMap'

describe('the signal map', () => {
  it('puts devices the receiver hears around it, and relayed ones beyond their repeater', () => {
    const map = wirelessMap([
      { zone: 9, via: null },
      { zone: 10, via: null },
      { zone: 12, via: 10 },
    ])
    expect([...map].map(([zone, p]) => [zone, p.depth])).toEqual([
      [9, 1],
      [10, 1],
      [12, 2],
    ])
    const out = (zone: number) => Math.hypot(map.get(zone)!.x - 50, map.get(zone)!.y - 50)
    expect(out(12)).toBeGreaterThan(out(10))
    expect(out(9)).toBeCloseTo(out(10))
    // On the same line out from the receiver.
    const angle = (zone: number) => Math.atan2(map.get(zone)!.y - 50, map.get(zone)!.x - 50)
    expect(angle(12)).toBeCloseTo(angle(10))
  })

  it('keeps every device on the map and apart, however long the chain', () => {
    const devices = Array.from({ length: 32 }, (_, i) => ({
      zone: 9 + i,
      via: i % 5
        ? 8 + i
        : null,
    }))
    const points = [
      ...wirelessMap(devices).values(),
    ]
    expect(points).toHaveLength(32)
    expect(points.every(p => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100)).toBe(true)
    expect(new Set(points.map(p => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`)).size).toBe(32)
  })

  it('copes with devices that relay for each other, and a repeater it does not know', () => {
    const map = wirelessMap([
      { zone: 9, via: 10 },
      { zone: 10, via: 9 },
      { zone: 11, via: 40 },
      { zone: 12, via: 12 },
    ])
    expect(map.size).toBe(4)
    expect([map.get(9)!.depth, map.get(10)!.depth].sort()).toEqual([1, 2])
    expect(map.get(11)!.depth).toBe(1)
    expect(map.get(12)!.depth).toBe(1)
  })

  it('has nothing to place without devices', () => {
    expect(wirelessMap([]).size).toBe(0)
  })
})
