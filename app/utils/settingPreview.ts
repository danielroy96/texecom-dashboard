import type { Preset, Resource, Values } from './types'
import { sameValue } from './format'

export function matchingPreset(presets: Preset[], values: Values) {
  return presets.find(p => Object.entries(p.values).every(([k, v]) => sameValue(values[k], v)))?.name
}

// The service calculates the saved type. A draft can match a preset,
// but the list of assignable presets does not cover every panel type.
export function userPresetDraft(resource: Resource, values: Values, draft?: Values) {
  const presets = resource.presets
  if (!draft || !presets?.some(p => Object.keys(p.values).some(k => k in draft)))
    return
  return matchingPreset(presets, values) ?? 'Edited options'
}
