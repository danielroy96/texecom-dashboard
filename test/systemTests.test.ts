import { describe, expect, it } from 'vitest'
import { soakTestAreas, testDurations } from '~/utils/systemTests'

describe('panel tests', () => {
  it('preserves numeric area IDs for the name lookup, including failures after a test ends', () => {
    const idle = { on_test: false, test_fail: false, walk_test: false }
    expect(soakTestAreas({
      1: { ...idle, on_test: true },
      2: { ...idle, walk_test: true },
      3: idle,
      4: { ...idle, test_fail: true },
      27: { ...idle, on_test: true, test_fail: true },
    })).toEqual([
      { number: 1, failed: false },
      { number: 4, failed: true },
      { number: 27, failed: true },
    ])
    expect(soakTestAreas(undefined)).toEqual([])
  })

  it('shows the panel outputs default in seconds and respects the service limit', () => {
    expect(testDurations({ default_seconds: 10, max_seconds: 60 })).toEqual([
      { value: 5, label: '5 seconds' },
      { value: 10, label: '10 seconds' },
      { value: 15, label: '15 seconds' },
      { value: 30, label: '30 seconds' },
      { value: 60, label: '1 minute' },
    ])
  })

  it('keeps one copy of the default and labels non-minute limits precisely', () => {
    const choices = testDurations({ default_seconds: 30, max_seconds: 90 })
    expect(choices.map(c => c.value)).toEqual([5, 15, 30, 60, 90])
    expect(choices.at(-1)?.label).toBe('90 seconds')
  })
})
