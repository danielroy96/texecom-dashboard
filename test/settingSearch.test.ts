import type { Field } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { settingColumns, settingNumber, settingResults } from '~/utils/settingSearch'

describe('keypad identifiers', () => {
  it('finds areas by letter, label or number, including larger panels', () => {
    expect(settingNumber('areas', ' b ')).toBe(2)
    expect(settingNumber('areas', 'Area D')).toBe(4)
    expect(settingNumber('areas', 'Area 31')).toBe(31)
    expect(settingNumber('areas', 'Basement')).toBeUndefined()
  })

  it('accepts a qualified number without mistaking zone types for zone numbers', () => {
    expect(settingNumber('zones', 'Zone 009')).toBe(9)
    expect(settingNumber('zones', 'Entry/Exit 1')).toBeUndefined()
    expect(settingNumber('zones', '#12')).toBe(12)
    expect(settingNumber('suites', 'Arm suite 3')).toBe(3)
    expect(settingNumber('suites', 'Zone 3')).toBeUndefined()
    expect(settingNumber('keypads', 'RKP 02')).toBe(2)
    expect(settingNumber('keypads', 'Keypad 1')).toBe(1)
    expect(settingNumber('keypads', 'Zone 3')).toBeUndefined()
    expect(settingNumber('expanders', 'Expander 03')).toBe(3)
  })
})

describe('setting search results', () => {
  const type = {
    label: 'Zone type',
    options: ['Guard Access (Perimeter)', 'Interior'],
  }
  const option = {
    label: 'Zone attributes 1',
    options: ['Omittable', 'Force omit'],
  }
  it('shows the matching choice for either keypad name and keeps the original field', () => {
    for (const query of [' Guard  Access ', 'perimeter', 'Guard Access (Perimeter)'])
      expect(settingResults(query, [option, type])[0]).toMatchObject({ ...type, suffix: '· Guard Access (Perimeter)' })
    expect(settingResults('Force omit', [type, option])[0]).toMatchObject({ ...option, suffix: '· Force omit' })
  })

  it('leaves unrelated, empty and field name matches unannotated', () => {
    for (const query of ['Zone type', 'not in options', ''])
      expect(settingResults(query, [type])).toEqual([type])
  })
})

describe('linked settings table', () => {
  const columns: [string, string][] = [
    ['name', 'Name'],
    ['entry_time', 'Entry'],
  ]
  it('promotes an existing column once and restores the original order on clear', () => {
    expect(settingColumns(columns, { key: 'entry_time' } as Field)).toEqual([columns[1], columns[0]])
    expect(settingColumns(columns)).toEqual([
      ['name', 'Name'],
      ['entry_time', 'Entry'],
    ])
  })
  it('shows a linked setting absent from the default table with its period label', () => {
    const field = {
      key: 'b_on',
      label: 'On at',
      section: 'Period b',
      kind: 'int',
    } as Field
    expect(settingColumns(columns, field)).toEqual([
      ['b_on', 'Period B · On at'],
      ...columns,
    ])
    expect(settingColumns(columns, { ...field, kind: 'secret' })).toEqual(columns)
  })
})
