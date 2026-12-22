import type { Values } from './types'

// What happens, and when, if something sets the alarm off and nobody disarms it: the area's
// delays, then the sounders and the bell, from the settings as they'd be with any staged changes.
// The times are the panel's own settings, each used as its help text says.

export type SequenceStart = 'entry' | 'entry2' | 'other'
export type SequenceTone = 'entry' | 'internal' | 'alarm' | 'wait' | 'window'

export interface SequenceSpan {
  label: string
  /** Seconds from the start. */
  from: number
  to: number
  tone: SequenceTone
  /** Sounds until someone disarms (or the panel stops it): there's no time to show. */
  open?: boolean
}

export interface SequenceLane {
  key: 'delay' | 'sounders' | 'bell' | 'confirm' | 'abort'
  label: string
  spans: SequenceSpan[]
  /** Instead of a bar, when there's no time to draw one at. */
  note?: string
}

export interface SequenceStep {
  at: number
  text: string
}

export interface Sequence {
  lanes: SequenceLane[]
  steps: SequenceStep[]
  /** Every time something changes, in order, from 0. */
  marks: number[]
  /** When the full intruder alarm starts. */
  alarmAt: number
}

export interface SequenceSettings {
  area: Values
  timers: Values
  config: Values
}

/** A timer's value; undefined for one that's missing or never been set (the panel stores FFFF). */
function time(values: Values, key: string, unit = 1): number | undefined {
  const v = values[key]
  return typeof v === 'number' && v >= 0 && v <= 999
    ? v * unit
    : undefined
}

/**
 * The sequence for one area, or null when a time it needs couldn't be read: a drawing with a
 * guess in it is worse than none.
 */
export function alarmSequence({ area, timers, config }: SequenceSettings, start: SequenceStart, partArmed: boolean): Sequence | null {
  const entry = start === 'other'
    ? 0
    : time(area, start === 'entry'
        ? 'entry_time'
        : 'entry_2_time')
  const second = start === 'other'
    ? 0
    : time(area, 'second_entry_time')
  const firstOrConfirmed = (v: unknown) => v === 0 || v === 1
  if (!firstOrConfirmed(config.sounder_trigger) || !firstOrConfirmed(config.bell_trigger)
    || (config.bell_trigger === 0 && !firstOrConfirmed(config.bell_timers))) {
    return null
  }

  const global = config.bell_timers === 1
  const bellWaits = config.bell_trigger === 1
  const bellTime = bellWaits
    ? 0
    : global
      ? time(timers, 'global_bell_duration', 60)
      : time(area, 'bell_duration', 60)
  const bellDelay = !bellTime
    ? 0
    : partArmed
      ? time(area, 'part_bell_delay')
      : global
        ? time(timers, 'global_bell_delay', 60)
        : time(area, 'bell_delay', 60)
  const abort = time(timers, 'abort')
  const confirmation = time(timers, 'confirmation', 60)
  if (entry === undefined || second === undefined || bellDelay === undefined || bellTime === undefined
    || abort === undefined || confirmation === undefined) {
    return null
  }

  const alarmAt = entry + second
  const soundersWait = config.sounder_trigger === 1
  const lanes: SequenceLane[] = []
  const steps: SequenceStep[] = [
    {
      at: 0,
      text: start === 'other'
        ? 'The full intruder alarm starts immediately.'
        : entry
          ? `The door opens. You have ${spell(entry)} to disarm.`
          : 'The door opens. There’s no entry delay.',
    },
  ]

  if (start !== 'other') {
    const spans: SequenceSpan[] = []
    if (entry) {
      spans.push({
        label: 'Entry delay',
        from: 0,
        to: entry,
        tone: 'entry',
      })
    }
    if (second) {
      spans.push({
        label: 'Second entry delay',
        from: entry,
        to: alarmAt,
        tone: 'internal',
      })
    }
    lanes.push(spans.length
      ? { key: 'delay', label: 'Time to disarm', spans }
      : {
          key: 'delay',
          label: 'Time to disarm',
          spans,
          note: 'None',
        })
    if (second)
      steps.push({ at: entry, text: `The internal alarm sounds. You have another ${spell(second)} to disarm.` })
    steps.push({ at: alarmAt, text: 'The full intruder alarm starts.' })
  }

  // The marks end at the last thing with a time, so an open-ended bar has somewhere to stop.
  const bellAt = alarmAt + bellDelay
  const bellEnds = bellAt + bellTime
  const ends = [
    alarmAt,
    ...(bellWaits
      ? []
      : [bellAt, bellEnds]),
    ...(abort
      ? [alarmAt + abort]
      : []),
    ...(confirmation
      ? [alarmAt + confirmation]
      : []),
  ]
  // Leave space for an open-ended sounder even if no timed event follows the alarm.
  // Only steps (real events) receive labels on the time axis.
  const last = Math.max(...ends) === alarmAt && !soundersWait
    ? alarmAt + 60
    : Math.max(...ends)

  lanes.push(soundersWait
    ? {
        key: 'sounders',
        label: 'Sounders inside',
        spans: [],
        note: 'Wait for a second alarm',
      }
    : {
        key: 'sounders',
        label: 'Sounders inside',
        spans: [
          {
            label: 'Sounding',
            from: alarmAt,
            to: last,
            tone: 'alarm',
            open: true,
          },
        ],
      })
  if (soundersWait)
    steps.push({ at: alarmAt, text: 'The sounders inside wait for a second alarm.' })

  if (bellWaits) {
    lanes.push({
      key: 'bell',
      label: 'Bell outside',
      spans: [],
      note: 'Waits for a second alarm',
    })
    steps.push({ at: alarmAt, text: 'The bell outside waits for a second alarm.' })
  }
  else if (!bellTime) {
    lanes.push({
      key: 'bell',
      label: 'Bell outside',
      spans: [],
      note: 'Bell duration is zero',
    })
  }
  else {
    lanes.push({
      key: 'bell',
      label: 'Bell outside',
      spans: [
        ...(bellDelay
          ? [
              {
                label: 'Bell delay',
                from: alarmAt,
                to: bellAt,
                tone: 'wait' as const,
              },
            ]
          : []),
        {
          label: 'Ringing',
          from: bellAt,
          to: bellEnds,
          tone: 'alarm',
        },
      ],
    })
    steps.push(
      { at: bellAt, text: `The external bell rings for ${spell(bellTime)}.` },
      { at: bellEnds, text: 'The external bell stops.' },
    )
  }

  if (abort) {
    lanes.push({
      key: 'abort',
      label: 'Alarm abort',
      spans: [
        {
          label: 'Disarming reports an abort',
          from: alarmAt,
          to: alarmAt + abort,
          tone: 'window',
        },
      ],
    })
    steps.push({ at: alarmAt + abort, text: 'The alarm abort window ends.' })
  }
  if (confirmation) {
    lanes.push({
      key: 'confirm',
      label: 'Confirmation',
      spans: [
        {
          label: 'A second zone confirms the alarm',
          from: alarmAt,
          to: alarmAt + confirmation,
          tone: 'window',
        },
      ],
    })
    steps.push({ at: alarmAt + confirmation, text: 'The confirmation window ends.' })
  }

  const marks = new Set([0, alarmAt, last])
  for (const lane of lanes) {
    for (const s of lane.spans)
      marks.add(s.from).add(s.to)
  }
  const byTime = new Map<number, string>()
  for (const step of steps) {
    const prior = byTime.get(step.at)
    byTime.set(step.at, prior
      ? `${prior} ${step.text}`
      : step.text)
  }
  return {
    lanes,
    steps: Array.from(byTime, ([at, text]) => ({ at, text })).sort((a, b) => a.at - b.at),
    marks: [...marks].sort((a, b) => a - b),
    alarmAt,
  }
}

/** Seconds as people say them: "45 seconds", "1 minute 15 seconds", "15 minutes". */
export function spell(seconds: number): string {
  const part = (n: number, unit: string) => n
    ? `${n} ${unit}${n === 1
      ? ''
      : 's'}`
    : ''
  return [
    part(Math.floor(seconds / 3600), 'hour'),
    part(Math.floor(seconds % 3600 / 60), 'minute'),
    part(seconds % 60, 'second'),
  ].filter(Boolean).join(' ') || '0 seconds'
}

/** The same, to fit in a short bar: "45 s", "15 min", "1 min 15 s", "1 h". */
export function brief(seconds: number): string {
  return spell(seconds).replace(/ hours?/, ' h').replace(/ minutes?/, ' min').replace(/ seconds?/, ' s')
}

/** Seconds from the start as a clock: "0:45", "16:15", "1:01:15". */
export function elapsed(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds % 3600 / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${s}`
    : `${m}:${s}`
}

/**
 * Where each mark goes, 0 to 1. Delays run from seconds to an hour, so a true scale would hide
 * the entry delay: a longer wait is drawn longer, but by its square root, and never too short to read.
 */
export function sequenceScale(marks: number[]): (seconds: number) => number {
  const gaps = marks.slice(1).map((m, i) => Math.sqrt(m - marks[i]!))
  const least = Math.max(...gaps, 1) / 3
  const widths = gaps.map(g => Math.max(g, least))
  const total = widths.reduce((sum, w) => sum + w, 0) || 1
  const at = new Map<number, number>()
  let x = 0
  marks.forEach((m, i) => {
    at.set(m, x / total)
    x += widths[i] ?? 0
  })
  return s => at.get(s) ?? 0
}
