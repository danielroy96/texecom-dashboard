import { describe, expect, it } from 'vitest'
import { alarmSequence, brief, elapsed, sequenceScale, spell } from '~/utils/alarmSequence'

const area = {
  entry_time: 45,
  entry_2_time: 60,
  second_entry_time: 30,
  bell_delay: 0,
  bell_duration: 10,
  part_bell_delay: 20,
}
const timers = {
  global_bell_delay: 2,
  global_bell_duration: 15,
  abort: 180,
  confirmation: 60,
}
const config = { bell_timers: 1, bell_trigger: 0, sounder_trigger: 0 }
const lane = (s: ReturnType<typeof alarmSequence>, key: string) => s!.lanes.find(l => l.key === key)!
function bar(s: ReturnType<typeof alarmSequence>, key: string, label: string) {
  const span = lane(s, key).spans.find(x => x.label === label)
  return span && [span.from, span.to]
}

describe('what happens if nobody disarms', () => {
  it('runs both entry delays, then the global bell times', () => {
    const s = alarmSequence({ area, timers, config }, 'entry', false)!
    expect(s.alarmAt).toBe(75)
    expect(bar(s, 'delay', 'Second entry delay')).toEqual([45, 75])
    expect(bar(s, 'bell', 'Bell delay')).toEqual([75, 195])
    expect(bar(s, 'bell', 'Ringing')).toEqual([195, 195 + 900])
    expect(bar(s, 'confirm', 'A second zone confirms the alarm')).toEqual([75, 75 + 3600])
    expect(s.marks[0]).toBe(0)
    expect(s.marks.at(-1)).toBe(3675)
  })

  it('uses the area’s own bell times when the panel does, and the part arm delay when part armed', () => {
    const own = { ...config, bell_timers: 0 }
    expect(bar(alarmSequence({ area, timers, config: own }, 'entry', false), 'bell', 'Ringing')).toEqual([75, 675])
    expect(bar(alarmSequence({ area, timers, config: own }, 'entry', true), 'bell', 'Ringing')).toEqual([95, 695])
  })

  it('starts the alarm at once for other zones, and uses the Entry 2 delay for the second door', () => {
    const other = alarmSequence({ area, timers, config }, 'other', false)!
    expect(other.alarmAt).toBe(0)
    expect(other.lanes.some(l => l.key === 'delay')).toBe(false)
    expect(alarmSequence({ area, timers, config }, 'entry2', false)!.alarmAt).toBe(90)
  })

  it('says so when the bell or the sounders wait for a second alarm', () => {
    const s = alarmSequence({
      area,
      timers,
      config: { ...config, bell_trigger: 1, sounder_trigger: 1 },
    }, 'entry', false)
    expect(lane(s, 'bell')).toMatchObject({ spans: [], note: 'Waits for a second alarm' })
    expect(lane(s, 'sounders').spans).toEqual([])
  })

  it('draws nothing from a time that isn’t known', () => {
    expect(alarmSequence({
      area: { ...area, second_entry_time: 65535 },
      timers,
      config,
    }, 'entry', false)).toBeNull()
    expect(alarmSequence({ area: {}, timers, config }, 'entry', false)).toBeNull()
  })

  it('keeps an indefinite sounder visible without inventing a stop time', () => {
    const s = alarmSequence({
      area,
      timers: {
        ...timers,
        abort: 0,
        confirmation: 0,
        global_bell_duration: 0,
      },
      config,
    }, 'entry', false)!
    const sounder = lane(s, 'sounders').spans[0]!
    expect(sounder.open).toBe(true)
    expect(sounder.to).toBeGreaterThan(sounder.from)
    expect(s.steps.at(-1)!.at).toBe(75)
    expect(s.marks).toHaveLength(4)
    expect(lane(s, 'bell').spans).toEqual([])
  })

  it('groups simultaneous events, and never guesses a missing trigger or timer', () => {
    const s = alarmSequence({
      area,
      timers,
      config: { ...config, bell_timers: 0 },
    }, 'entry', false)!
    expect(s.steps.filter(e => e.at === 75)).toEqual([
      { at: 75, text: 'The full intruder alarm starts. The external bell rings for 10 minutes.' },
    ])
    expect(alarmSequence({ area, timers, config: {} }, 'entry', false)).toBeNull()
    expect(alarmSequence({
      area,
      timers: { ...timers, abort: 65535 },
      config,
    }, 'entry', false)).toBeNull()
    expect(alarmSequence({
      area,
      timers: { ...timers, global_bell_duration: 65535 },
      config: { ...config, bell_trigger: 1 },
    }, 'entry', false)).toBeTruthy()
  })

  it('copes with every time at 0', () => {
    const none = Object.fromEntries(Object.keys(area).map(k => [k, 0]))
    const s = alarmSequence({
      area: none,
      timers: {
        global_bell_delay: 0,
        global_bell_duration: 0,
        abort: 0,
        confirmation: 0,
      },
      config,
    }, 'entry', false)!
    expect(lane(s, 'delay').note).toBe('None')
    expect(s.marks).toEqual([0, 60])
    expect(s.steps[0]!.text).toContain('no entry delay')
  })
})

describe('drawing the sequence', () => {
  it('keeps the order and gives short waits room beside long ones', () => {
    const marks = [0, 45, 75, 255, 3675]
    const at = sequenceScale(marks)
    const xs = marks.map(at)
    expect(xs[0]).toBe(0)
    expect(xs.at(-1)).toBeCloseTo(1)
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    expect(xs[2]! - xs[1]!).toBeGreaterThan(0.1)
  })

  it('writes times as people say them', () => {
    expect(spell(45)).toBe('45 seconds')
    expect(spell(61)).toBe('1 minute 1 second')
    expect(spell(0)).toBe('0 seconds')
    expect(brief(3675)).toBe('1 h 1 min 15 s')
    expect(brief(60)).toBe('1 min')
    expect(elapsed(75)).toBe('1:15')
    expect(elapsed(3675)).toBe('1:01:15')
  })
})
