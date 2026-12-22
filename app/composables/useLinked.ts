import type { Field, FieldLink, FieldOption, FieldValue } from '~/utils/types'

// Values of settings that other settings point at: the names behind an option (area A's text)
// and the setting that decides whether one is used at all. Follow shared
// reads, including Read again and panel changes, without a second cache.
export function useLinked() {
  const config = useConfig()
  const { current, savedAt } = useChanges()
  const requested = new Map<string, number>()

  /** The linked setting's value (staged if changed), or undefined until it's been read. */
  function value(link: FieldLink): FieldValue | undefined {
    // Ask once per resource after a send. Colada shares any pending read.
    // A missing optional name must not prevent the field being edited.
    if (requested.get(link.resource) !== savedAt.value) {
      requested.set(link.resource, savedAt.value)
      void config.items(link.resource).catch(() => {})
    }
    const item = config.cachedItems(link.resource)?.find(i => i.number === link.number)
    return item
      ? current(link.resource, item, link.field)
      : undefined
  }

  /** Include the name assigned on this panel, for example “A · Downstairs”. */
  function optionLabel(field: Field, option: FieldOption) {
    const link = field.option_names?.[String(option.value)]
    const name = link && value(link)
    return typeof name === 'string' && name.trim()
      ? `${option.label} · ${name.trim()}`
      : option.label
  }

  // Enum readings use the same name as the picker. Keep stored values that
  // aren't in this panel's list visible, even if their name is unavailable.
  function reading(field: Field, v: FieldValue | undefined) {
    const option = field.kind === 'enum' && field.option_names && field.options?.find(o => o.value === v)
    return option
      ? optionLabel(field, option)
      : formatValue(field, v)
  }

  return { value, optionLabel, reading }
}
