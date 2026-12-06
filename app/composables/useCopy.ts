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
  const { stage, current } = useChanges()

  /** The fields that can be copied: writable, not text, and applying to this item. */
  function copyable(resource: Resource, item: Item) {
    return resource.fields.filter(f => f.writable && f.kind !== 'text' && applies(f, item.values))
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

  /** Stages the copied values on this item; returns how many settings that changes. */
  function paste(resource: Resource, item: Item, title: string) {
    const c = clipboard.value
    if (!c || !canPaste(resource, item))
      return 0
    let n = 0
    for (const f of copyable(resource, item)) {
      if (!(f.key in c.values))
        continue
      const v = c.values[f.key]!
      if (!sameValue(current(resource.key, item, f.key), v))
        n++
      stage(resource, item, title, f.key, v)
    }
    return n
  }

  return { clipboard, copy, canPaste, paste }
}
