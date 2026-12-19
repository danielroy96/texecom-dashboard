import type { FieldValue, Item, Resource } from '~/utils/types'

// Copy and paste between items of the same kind (zone to zone, area to area), like Wintex's
// right-click copy and the keypad's Chime/Part keys. Pasting stages the copied settings on the
// other item, so they go through "Review and send" like any edit. Text (names) isn't copied:
// two zones with one name help nobody.

interface Clipboard {
  resource: string
  from: number
  title: string
  values: Record<string, FieldValue>
}

const clipboard = ref<Clipboard | null>(null)

export function useCopy() {
  const { stage, current, effective } = useChanges()

  /** The fields that can be copied: writable, not text, and applying to this item. */
  function copyable(resource: Resource, item: Item) {
    return resource.fields.filter(f => f.writable && f.kind !== 'text' && f.kind !== 'secret' && applies(f, effective(resource.key, item)))
  }

  function copy(resource: Resource, item: Item, title: string) {
    const values: Record<string, FieldValue> = {}
    for (const f of copyable(resource, item)) {
      const v = current(resource.key, item, f.key)
      if (v !== undefined)
        values[f.key] = v
    }
    clipboard.value = {
      resource: resource.key,
      from: item.number,
      title,
      values,
    }
  }

  /** What would be pasted onto this item: nothing from itself or from another kind of item. */
  function canPaste(resource: Resource, item: Item) {
    const c = clipboard.value
    return !!c && c.resource === resource.key && c.from !== item.number
  }

  function preview(resource: Resource, item: Item) {
    const c = clipboard.value
    if (!c || !canPaste(resource, item))
      return []
    const target = {
      ...effective(resource.key, item),
      ...c.values,
    }
    return resource.fields.flatMap((f) => {
      const v = c.values[f.key]
      const before = current(resource.key, item, f.key)
      return f.writable && v !== undefined && applies(f, target) && !sameValue(before, v)
        ? [
            { field: f, before, value: v },
          ]
        : []
    })
  }

  function paste(resource: Resource, item: Item, title: string) {
    const plan = preview(resource, item)
    for (const p of plan) stage(resource, item, title, p.field.key, p.value)
    return plan.length
  }

  return {
    clipboard,
    copy,
    canPaste,
    paste,
    preview,
  }
}
