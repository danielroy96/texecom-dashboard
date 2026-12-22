import { describe, expect, it } from 'vitest'
import { coverage, coverageRows, partArmNames } from '~/utils/partArm'

describe('what each kind of arming watches', () => {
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
