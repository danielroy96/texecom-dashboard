import type { Resource } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { userPresetDraft } from '~/utils/settingPreview'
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
