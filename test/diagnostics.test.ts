import { describe, expect, it } from 'vitest'
import { wirelessWarnings } from '~/utils/diagnostics'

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
