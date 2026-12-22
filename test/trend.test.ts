import { describe, expect, it } from 'vitest'
import { alarmEntities, powerMeasurements } from '~/utils/homeAssistant'
import { nearest, powerPoints, runs, thin, timeMarks, trendMarks, valueMarks, valueRange, WIRELESS_GAP, wirelessPoints } from '~/utils/trend'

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

  it('anchors a week and a month to both edges on a phone', () => {
    const from = new Date(2026, 10, 22, 14).getTime()
    for (const days of [7, 30]) {
      const to = from + days * 24 * HOUR
      const marks = trendMarks(from, to, 208)
      expect(marks).toHaveLength(3)
      expect(marks[0]!.at).toBe(from)
      expect(marks.at(-1)!.at).toBe(to)
      expect(new Set(marks.map(m => m.label)).size).toBe(3)
    }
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

describe('wireless history', () => {
  function samples(values: (number | undefined)[]) {
    return {
      from: 0,
      to: values.length * HOUR,
      samples: values.map((v, i) => ({
        t: i * HOUR,
        zones: {
          9: { signal: v, temperature_c: i - 3 },
        },
      })),
    }
  }

  it('keeps the latest sample and the time it was recorded, even at a year scale', () => {
    const data = samples(Array.from({ length: 365 * 24 }).fill(80))
    data.samples.at(-2)!.zones[9].signal = 1
    data.samples.at(-1)!.zones[9].signal = 56
    const points = wirelessPoints(data, 9, 'signal', 80)
    expect(points.length).toBeLessThanOrEqual(81)
    expect(points.at(-1)).toEqual({ t: data.to - HOUR, v: 56 })
    expect(points.at(-2)).toMatchObject({ high: 80, low: 1 })
    expect(runs(points, WIRELESS_GAP)).toHaveLength(1)
  })

  it('keeps gaps in one reading without hiding other readings, including zero', () => {
    const data = samples([10, 0, undefined, 30, 40, 31])
    const signal = wirelessPoints(data, 9, 'signal', 1)
    expect(signal[0]).toMatchObject({ v: 5, low: 0, start: 0, end: HOUR })
    expect(runs(signal, WIRELESS_GAP).map(r => r.map(p => p.v))).toEqual([
      [5],
      [35, 31],
    ])
    const temperatures = wirelessPoints(data, 9, 'temperature_c', 20)
    expect(temperatures.map(p => p.v)).toEqual([-3, -2, -1, 0, 1, 2])
    expect(runs(temperatures, WIRELESS_GAP)).toHaveLength(1)
    expect(wirelessPoints(data, 10, 'signal', 2)).toEqual([])
  })

  it('doesn’t average across a break in recording even within one time slice', () => {
    const data = samples([9, 10, 11, 12, 13])
    for (const s of data.samples.slice(2))
      s.t += 20 * HOUR
    data.to += 20 * HOUR
    const points = wirelessPoints(data, 9, 'signal', 1)
    expect(runs(points, WIRELESS_GAP).map(r => r.map(p => p.v))).toEqual([
      [9.5],
      [11.5, 13],
    ])
  })

  it('ignores invalid and out-of-range samples', () => {
    const data = samples([0, 1, 2, 3, 4, 5])
    data.samples[2]!.t = Number.NaN
    data.from = HOUR
    data.to = 4 * HOUR
    expect(wirelessPoints(data, 9, 'signal', 10).map(p => p.v)).toEqual([1, 3, 4])
  })
})

describe('power sensors', () => {
  it('offers only measurements there are enabled MQTT entities for', () => {
    const entry = {
      platform: 'mqtt',
      entity_id: 'sensor.renamed',
      unique_id: 'texecom_battery_current_ma',
      disabled_by: null,
    }
    const sensors = alarmEntities([
      entry,
      { ...entry, unique_id: 'texecom_panel_current_ma', disabled_by: 'user' },
      { ...entry, unique_id: 'texecom_panel_voltage', platform: 'template' },
      { ...entry, unique_id: 'another_battery_voltage' },
    ])
    const available = powerMeasurements(sensors)
    expect(available).toHaveLength(1)
    expect(available[0]).toMatchObject({
      value: 'current',
      unit: 'mA',
      digits: 0,
      channels: [
        { key: 'battery_current_ma', id: 'sensor.renamed', tone: 2 },
      ],
    })
  })

  it('keeps voltage first and each pair in the same order as the live readings', () => {
    const sensors = {
      battery_current_ma: 'sensor.charging',
      panel_current_ma: 'sensor.load',
      battery_voltage: 'sensor.battery',
      panel_voltage: 'sensor.supply',
    }
    expect(powerMeasurements(sensors).map(m => [
      m.unit,
      ...m.channels.map(c => c.id),
    ])).toEqual([
      ['V', 'sensor.supply', 'sensor.battery'],
      ['mA', 'sensor.load', 'sensor.charging'],
    ])
  })

  it('keeps voltage-only installations working and offers no ranges without sensors', () => {
    expect(powerMeasurements({ panel_voltage: 'sensor.main' })).toMatchObject([
      { value: 'voltage', unit: 'V', digits: 2 },
    ])
    expect(powerMeasurements({ zone_001: 'binary_sensor.hall' })).toEqual([])
    expect(powerMeasurements()).toEqual([])
  })
})

describe('power statistics', () => {
  it('draws overlapping intervals inside the chart and drops missing means and future data', () => {
    const points = powerPoints([
      {
        start: 300,
        end: 400,
        mean: 13,
        min: 11,
        max: 14,
      },
      { start: 400, end: 500, mean: 15 },
      { start: 200, end: 300, mean: null },
      { start: 100, end: 200, mean: 12 },
      { start: 0, end: 100, mean: 12.5 },
    ], 150, 350)
    expect(points.map(p => p.t)).toEqual([175, 325])
    expect(points[1]).toMatchObject({ low: 11, high: 14, v: 13, end: 350 })
    expect(runs(points, 50)).toHaveLength(2)
    expect(nearest(points, 325, 0)?.v).toBe(13)
    expect(nearest(points, 330, 0)).toBeNull()
  })

  it('joins consecutive daily intervals across clock changes', () => {
    const series = powerPoints([
      { start: 0, end: 24 * HOUR, mean: 13 },
      { start: 24 * HOUR, end: 49 * HOUR, mean: 12 },
    ], 0, 49 * HOUR)
    expect(runs(series, 12 * HOUR)).toHaveLength(1)
  })
})
