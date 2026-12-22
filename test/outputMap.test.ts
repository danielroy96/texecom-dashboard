import type { Outputs } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { outputMap } from '~/utils/outputMap'

function out(number: number, fn: string, group: number, on: boolean | null = false) {
  return {
    number,
    name: `Panel output ${number}`,
    function: fn,
    group,
    on,
  }
}
function timer(number: number, more: Partial<Outputs['control_timers'][number]> = {}) {
  return {
    number,
    on: false,
    outputs: [],
    arms: [],
    disarms: [],
    locks_out: [],
    ...more,
  }
}
function areas(number: number, list: number[]) {
  return {
    number,
    values: { areas: list },
  }
}

describe('what drives each output', () => {
  it('shares a trigger only between outputs with the same type and areas', () => {
    const map = outputMap([
      out(1, 'Area: Armed', 2),
      out(2, 'Area: Armed', 2, true),
      out(3, 'Area: Armed', 2),
      out(4, 'System: Mains Power Off', 1),
    ], [], [
      areas(1, [1]),
      areas(2, [1]),
      areas(3, [1, 2]),
    ])
    expect(map.triggers.map(t => [t.label, t.detail, t.on])).toEqual([
      ['Armed', 'Area A', true],
      ['Armed', 'Areas A, B', false],
      ['Mains Power Off', 'System', false],
    ])
    expect(map.links.map(l => l.on)).toEqual([false, true, false, false])
  })

  it('leaves out unused outputs, and copes without the areas', () => {
    const map = outputMap([
      out(1, 'Not used', 0),
      out(2, 'Area: Armed', 2, null),
    ], [], [])
    expect(map.targets.map(t => t.label)).toEqual(['Panel output 2'])
    expect(map.triggers[0]).toMatchObject({ label: 'Armed', detail: 'Area', on: null })
  })

  it('shows everything a control timer does', () => {
    const map = outputMap([
      out(5, 'Control timer: Control timer 1', 5, true),
    ], [
      timer(1, {
        on: true,
        outputs: [5],
        arms: [1],
        locks_out: [
          { number: 3, name: 'Cleaner' },
        ],
      }),
      timer(2),
    ], [])
    expect(map.triggers.map(t => t.label)).toEqual(['Control timer 1'])
    expect(map.targets.map(t => t.label)).toEqual(['Panel output 5', 'Arms Area A', 'Locks out Cleaner'])
    expect(map.links).toHaveLength(3)
  })
})
