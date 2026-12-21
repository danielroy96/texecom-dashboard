import { describe, expect, it } from 'vitest'
import { latestOutputs, timerActions, wirelessWarnings } from '~/utils/diagnostics'

describe('wireless diagnostics', () => {
  const radio = { low_battery: false, tamper: false, over_an_hour: false }
  const normal = {
    low_battery: false,
    supervision_fault: false,
    signal: 30,
    radio,
  }

  it('distinguishes missing readings from a weak link and includes zero signal', () => {
    expect(wirelessWarnings({ ...normal, signal: null, radio: null }).needsAttention).toBe(false)
    expect(wirelessWarnings(normal).needsAttention).toBe(false)
    for (const signal of [0, 29])
      expect(wirelessWarnings({ ...normal, signal })).toMatchObject({ weak: true, needsAttention: true, supervision: false })
  })

  it('keeps old messages in view without calling them supervision faults', () => {
    expect(wirelessWarnings({
      ...normal,
      radio: { ...radio, over_an_hour: true },
    }))
      .toMatchObject({ late: true, supervision: false, needsAttention: true })
  })

  it('includes tamper, supervision and either source of low battery independently', () => {
    expect(wirelessWarnings({
      ...normal,
      radio: { ...radio, tamper: true },
    })).toMatchObject({ tamper: true, needsAttention: true })
    expect(wirelessWarnings({ ...normal, supervision_fault: true, radio: null })).toMatchObject({ supervision: true, needsAttention: true })
    expect(wirelessWarnings({ ...normal, low_battery: true, radio: null })).toMatchObject({ battery: true, needsAttention: true })
    expect(wirelessWarnings({
      ...normal,
      radio: { ...radio, low_battery: true },
    })).toMatchObject({ battery: true, needsAttention: true })
  })
})

describe('output readings', () => {
  it('keeps the latest reading per bank, regardless of response order or time zone', () => {
    const first = {
      location: 1,
      name: 'Digi',
      state: 0,
      at: '2026-12-21T09:00:00+01:00',
    }
    const second = { ...first, state: 4, at: '2026-12-21T08:01:00Z' }
    const panel = { ...first, location: 2, name: 'Panel' }
    expect(latestOutputs([first, panel], [second]).get(1)).toEqual(second)
    const afterRefresh = latestOutputs([second], [first, panel])
    expect(afterRefresh.get(1)).toEqual(second)
    expect(afterRefresh.get(2)).toEqual(panel)
  })

  const timer = {
    number: 1,
    on: false,
    outputs: [],
    arms: [],
    disarms: [],
    locks_out: [],
  }
  const name = (n: number) => `Panel output ${n}`
  it('distinguishes incomplete assignments from an unused timer', () => {
    expect(timerActions(timer, name, true)).toBe('Assignments unavailable')
    expect(timerActions(timer, name, false)).toBe('No assignments')
    expect(timerActions({
      ...timer,
      outputs: [2],
    }, name, true)).toBe('Drives Panel output 2')
  })

  it('names individual areas and keeps area numbers beyond Z legible', () => {
    expect(timerActions({
      ...timer,
      arms: [1],
      disarms: [2, 26, 27, 32],
    }, name, false))
      .toBe('Arms Area A · Disarms Areas B, Z, 27, 32')
  })
})
