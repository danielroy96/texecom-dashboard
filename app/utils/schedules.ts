import type { Field, FieldValue, Values } from './types'
import { CalendarDate } from '@internationalized/date'

// The panel stores the year as an offset from 2000. An unused slot contains
// three zeroes. Don't let CalendarDate clamp a corrupted date to a real day.
export function holidayDate({ year, month, day }: Values) {
  if (typeof year !== 'number' || typeof month !== 'number' || typeof day !== 'number'
    || ![year, month, day].every(Number.isInteger) || year < 0 || year > 99 || !month || !day) {
    return undefined
  }
  const date = new CalendarDate(2000 + year, month, day)
  return date.month === month && date.day === day
    ? date
    : undefined
}

/** Use actual programmed years, independent of the order of slots on the panel. */
export function holidayYear(dates: CalendarDate[], now: CalendarDate, picked?: number) {
  const years = [
    ...new Set(dates.map(d => d.year)),
  ].sort((a, b) => a - b)
  const next = dates.filter(d => d.compare(now) >= 0).sort((a, b) => a.compare(b))[0]
  return {
    years,
    year: picked && years.includes(picked)
      ? picked
      : next?.year ?? years.at(-1) ?? now.year,
  }
}

export function hasHoliday(v: Values) {
  return !!(v.day || v.month || v.year)
}

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' })
const longDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })

export function holidayReading(v: Values) {
  const d = holidayDate(v)
  if (!d) {
    const label = hasHoliday(v)
      ? 'Invalid date'
      : 'No date'
    return {
      label,
      search: label,
      iso: undefined,
      weekday: undefined,
      long: undefined,
    }
  }
  const iso = d.toString()
  const label = iso.split('-').reverse().join('/')
  const date = d.toDate('UTC')
  const day = weekday.format(date)
  const long = longDate.format(date)
  // The ISO prefix gives chronological order even across year boundaries.
  return {
    label,
    iso,
    weekday: day,
    long,
    search: `${iso} ${label} ${label.slice(0, 6)}${iso.slice(2, 4)} ${day} ${long}`,
  }
}

export function hasTimerDays(v: Values) {
  return Object.entries(v).some(([key, days]) => key.endsWith('_days') && Array.isArray(days) && days.length > 0)
}

// These shortcuts change only day-of-week bits. The installer decides
// separately whether the event also runs on programmed holiday dates.
export const weekChoices = [
  {
    label: 'Mon–Fri',
    days: [2, 3, 4, 5, 6],
  },
  {
    label: 'Sat–Sun',
    days: [1, 7],
  },
  {
    label: 'All week',
    days: [1, 2, 3, 4, 5, 6, 7],
  },
]
export function withWeek(selected: FieldValue | undefined, days: number[]) {
  return Array.isArray(selected) && selected.includes(8)
    ? [...days, 8]
    : [...days]
}

// Each on/off time has its own mask. A scheduled midnight is a real event.
export function timerDays(field: Field | undefined, selected: FieldValue | undefined) {
  const days = Array.isArray(selected)
    ? selected
    : []
  const list = days.map(n => field?.options?.find(o => o.value === n)?.label ?? String(n))
  const holiday = days.includes(8)
  const week = list.filter((_, i) => days[i] !== 8)
  const short = weekChoices.find(choice => week.length === choice.days.length && choice.days.every(n => days.includes(n)))?.label ?? week.join(', ')
  const label = holiday
    ? short
      ? `${short} + holidays`
      : 'Holidays only'
    : short || 'No days'
  return {
    active: days.length > 0,
    label,
    search: [label, ...list].join(' '),
  }
}

// Keep a timer time with its days, and a holiday's date parts together, for
// field links, sorting and draft indicators. The panel fields remain separate.
export function readingKey(resource: string, key: string) {
  if (resource === 'holidays')
    return 'day'
  return resource === 'control_timers'
    ? key.replace(/_days$/, '')
    : key
}

export function changedReading(resource: string, key: string, draft?: Values) {
  if (!draft)
    return false
  if (resource === 'holidays')
    return draft.day !== undefined || draft.month !== undefined || draft.year !== undefined
  return draft[key] !== undefined || (resource === 'control_timers' && draft[`${key}_days`] !== undefined)
}
