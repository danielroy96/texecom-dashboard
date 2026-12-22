import type { Item, Values } from './types'

// When each control timer is on, worked out from its four times. Each time applies on its own
// days, so a timer switched on on Friday and off on Monday is on all weekend.

export interface OnSpan {
  /** Minutes from midnight at the start of the day. */
  from: number
  to: number
}
interface TimerSwitch {
  at: number
  on: boolean
}
export interface TimerDay {
  key: number
  label: string
  /** Each timer's times on, in the order given. */
  timers: { number: number, spans: OnSpan[], switches: TimerSwitch[] }[]
}

const TIMES = [
  { time: 'a_on', on: true },
  { time: 'a_off', on: false },
  { time: 'b_on', on: true },
  { time: 'b_off', on: false },
]
const DAY = 24 * 60
const WEEK = 7 * DAY
const HOLIDAYS = 8
/** Monday first; the panel counts from Sunday. */
const DAYS = [
  { key: 2, label: 'Mon' },
  { key: 3, label: 'Tue' },
  { key: 4, label: 'Wed' },
  { key: 5, label: 'Thu' },
  { key: 6, label: 'Fri' },
  { key: 7, label: 'Sat' },
  { key: 1, label: 'Sun' },
]

/** The panel's 24-hour clock number (1830) as minutes. */
export function clockMinutes(hhmm: unknown): number | null {
  if (typeof hhmm !== 'number')
    return null
  const n = hhmm
  const [h, m] = [
    Math.floor(n / 100),
    n % 100,
  ]
  return Number.isInteger(n) && n >= 0 && h < 24 && m < 60
    ? h * 60 + m
    : null
}
export function minuteClock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function events(values: Values, day: number): TimerSwitch[] {
  return TIMES.flatMap(({ time, on }) => {
    const at = clockMinutes(values[time])
    const days = values[`${time}_days`]
    return at !== null && Array.isArray(days) && days.includes(day)
      ? [
          { at, on },
        ]
      : []
  }).sort((a, b) => a.at - b.at || Number(a.on) - Number(b.on))
}

/** On spans from switching moments in order, over `length` minutes, starting `on` or off. */
function spans(moments: TimerSwitch[], length: number, on: boolean): OnSpan[] {
  const out: OnSpan[] = []
  let since = on
    ? 0
    : null
  for (const m of moments) {
    if (m.on && since === null) {
      since = m.at
    }
    else if (!m.on && since !== null) {
      if (m.at > since)
        out.push({ from: since, to: m.at })
      since = null
    }
  }
  if (since !== null && since < length)
    out.push({ from: since, to: length })
  return out
}

/** Whether any of a timer's times has a day, so it switches by itself. */
export function timerRuns(values: Values) {
  return [
    ...DAYS.map(d => d.key),
    HOLIDAYS,
  ].some(d => events(values, d).length)
}

/** The week, a day to a row, with a row for holiday dates when any timer runs on them. */
export function timerWeek(timers: Item[]): TimerDay[] {
  const week = timers.map((t) => {
    const byDay = DAYS.map(d => events(t.values, d.key))
    const moments = byDay.flatMap((day, i) => day.map(e => ({ at: i * DAY + e.at, on: e.on })))
    // The week goes round: it starts as the last switch of the one before left it.
    return {
      number: t.number,
      byDay,
      on: spans(moments, WEEK, moments.at(-1)?.on ?? false),
    }
  })
  const days = DAYS.map((d, i): TimerDay => ({
    ...d,
    timers: week.map(t => ({
      number: t.number,
      switches: t.byDay[i]!,
      spans: t.on
        .map(s => ({
          from: Math.max(0, s.from - i * DAY),
          to: Math.min(DAY, s.to - i * DAY),
        }))
        .filter(s => s.to > s.from),
    })),
  }))
  // A holiday could fall after any day, so it's drawn as if the timer was off before it.
  const holidays: TimerDay = {
    key: HOLIDAYS,
    label: 'Holidays',
    timers: timers.map((t) => {
      const switches = events(t.values, HOLIDAYS)
      return {
        number: t.number,
        spans: spans(switches, DAY, false),
        switches,
      }
    }),
  }
  return holidays.timers.some(t => t.switches.length)
    ? [...days, holidays]
    : days
}
