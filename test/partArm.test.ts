import { describe, expect, it } from 'vitest'
import { coverage, coverageRows, partArmNames, watched } from '~/utils/partArm'

describe('what each kind of arming watches', () => {
  it('uses the part arm Entry/Exit 2 attribute and Custom alarm Monitor 24 hr', () => {
    const guard = {
      type: 3,
      attributes_1: [7],
    }
    expect(coverage(guard, 'full')).toBe('alarm')
    expect(coverage(guard, 'part2')).toBe('entry')
    expect(coverage({
      ...guard,
      attributes_1: [7, 4],
    }, 'part2')).toBe('out')
    expect(coverage({
      type: 19,
      custom_attributes: [6],
    }, 'part3')).toBe('always')
    expect(coverage({
      type: 19,
      custom_attributes: [4, 5],
    }, 'part3')).toBe('alarm')
  })

  it('distinguishes omissions on the panel from programmed part omits', () => {
    const zones = [
      {
        number: 10,
        values: {
          name: 'Landing',
          areas: [1],
          type: 3,
          attributes_1: [3],
        },
      },
    ]
    const panel = coverageRows(zones, 1, new Set([10]))[0]!
    const stored = coverageRows(zones, 1)[0]!
    expect(panel.modes.part1).toBe('omitted')
    expect(stored.modes.part1).toBe('out')
    expect(watched(panel.modes.full)).toBe(false)
    expect(watched(stored.modes.part1)).toBe(false)
    expect(watched(stored.modes.full)).toBe(true)
  })

  it('leaves out only the zones with that part’s attribute', () => {
    const pir = {
      type: 3,
      attributes_1: [1, 3, 5],
    }
    expect(coverage(pir, 'full')).toBe('alarm')
    expect(coverage(pir, 'part1')).toBe('out')
    expect(coverage(pir, 'part2')).toBe('alarm')
    expect(coverage(pir, 'part3')).toBe('out')
  })

  it('gives doors the entry delay, unless Guard makes them alarm at once when part armed', () => {
    expect(coverage({ type: 1, attributes_1: [] }, 'part1')).toBe('entry')
    expect(coverage({
      type: 1,
      attributes_1: [8],
    }, 'full')).toBe('entry')
    expect(coverage({
      type: 1,
      attributes_1: [8],
    }, 'part1')).toBe('alarm')
    expect(coverage({ type: 4, attributes_1: [] }, 'full')).toBe('alarm')
    expect(coverage({ type: 4, attributes_1: [] }, 'part1')).toBe('entry')
  })

  it('keeps smoke detectors on day and night, and ignores what isn’t a detector', () => {
    expect(coverage({
      type: 9,
      attributes_1: [3],
    }, 'part1')).toBe('always')
    expect(coverage({ type: 0 }, 'full')).toBeNull()
    expect(coverage({
      type: 15,
      attributes_1: [3],
    }, 'part1')).toBeNull()
  })

  it('lists an area’s own zones', () => {
    const rows = coverageRows([
      {
        number: 9,
        values: {
          name: 'Front Door',
          type: 1,
          areas: [1],
          attributes_1: [],
        },
      },
      {
        number: 10,
        values: {
          name: ' ',
          type: 3,
          areas: [1, 2],
          attributes_1: [3],
        },
      },
      {
        number: 11,
        values: {
          name: 'Shed',
          type: 3,
          areas: [2],
          attributes_1: [],
        },
      },
    ], 1)
    expect(rows.map(r => [r.name, r.modes.part1])).toEqual([
      ['Front Door', 'entry'],
      ['Zone 10', 'out'],
    ])
  })

  it('names part arms with the panel’s own text', () => {
    expect(partArmNames({ part_arm_1: 'Evening ', part_arm_2: '' })).toMatchObject({ part1: 'Evening (part arm 1)', part2: 'Part arm 2' })
    expect(partArmNames(undefined).part3).toBe('Part arm 3')
  })
})
