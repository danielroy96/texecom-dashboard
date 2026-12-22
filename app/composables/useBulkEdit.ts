import type { FieldValue, Item, Resource, Values } from '~/utils/types'
import { itemTitle, sameValue } from '~/utils/format'
import { useChanges } from './useChanges'

/** One opening of the drawer. Panel reads can reorder or replace the rows at any time. */
export function useBulkEdit(resource: Resource, items: () => Item[]) {
  const { effective, find, stage, discardField } = useChanges()
  const records = computed(() => items().map(item => effective(resource.key, item)))
  // Compare drafts, not the panel values. Undo must never copy an older panel
  // reading into a new draft, or erase an unrelated edit in the same row.
  const previous = new Map<number, { before: Values, after: Values }>()
  for (const item of items()) {
    const draft = find(resource.key, item.number)
    if (draft) {
      previous.set(item.number, {
        before: { ...draft.before },
        after: { ...draft.after },
      })
    }
  }
  const touched = ref(new Set<string>())
  const affected = computed(() => {
    const result = new Map<string, Item[]>()
    for (const item of items()) {
      const draft = find(resource.key, item.number)
      const prior = previous.get(item.number)
      for (const key of touched.value) {
        if (!sameValue(draft?.after[key], prior?.after[key])) {
          const list = result.get(key) ?? []
          list.push(item)
          result.set(key, list)
        }
      }
    }
    return result
  })

  function set(key: string, value: (current: FieldValue | undefined) => FieldValue) {
    const rows = records.value
    items().forEach((item, i) => {
      const current = rows[i]?.[key]
      const next = value(current)
      if (!sameValue(current, next)) {
        touched.value.add(key)
        stage(resource, item, itemTitle(resource, item.number, item.values), key, next)
      }
    })
  }

  function undo(field?: string) {
    for (const [key, rows] of affected.value) {
      if (field && key !== field)
        continue
      for (const item of rows) {
        const prior = previous.get(item.number)
        if (prior && key in prior.after) {
          stage(resource, item, itemTitle(resource, item.number, item.values), key, prior.after[key]!, prior.before[key])
        }
        else {
          const draft = find(resource.key, item.number)
          if (draft)
            discardField(draft, key)
        }
      }
    }
  }

  return { records, affected, set, undo }
}
