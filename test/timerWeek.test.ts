import { describe, expect, it } from 'vitest'
import { clockMinutes, minuteClock, timerRuns, timerWeek } from '~/utils/timerWeek'

const none = {
  a_on: 0,
  a_on_days: [],
  a_off: 0,
  a_off_days: [],
  b_on: 0,
  b_on_days: [],
  b_off: 0,
  b_off_days: [],
}
function week(values: object) {
  return Object.fromEntries(timerWeek([
    {
      number: 1,
      values: {
        ...none,
        ...values,
      },
    },
  ]).map(d => [
    d.label,
    d.timers[0]!.spans.map(s => [s.from / 60, s.to / 60]),
  ]))
}

describe('a control timer’s week', () => {
  it('is on from an on time to the next off time that day', () => {
    const w = week({
      a_on: 1830,
      a_on_days: [2],
      a_off: 2300,
      a_off_days: [2],
      b_on: 600,
      b_on_days: [2],
      b_off: 730,
      b_off_days: [2],
    })
    expect(w.Mon).toEqual([
      [6, 7.5],
      [18.5, 23],
    ])
    expect(w.Tue).toEqual([])
    expect(w).not.toHaveProperty('Holidays')
  })

  it('carries on across midnight, and round from Sunday to Monday', () => {
    const w = week({
      a_on: 2200,
      a_on_days: [6, 1],
      a_off: 600,
      a_off_days: [7, 2],
    })
    expect(w.Fri).toEqual([
      [22, 24],
    ])
    expect(w.Sat).toEqual([
      [0, 6],
    ])
    expect(w.Sun).toEqual([
      [22, 24],
    ])
    expect(w.Mon).toEqual([
      [0, 6],
    ])
  })

  it('stays on until something switches it off', () => {
    const w = week({
      a_on: 1200,
      a_on_days: [6],
      a_off: 900,
      a_off_days: [2],
    })
    expect(w.Sat).toEqual([
      [0, 24],
    ])
    expect(w.Mon).toEqual([
      [0, 9],
    ])
    expect(week({
      a_on: 1200,
      a_on_days: [6],
    }).Wed).toEqual([
      [0, 24],
    ])
    expect(week({
      a_off: 1200,
      a_off_days: [6],
    }).Wed).toEqual([])
  })

  it('shows holiday dates apart, with only the times that run on them', () => {
    const w = week({
      a_on: 800,
      a_on_days: [2, 8],
      a_off: 900,
      a_off_days: [2, 8],
      b_on: 1200,
      b_on_days: [2],
      b_off: 1300,
      b_off_days: [2],
    })
    expect(w.Mon).toEqual([
      [8, 9],
      [12, 13],
    ])
    expect(w.Holidays).toEqual([
      [8, 9],
    ])
  })

  it('knows a time without a day never runs, even midnight', () => {
    expect(timerRuns(none)).toBe(false)
    expect(timerRuns({
      ...none,
      a_on_days: [8],
    })).toBe(true)
  })

  it('keeps off-only holiday switches and the last minute of a day inspectable', () => {
    const days = timerWeek([
      {
        number: 2,
        values: {
          ...none,
          a_on: 2359,
          a_on_days: [2],
          a_off: 0,
          a_off_days: [3, 8],
        },
      },
    ])
    expect(days[0]!.timers[0]!.spans).toEqual([
      { from: 1439, to: 1440 },
    ])
    expect(days.at(-1)!.timers[0]).toMatchObject({
      spans: [],
      switches: [
        { at: 0, on: false },
      ],
    })
  })

  it('reads the panel’s clock numbers', () => {
    expect(clockMinutes(1830)).toBe(1110)
    expect(clockMinutes(0)).toBe(0)
    expect(clockMinutes(null)).toBeNull()
    expect(clockMinutes('')).toBeNull()
    expect(clockMinutes(false)).toBeNull()
    expect(clockMinutes(2460)).toBeNull()
    expect(clockMinutes(65535)).toBeNull()
    expect(minuteClock(65)).toBe('01:05')
  })
})
