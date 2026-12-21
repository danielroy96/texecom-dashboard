import type { Field } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { settingColumns, settingResults } from '~/utils/settingSearch'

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
