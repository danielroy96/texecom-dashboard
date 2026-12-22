import type { Field, FieldValue, Preset, Resource, Values } from './types'
import { applies, formatValue, sameValue } from './format'
import { messageReading, twoLineMessage } from './panelText'

export function reviewValue(resource: string, field: Field | undefined, value: FieldValue | undefined) {
  if (!field)
    return String(value)
  return twoLineMessage(resource, field)
    ? messageReading(value)
    : formatValue(field, value)
}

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

// Output types share a byte. A change of group can leave a number that
// is not a choice in the new group. Never silently select the first type.
export function outputChoice(resource: Resource, values: Values) {
  if (resource.key !== 'outputs')
    return
  const field = resource.fields.find(f => f.kind === 'enum' && f.when?.field === 'group' && applies(f, values))
  if (!field)
    return
  const option = field.options?.find(o => o.value === values[field.key])
  return { field, option }
}

export function outputDraft(resource: Resource, values: Values, draft?: Values) {
  if (!draft)
    return
  const choice = outputChoice(resource, values)
  if (!('group' in draft) && !(choice && choice.field.key in draft))
    return
  const group = resource.fields.find(f => f.key === 'group')
  if (!group)
    return
  const label = formatValue(group, values.group)
  if (!choice)
    return label
  if (!choice.option)
    return `Choose ${choice.field.label.toLowerCase()}`
  const type = choice.option.label
  return type.startsWith(label)
    ? type
    : `${label} · ${type}`
}
