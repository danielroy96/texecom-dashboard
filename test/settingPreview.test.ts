import type { Resource } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { outputChoice, outputDraft, userPresetDraft } from '~/utils/settingPreview'
import { settingNumber } from '~/utils/settingSearch'

describe('user settings', () => {
  const resource = {
    key: 'users',
    presets: [
      {
        name: 'Standard',
        help: '',
        values: {
          options_1: [1, 3],
          config: [1],
        },
      },
    ],
  } as Resource
  const values = {
    type: 'Manager',
    options_1: [1, 3],
    config: [1],
  }

  it('recognises user zero and keeps the name search available', () => {
    expect(settingNumber('users', 'User 0')).toBe(0)
    expect(settingNumber('users', '#02')).toBe(2)
    expect(settingNumber('users', 'Engineer')).toBeUndefined()
  })
  it('only previews changes to options that determine a type', () => {
    expect(userPresetDraft(resource, values)).toBeUndefined()
    expect(userPresetDraft(resource, values, {
      areas: [2],
    })).toBeUndefined()
    expect(userPresetDraft(resource, values, {
      config: [1],
    })).toBe('Standard')
    expect(userPresetDraft(resource, { ...values, config: [] }, { config: [] })).toBe('Edited options')
  })
})

describe('output type previews', () => {
  const resource = {
    key: 'outputs',
    fields: [
      {
        key: 'group',
        kind: 'enum',
        options: [
          { value: 0, label: 'Not used' },
          { value: 2, label: 'Area' },
          { value: 3, label: 'Zone' },
        ],
      },
      {
        key: 'area_type',
        label: 'Area type',
        kind: 'enum',
        when: { field: 'group', equals: 2 },
        options: [
          { value: 28, label: 'Bell SAB' },
        ],
      },
      {
        key: 'zone_group',
        label: 'Zone group',
        kind: 'enum',
        when: { field: 'group', equals: 3 },
        options: [
          { value: 0, label: 'Zone group 1' },
        ],
      },
    ],
  } as Resource
  const values = { group: 3, area_type: 28, zone_group: 28 }

  it('uses the new group’s options and prompts for a missing type', () => {
    expect(outputChoice(resource, values)?.field.key).toBe('zone_group')
    expect(outputDraft(resource, values, { group: 3 })).toBe('Choose zone group')
    expect(outputDraft(resource, { ...values, zone_group: 0 }, { group: 3, zone_group: 0 })).toBe('Zone group 1')
    expect(outputDraft(resource, { ...values, group: 2 }, { area_type: 28 })).toBe('Area · Bell SAB')
  })

  it('leaves saved summaries alone for unrelated changes and supports groups without a picker', () => {
    expect(outputDraft(resource, values)).toBeUndefined()
    expect(outputDraft(resource, values, {
      attributes: [1],
    })).toBeUndefined()
    expect(outputDraft(resource, { group: 0 }, { group: 0 })).toBe('Not used')
  })
})
