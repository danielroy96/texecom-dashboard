import { describe, expect, it } from 'vitest'
import { plottedHops, wirelessMap, wirelessPlot } from '~/utils/wirelessMap'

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

describe('drawing wireless routes', () => {
  const { points } = wirelessPlot([
    { zone: 10, via: null },
    { zone: 12, via: 10 },
  ], 260)

  it('distinguishes the first hop from the full route and keeps a zero reading', () => {
    const hops = plottedHops(points, 12, {
      signal: [77, 100],
      via: [10],
    })
    expect(hops).toMatchObject([
      {
        from: points.get(12),
        to: points.get(10),
        level: 77,
        first: true,
      },
      {
        from: points.get(10),
        to: points.get(null),
        level: 100,
        first: false,
      },
    ])
    expect(plottedHops(points, 10, {
      signal: [0],
    })).toMatchObject([
      {
        from: points.get(10),
        to: points.get(null),
        level: 0,
        first: true,
      },
    ])
  })

  it('never draws a direct connection in place of an unknown relay', () => {
    expect(plottedHops(points, 12, null)).toEqual([])
    expect(plottedHops(points, 12, {
      signal: [60, 77],
    })).toEqual([])
    expect(plottedHops(points, 12, {
      signal: [60, 77],
      via: [13],
    })).toEqual([])
    expect(plottedHops(points, 12, {
      signal: [60, 77, 83],
      via: [10, 13],
    })).toMatchObject([
      {
        from: points.get(12),
        to: points.get(10),
        level: 60,
      },
    ])
  })

  it.each([256, 320, 392, 530, 768, 1100])('keeps each button and its caption inside a %ipx map and clear of other devices', (width) => {
    for (let n = 1; n <= 32; n++) {
      for (const mode of ['direct', 'single relay', 'chains']) {
        const devices = Array.from({ length: n }, (_, i) => ({
          zone: 9 + i,
          via: mode === 'direct' || !i
            ? null
            : mode === 'single relay'
              ? 9
              : i % 4
                ? i + 8
                : null,
        }))
        const plot = wirelessPlot(devices, width)
        const all = Array.from(plot.points.values())
        expect(all).toHaveLength(n + 1)
        const half = Math.max(24, plot.labelWidth / 2)
        expect(all.every(({ x, y }, i) => x >= half && x <= width - half && y >= 24 && y <= plot.height - 36
          && all.slice(i + 1).every(p => Math.abs(x - p.x) >= 2 * half || Math.abs(y - p.y) >= 62)), `${n} devices, ${mode}`).toBe(true)
      }
    }
  })
})
