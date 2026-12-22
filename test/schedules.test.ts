import type { Field } from '~/utils/types'
import { CalendarDate } from '@internationalized/date'
import { describe, expect, it } from 'vitest'
import { formatSchedule, viewFor } from '~/utils/format'
import { changedReading, hasHoliday, hasTimerDays, holidayDate, holidayReading, holidayYear, readingKey, timerDays, weekChoices, withWeek } from '~/utils/schedules'
import { settingNumber } from '~/utils/settingSearch'

describe('holiday year selection', () => {
  const now = new CalendarDate(2026, 12, 22)
  const past = new CalendarDate(2025, 1, 1)
  const next = new CalendarDate(2027, 1, 1)
  const leap = new CalendarDate(2028, 2, 29)
  it('opens the next date regardless of slot order or duplicates', () => {
    expect(holidayYear([leap, past, next, next], now)).toEqual({
      years: [2025, 2027, 2028],
      year: 2027,
    })
    expect(holidayYear([leap, past, next], now, 2025).year).toBe(2025)
    expect(holidayYear([next, now], now).year).toBe(2026)
  })
  it('falls back when a draft removes the selected year or only past dates remain', () => {
    expect(holidayYear([leap, past], now, 2027).year).toBe(2028)
    expect(holidayYear([
      past,
      past.subtract({ years: 1 }),
    ], now).year).toBe(2025)
  })
})

describe('control timer periods', () => {
  const field = {
    options: [
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Holidays',
    ].map((label, i) => ({ label, value: i + 1 })),
  } as Field

  it('uses each event’s own days, even at midnight or for holidays alone', () => {
    expect(formatSchedule(0)).toBe('00:00')
    expect(hasTimerDays({ a_on: 800, a_on_days: [] })).toBe(false)
    expect(hasTimerDays({
      b_off: 0,
      b_off_days: [8],
    })).toBe(true)
    expect(timerDays(field, [8])).toMatchObject({ active: true, label: 'Holidays only' })
    expect(timerDays(field, [])).toMatchObject({ active: false, label: 'No days' })
    expect(timerDays(field, [2, 5, 8]).label).toBe('Mon, Thu + holidays')
  })

  it('keeps the holiday bit separate when applying shortcuts and supports searching individual days', () => {
    for (const choice of weekChoices) {
      const result = withWeek([1, 8], choice.days)
      expect(result).toEqual([...choice.days, 8])
      expect(withWeek([2], choice.days)).toEqual(choice.days)
      expect(timerDays(field, result).label).toBe(`${choice.label} + holidays`)
    }
    expect(timerDays(field, [2, 3, 4, 5, 6]).search).toContain('Wed')
  })

  it('links both day and time changes to the right period', () => {
    expect(settingNumber('control_timers', 'Control timer 02')).toBe(2)
    expect(readingKey('control_timers', 'b_off_days')).toBe('b_off')
    expect(changedReading('control_timers', 'b_off', { b_off_days: [] })).toBe(true)
    expect(changedReading('control_timers', 'a_off', { b_off: 0 })).toBe(false)
    expect(changedReading('control_timers', 'b_on', { b_on: 0 })).toBe(true)
  })
})

describe('holiday dates', () => {
  it('keeps the panel year independent of time zone and recognises leap days', () => {
    expect(holidayDate({ year: 0, month: 2, day: 29 })?.toString()).toBe('2000-02-29')
    expect(holidayDate({ year: 99, month: 12, day: 31 })?.toString()).toBe('2099-12-31')
    for (const bad of [
      { year: 26, month: 2, day: 29 },
      { year: 100, month: 1, day: 1 },
      { month: 4, day: 0 },
    ]) {
      expect(holidayDate(bad)).toBeUndefined()
      expect(holidayReading(bad).label).toBe('Invalid date')
      expect(hasHoliday(bad)).toBe(true)
    }
    expect(hasHoliday({ year: 0, month: 0, day: 0 })).toBe(false)
  })

  it('indexes by chronological date, weekday and both panel and full years', () => {
    const values = { year: 26, month: 12, day: 25 }
    const date = holidayReading(values)
    expect(date).toMatchObject({ label: '25/12/2026', weekday: 'Friday', long: '25 December 2026' })
    expect(date.search).toContain('25/12/26')
    expect(date.search < holidayReading({ year: 27, month: 1, day: 1 }).search).toBe(true)
    expect(viewFor('holidays').title(4, values)).toBe('Holiday 4 · 25/12/2026')
    expect(settingNumber('holidays', 'Holiday 4')).toBe(4)
    expect(readingKey('holidays', 'year')).toBe('day')
    expect(changedReading('holidays', 'day', { month: 0 })).toBe(true)
  })
})
