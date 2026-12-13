import type { StateSnapshot } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { areasInUse, bitsOn, csvCell, sameValue, systemAlerts } from '~/utils/format'

describe('csvCell', () => {
  it('quotes, and doubles quotes', () => {
    expect(csvCell('Front "main" door')).toBe('"Front ""main"" door"')
    expect(csvCell(null)).toBe('""')
  })
  it('keeps text that would be a formula as text', () => {
    for (const s of [
      '=HYPERLINK("x")',
      '+1',
      '-1+2',
      '@SUM(A1)',
      '\tx',
    ])
      expect(csvCell(s).startsWith('"\'')).toBe(true)
  })
  it('leaves numbers alone', () => {
    expect(csvCell(-5)).toBe('"-5"')
  })
})

describe('bitsOn', () => {
  it('numbers the bits from 1', () => {
    expect(bitsOn(0b1010_0001, 8)).toEqual([1, 6, 8])
    expect(bitsOn(0)).toEqual([])
  })
})

describe('areasInUse', () => {
  it('leaves out areas with no zones', () => {
    const state = {
      areas: {
        1: { state: 'disarmed' },
        2: { state: 'disarmed' },
        3: { state: 'armed_away' },
      },
      zones: {
        9: { areas: 0b001 },
        10: { areas: 0b100 },
      },
    } as unknown as StateSnapshot
    expect(areasInUse(state).map(a => a.n)).toEqual([1, 3])
    expect(areasInUse(null)).toEqual([])
  })
})

describe('sameValue', () => {
  it('compares lists in any order, as numbers', () => {
    expect(sameValue([10, 2, 1], [1, 2, 10])).toBe(true)
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false)
    expect(sameValue([1, 3], [1, 2])).toBe(false)
  })
  it('compares other values exactly', () => {
    expect(sameValue('a', 'a')).toBe(true)
    expect(sameValue(1, '1' as unknown as number)).toBe(false)
    expect(sameValue(undefined, 0)).toBe(false)
  })
})

describe('systemAlerts', () => {
  const flag = (n: number, name: string, kind: 'fault' | 'attention' | 'status') => ({ flag: n, name, kind })

  it('shows faults and what needs someone, not statuses', () => {
    const got = systemAlerts([
      flag(8, 'Service Required', 'attention'),
      flag(13, 'System Open', 'status'),
      flag(9, 'Bell Fuse Blown', 'fault'),
    ], { faults: [], tampers: [] })
    expect(got.map(a => a.title)).toEqual(['Service due', 'Bell fuse blown'])
  })

  it('leaves out what a condition already shows', () => {
    const got = systemAlerts([
      flag(1, 'Mains Power Off', 'fault'),
      flag(5, 'Panel Lid Tamper', 'fault'),
    ], {
      faults: ['AC Fail'],
      tampers: [],
    })
    expect(got.map(a => a.flag)).toEqual([5])
  })

  it('names a flag without help by the manual\'s name', () => {
    expect(systemAlerts([
      flag(40, 'Com 3 Fault', 'fault'),
    ], null)[0]!.title).toBe('Com 3 Fault')
    expect(systemAlerts(null, null)).toEqual([])
  })
})
