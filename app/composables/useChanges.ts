import type { FieldValue, Item, Resource, Values } from '~/utils/types'

// Edits are staged, not sent: every change across the app collects here, the header shows how
// many, and "Review and send" shows them side by side before anything reaches the panel. Each
// item is sent with the values it had when the edit started ("expect"), so a change made at
// the keypad in the meantime is caught rather than overwritten.

export interface Change {
  resource: Resource
  number: number
  title: string
  before: Values
  after: Values
}

export interface SendResult {
  change: Change
  ok: boolean
  message: string
}

const changes = ref<Change[]>([])

// Bumped after a send saves anything, so pages showing settings read them again.
const savedAt = ref(0)

function keyOf(resource: string, number: number) {
  return `${resource}/${number}`
}

export function sameValue(a: FieldValue | undefined, b: FieldValue | undefined) {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i])
  return a === b
}

export function useChanges() {
  const { api } = useApi()

  const count = computed(() => changes.value.reduce((n, c) => n + Object.keys(c.after).length, 0))

  function find(resource: string, number: number) {
    return changes.value.find(c => keyOf(c.resource.key, c.number) === keyOf(resource, number))
  }

  /** Stage a field's new value; staging the original value again drops it. */
  function stage(resource: Resource, item: Item, title: string, field: string, value: FieldValue) {
    let change = find(resource.key, item.number)
    if (!change) {
      change = {
        resource,
        number: item.number,
        title,
        before: {},
        after: {},
      }
      changes.value.push(change)
    }
    if (sameValue(item.values[field], value)) {
      delete change.after[field]
      delete change.before[field]
    }
    else {
      change.before[field] = item.values[field]!
      change.after[field] = value
    }
    if (!Object.keys(change.after).length)
      changes.value = changes.value.filter(c => c !== change)
  }

  /** The value to show for a field: the staged one if there is one. */
  function current(resource: string, item: Item, field: string): FieldValue | undefined {
    const c = find(resource, item.number)
    return c && field in c.after
      ? c.after[field]
      : item.values[field]
  }

  function discard(change?: Change) {
    changes.value = change
      ? changes.value.filter(c => c !== change)
      : []
  }

  /** Send every staged change. Those that succeed are dropped; the rest stay, with why. */
  async function send(): Promise<SendResult[]> {
    const results: SendResult[] = []
    for (const change of [...changes.value]) {
      try {
        await api(`config/${change.resource.key}/${change.number}`, {
          method: 'PATCH',
          body: { values: change.after, expect: change.before },
        })
        results.push({ change, ok: true, message: 'Saved' })
        discard(change)
      }
      catch (err) {
        const e = err as ApiError
        const message = e.status === 409
          ? 'Changed on the panel since you started editing. Review it again.'
          : e.status === 423
            ? 'The alarm is set. Unset it, then send again.'
            : e.message
        results.push({ change, ok: false, message })
      }
    }
    if (results.some(r => r.ok))
      savedAt.value = Date.now()
    return results
  }

  return {
    changes,
    count,
    stage,
    current,
    discard,
    send,
    find,
    savedAt,
  }
}
