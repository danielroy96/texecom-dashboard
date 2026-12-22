import type { Field, Resource } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { matches, sections } from '~/utils/format'
import { settingSectionID, settingSections } from '~/utils/settingLists'

function choice(key: string, section: string, ref: string): Field {
  return {
    key,
    section,
    ref,
    label: key,
    kind: 'int',
    writable: true,
    size: 1,
    status: 'verified',
  }
}
const list: Resource = {
  key: 'system_timers',
  label: 'System timers',
  count: 1,
  first: 1,
  fields: [
    choice('delay', 'Bell times', 'System timers 01'),
    choice('duration', 'Bell times', 'System timers 02'),
    choice('fire', 'Bell times', 'System timers 30'),
    choice('settle', 'Arming', 'System timers 00'),
  ],
}

describe('settings lists', () => {
  it('distinguishes keypad menu references from an unrelated cross-reference in help', () => {
    const f = { ...list.fields[0]!, help: 'Follow System config option 05.' }
    for (const query of [
      'timer 1',
      'System timers 01',
      'Timers #1',
      '#01',
      '01',
    ])
      expect(matches(f, query)).toBe(true)
    for (const query of [
      'System config option 05',
      '05',
      'Config 1',
      'Area option 1',
    ])
      expect(matches(f, query)).toBe(false)
    expect(matches(choice('bell', 'Bells', 'System config 05'), 'Config 5')).toBe(true)
    expect(matches(choice('lid', 'Tamper', 'Area options 05'), 'area option 5')).toBe(true)
    expect(matches(f, 'follow')).toBe(true)
  })

  it('offers keypad order without mutating the schema or dropping unnumbered settings', () => {
    const fields = [
      ...list.fields,
      choice('hardware', 'Monitor hardware', 'Monitor hardware'),
    ]
    const sorted = sections(fields, true)
    expect(sorted.map(section => section.name)).toEqual(['System timers 00–02', 'System timers 30', 'Monitor hardware'])
    expect(sorted.flatMap(s => s.fields.map(f => f.key))).toEqual([
      'settle',
      'delay',
      'duration',
      'fire',
      'hardware',
    ])
    expect(sections(fields).map(s => s.name)).toEqual(['Bell times', 'Arming', 'Monitor hardware'])
  })

  it('links topic headings and full lists to their rendered sections', () => {
    const groups = settingSections(list)
    expect(groups[0]).toMatchObject({
      label: 'Bell times',
      count: 3,
      target: settingSectionID(list.key, 'Bell times'),
    })
    expect(settingSections(list, ['Arming'])).toMatchObject([
      {
        label: 'settle',
        menu: 'System timers',
        target: 'list-system_timers',
        count: 1,
      },
    ])
    expect(settingSections(list, undefined, true).map(g => g.count)).toEqual([3, 1])
  })
})
