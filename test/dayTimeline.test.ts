import type { LogEntry } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { activeSpans, armedSpans, containsTime, dayBounds, dayMarks, hourMarks, inspectionTime, lastReading, mergeSpans, panelMoment } from '~/utils/dayTimeline'
import { alarmEntities, zoneEntity } from '~/utils/homeAssistant'

const LONDON = 'Europe/London'
const DAY = '2026-12-03'
const bounds = dayBounds(DAY, LONDON)
const at = (time: string, day = DAY) => panelMoment(`${day} ${time}`, LONDON)
function event(time: string, code: number, group: number, areas = 1, day = DAY): LogEntry {
  return ({
    code,
    group,
    areas,
    parameter: 1,
    name: '',
    panel_time: `${day} ${time}`,
  }) as LogEntry
}

describe('the panel’s day', () => {
  it('is as long as the clocks make it', () => {
    const hours = (day: string) => {
      const b = dayBounds(day, LONDON)
      return (b.to - b.from) / 3_600_000
    }
    expect(hours(DAY)).toBe(24)
    expect(hours('2026-03-29')).toBe(23)
    expect(hours('2026-10-25')).toBe(25)
  })

  it('marks the hours, ending at midnight', () => {
    const marks = hourMarks(DAY, LONDON)
    expect(marks.map(m => m.label)).toEqual([
      '00:00',
      '03:00',
      '06:00',
      '09:00',
      '12:00',
      '15:00',
      '18:00',
      '21:00',
      '24:00',
    ])
    expect(marks.at(-1)!.at).toBe(bounds.to)
  })
})

describe('when an area was armed', () => {
  const late = bounds.to + 1
  it('follows arms and disarms, from the night before', () => {
    const log = [ // newest first
      event('22:30:00', 38, 6),
      event('17:00:00', 37, 5),
      event('09:00:00', 37, 6),
      event('07:00:00', 38, 5),
      event('23:00:00', 38, 6, 1, '2026-12-02'),
    ]
    expect(armedSpans(log, 1, LONDON, bounds, late)).toEqual([
      {
        from: bounds.from,
        to: at('07:00:00'),
        state: 'part',
      },
      {
        from: at('09:00:00'),
        to: at('17:00:00'),
        state: 'armed',
      },
      {
        from: at('22:30:00'),
        to: bounds.to,
        state: 'part',
      },
    ])
  })

  it('takes a first disarm to mean it was armed before, and a first arm that it wasn’t', () => {
    expect(armedSpans([
      event('07:00:00', 37, 5),
    ], 1, LONDON, bounds, late)).toEqual([
      {
        from: bounds.from,
        to: at('07:00:00'),
        state: 'armed',
      },
    ])
    expect(armedSpans([
      event('07:00:00', 37, 6),
    ], 1, LONDON, bounds, late)).toEqual([
      {
        from: at('07:00:00'),
        to: bounds.to,
        state: 'armed',
      },
    ])
  })

  it('does not project the current state onto a whole day with no matching log', () => {
    const unknown = [
      { from: bounds.from, to: bounds.to, state: 'unknown' },
    ]
    expect(armedSpans([], 1, LONDON, bounds, late)).toEqual(unknown)
    expect(armedSpans([], 1, LONDON, bounds, late, 'disarmed')).toEqual(unknown)
    expect(armedSpans([
      event('09:00:00', 37, 6, 2),
    ], 1, LONDON, bounds, late, 'part')).toEqual(unknown)
  })

  it('does not infer an earlier area state from a partial log', () => {
    for (const [code, group] of [
      [42, 5],
      [37, 6],
    ] as const) {
      const changes = [
        event('09:00:00', code, group),
      ]
      const spans = armedSpans(changes, 1, LONDON, bounds, late, undefined, { partial: true })
      expect(spans[0]).toEqual({
        from: bounds.from,
        to: at('09:00:00'),
        state: 'unknown',
      })
      expect(spans.length).toBe(group === 5
        ? 1
        : 2)
    }
  })

  it('retains a known overnight part arm when there are older unread pages', () => {
    const log = [
      event('20:00:00', 38, 6, 1, '2026-12-02'),
    ]
    expect(armedSpans(log, 1, LONDON, bounds, late, undefined, { partial: true })).toEqual([
      { ...bounds, state: 'part' },
    ])
  })

  it('does not extend a last known area state past the offline archive', () => {
    const history = {
      partial: false,
      through: at('10:00:00'),
    }
    const log = [
      event('09:00:00', 38, 6),
    ]
    expect(armedSpans(log, 1, LONDON, bounds, late, undefined, history)).toEqual([
      {
        from: at('09:00:00'),
        to: history.through,
        state: 'part',
      },
      { from: history.through, to: bounds.to, state: 'unknown' },
    ])
    expect(armedSpans([], 1, LONDON, bounds, late, undefined, history)).toEqual([
      { ...bounds, state: 'unknown' },
    ])
  })

  it('marks a missing transition as unknown only on the current day', () => {
    const log = [
      event('09:00:00', 37, 6),
    ]
    expect(armedSpans(log, 1, LONDON, bounds, at('12:00:00'), 'disarmed')).toEqual([
      {
        from: at('09:00:00'),
        to: at('12:00:00'),
        state: 'unknown',
      },
    ])
    expect(armedSpans(log, 1, LONDON, bounds, late, 'disarmed')).toEqual([
      {
        from: at('09:00:00'),
        to: bounds.to,
        state: 'armed',
      },
    ])
  })

  it('stops at the present', () => {
    expect(armedSpans([
      event('09:00:00', 37, 6),
    ], 1, LONDON, bounds, at('12:00:00'))).toEqual([
      {
        from: at('09:00:00'),
        to: at('12:00:00'),
        state: 'armed',
      },
    ])
  })

  it('keeps a part arm through a re-arm', () => {
    expect(armedSpans([
      event('10:00:00', 29, 6),
      event('09:00:00', 38, 6),
    ], 1, LONDON, bounds, late)).toEqual([
      {
        from: at('09:00:00'),
        to: bounds.to,
        state: 'part',
      },
    ])
  })
})

it('ignores invalid and future log entries without inventing a previous state', () => {
  const invalid = event('00:00:00', 37, 5, 1, '2026-00-00')
  expect(armedSpans([
    event('23:00:00', 37, 5),
    invalid,
  ], 1, LONDON, bounds, at('06:00:00'))).toEqual([
    {
      from: bounds.from,
      to: at('06:00:00'),
      state: 'unknown',
    },
  ])
  expect(dayMarks([
    { ...invalid, group: 1 },
  ], LONDON, bounds)).toEqual([])
})

it('lands on a shared reading when the two requests finish milliseconds apart in either order', () => {
  const noon = at('12:00:00')
  for (const delta of [-999, -25, 0, 7, 220, 999]) {
    const end = lastReading(noon, noon + delta)
    expect(end).toBe(Math.min(noon, noon + delta))
    expect(inspectionTime(end, bounds, noon)).not.toBeNull()
    expect(inspectionTime(end, bounds, noon + delta)).not.toBeNull()
  }
})

it('keeps a new reading accessible when the other source is older', () => {
  const noon = at('12:00:00')
  for (const older of [
    noon - 1000,
    at('11:45:00'),
  ]) {
    expect(lastReading(older, noon)).toBe(noon)
    expect(lastReading(noon, older)).toBe(noon)
    expect(inspectionTime(noon, bounds, older)).toBeNull()
  }
  expect(lastReading(bounds.to, bounds.to)).toBe(bounds.to)
})

it('reads the final instant of a day or incomplete interval but never a future state', () => {
  const noon = at('12:00:00')
  const span = { from: bounds.from, to: noon }
  expect(containsTime(span, noon)).toBe(false)
  expect(containsTime(span, inspectionTime(noon, bounds, noon)!)).toBe(true)
  expect(inspectionTime(noon + 1, bounds, noon)).toBeNull()
  expect(inspectionTime(bounds.to, bounds, bounds.to)).toBe(bounds.to - 1)
})

it('marks the day’s own alarms and faults, oldest first', () => {
  const log = [
    event('12:00:00', 47, 9),
    event('11:00:00', 37, 6),
    event('10:00:00', 1, 3),
    event('10:00:00', 1, 3, 1, '2026-12-02'),
  ]
  expect(dayMarks(log, LONDON, bounds).map(m => [m.kind, m.at])).toEqual([
    [
      'alarm',
      at('10:00:00'),
    ],
    [
      'fault',
      at('12:00:00'),
    ],
  ])
})

describe('when a zone was active', () => {
  const s = (t: string) => at(t) / 1000
  it('reads on and off, and what wasn’t known', () => {
    const states = [
      { s: 'off', lu: bounds.from / 1000 },
      {
        s: 'on',
        lu: s('08:00:00'),
      },
      {
        s: 'off',
        lu: s('08:01:00'),
      },
      {
        s: 'unavailable',
        lu: s('09:00:00'),
      },
      {
        s: 'on',
        lu: s('10:00:00'),
      },
    ]
    expect(activeSpans(states, bounds, at('10:05:00'))).toEqual({
      on: [
        {
          from: at('08:00:00'),
          to: at('08:01:00'),
          count: 1,
        },
        {
          from: at('10:00:00'),
          to: at('10:05:00'),
          count: 1,
        },
      ],
      unknown: [
        {
          from: at('09:00:00'),
          to: at('10:00:00'),
        },
      ],
    })
  })

  it('doesn’t call a day with no history quiet', () => {
    expect(activeSpans([], bounds, bounds.to).unknown).toEqual([bounds])
    expect(activeSpans([
      {
        s: 'off',
        lu: s('06:00:00'),
      },
    ], bounds, bounds.to).unknown).toEqual([
      {
        from: bounds.from,
        to: at('06:00:00'),
      },
    ])
  })

  it('keeps short initial gaps and ignores out-of-order or missing timestamps', () => {
    const history = activeSpans([
      {
        s: 'off',
        lu: s('00:00:55'),
      },
      { s: 'on', lu: NaN },
      {
        s: 'on',
        lu: s('00:00:30'),
      },
    ], bounds, bounds.to)
    expect(history.unknown).toEqual([
      {
        from: bounds.from,
        to: at('00:00:30'),
      },
    ])
    expect(history.on).toEqual([
      {
        from: at('00:00:30'),
        to: at('00:00:55'),
        count: 1,
      },
    ])
  })

  it('draws close ones as one, keeping the count', () => {
    const span = (from: number, to: number) => ({ from, to, count: 1 })
    expect(mergeSpans([
      span(0, 10),
      span(12, 20),
      span(100, 110),
    ], 5)).toEqual([
      { from: 0, to: 20, count: 2 },
      span(100, 110),
    ])
  })
})

it('finds the service’s entities by unique ID, whatever they’re called', () => {
  const e = (unique_id: string, entity_id: string, more = {}) => ({
    unique_id,
    entity_id,
    platform: 'mqtt',
    disabled_by: null,
    ...more,
  })
  expect(alarmEntities([
    e('texecom_zone_009', 'binary_sensor.front_door'),
    e('texecom_battery_voltage', 'sensor.old', { disabled_by: 'user' }),
    e('texecom_zone_010', 'light.hue', { platform: 'hue' }),
    e('other', 'sensor.other'),
  ])).toEqual({ [zoneEntity(9)]: 'binary_sensor.front_door' })
})
