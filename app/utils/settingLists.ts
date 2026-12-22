import type { Resource } from './types'
import { resourceLabel, sections, viewFor } from './format'

export interface SettingSection {
  label: string
  description: string
  icon?: string
  target: string
  count: number
  menu?: string
}

export function settingSectionID(resource: string, name: string) {
  return `section-${resource}-${encodeURIComponent(name)}`
}

export function settingSections(resource: Resource, included?: string[], keypadOrder = false) {
  const fields = included
    ? resource.fields.filter(f => included.includes(f.section ?? ''))
    : resource.fields
  const groups = sections(fields, keypadOrder)
  return groups.filter(g => g.name).map((group): SettingSection => {
    const count = group.fields.length
    const total = count === 1
      ? '1 setting'
      : `${count} settings`
    const single = included && groups.length === 1
    return {
      label: single && count === 1
        ? group.fields[0]!.label
        : group.name,
      description: !included
        ? total
        : `${resourceLabel(resource)} · ${total}`,
      icon: included
        ? viewFor(resource.key).icon
        : undefined,
      menu: included
        ? resourceLabel(resource)
        : undefined,
      target: single
        ? `list-${resource.key}`
        : settingSectionID(resource.key, group.name),
      count,
    }
  })
}
