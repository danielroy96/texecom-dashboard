import { describe, expect, it } from 'vitest'
import { nearest, runs, thin, timeMarks, valueMarks, valueRange } from '~/utils/trend'

const HOUR = 3_600_000

describe('the scales', () => {
  it('marks round values that cover the readings', () => {
    expect(valueMarks(12.1, 13.7)).toEqual([12, 12.5, 13, 13.5, 14])
    expect(valueMarks(31, 88)).toEqual([20, 40, 60, 80, 100])
    expect(valueMarks(5, 5).length).toBeGreaterThan(1)
  })

  it('gives a steady reading room, so noise isn’t drawn as a swing', () => {
    const series = [
      {
        key: 'a',
        label: '',
        tone: 1 as const,
        points: [
          { t: 0, v: 13.5, low: 13.4, high: 13.6 },
        ],
      },
    ]
    expect(valueRange(series, 1).map(v => Number(v.toFixed(3)))).toEqual([13, 14])
    expect(valueRange(series, 0.1, [10])[0]).toBe(10)
    expect(valueRange([], 1)).toEqual([0, 1])
  })

  it('marks round times, as many as fit', () => {
    const from = new Date(2026, 11, 3, 10, 20).getTime()
    expect(timeMarks(from, from + HOUR, 4).map(m => m.label)).toEqual(['10:30', '10:45', '11:00', '11:15'])
    expect(timeMarks(from, from + 440 * 24 * HOUR, 4)[0]!.label).toBe('Jan 2027')
    expect(timeMarks(from, from + 5 * 365 * 24 * HOUR, 3).map(m => m.label)).toEqual(['2027', '2029', '2031'])
    const day = timeMarks(from, from + 24 * HOUR, 5)
    expect(day.map(m => m.label)).toEqual(['12:00', '18:00', '4 Dec', '06:00'])
    for (const [hours, most] of [
      [24, 8],
      [168, 7],
      [720, 6],
      [8760, 12],
      [8760, 3],
    ] as const) {
      const marks = timeMarks(from, from + hours * HOUR, most)
      expect(marks.length).toBeGreaterThan(1)
      expect(marks.length).toBeLessThanOrEqual(most + 1)
      expect(marks.every(m => m.at >= from && m.at <= from + hours * HOUR)).toBe(true)
    }
  })
})

describe('the lines', () => {
  const p = (t: number) => ({ t, v: 1 })
  it('break where there were no readings', () => {
    expect(runs([
      p(0),
      p(1),
      p(5),
      p(6),
    ], 2).map(r => r.map(x => x.t))).toEqual([
      [0, 1],
      [5, 6],
    ])
    expect(runs([], 2)).toEqual([])
  })

  it('keep short dips when there are too many points to draw', () => {
    const points = Array.from({ length: 1000 }, (_, t) => ({
      t,
      v: t === 505
        ? 10
        : 80,
    }))
    const few = thin(points, 0, 1000, 100)
    expect(few).toHaveLength(100)
    expect(few[50]).toMatchObject({ low: 10, high: 80 })
    expect(few[50]!.v).toBeCloseTo(73)
    expect(thin(points.slice(0, 5), 0, 1000, 100)).toEqual(points.slice(0, 5))
  })

  it('read the nearest point within reach', () => {
    expect(nearest([
      p(0),
      p(10),
    ], 6)?.t).toBe(10)
    expect(nearest([
      p(0),
      p(10),
    ], 5, 2)).toBeNull()
  })
})
