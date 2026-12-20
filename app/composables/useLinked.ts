import type { Field, FieldLink, FieldOption, FieldValue, Item } from '~/utils/types'

// Values of settings that other settings point at: the names behind an option (area A's text)
// and the setting that decides whether one is used at all. Read once per resource and kept until
// a send saves something; staged changes count, so a note follows an edit before it's sent.

const cache = ref<Record<string, Item[]>>({})
const asked = new Set<string>()

export function useLinked() {
  const { api } = useApi()
  const { current, savedAt } = useChanges()

  watch(savedAt, () => {
    asked.clear()
    cache.value = {}
  })

  function load(resource: string) {
    if (asked.has(resource))
      return
    asked.add(resource)
    api<{ items: Item[] }>(`config/${resource}`)
      .then(res => (cache.value = { ...cache.value, [resource]: res.items }))
      .catch(() => (cache.value = { ...cache.value, [resource]: [] }))
  }

  /** The linked setting's value (staged if changed), or undefined until it's been read. */
  function value(link: FieldLink): FieldValue | undefined {
    const items = cache.value[link.resource]
    if (!items) {
      load(link.resource)
      return undefined
    }
    const item = items.find(i => i.number === link.number)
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

  return { value, optionLabel }
}
