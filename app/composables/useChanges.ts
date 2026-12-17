import type { FieldValue, Item, Resource, Values } from '~/utils/types'
import { sameValue } from '~/utils/format'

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

// Staged changes survive a reload of the tab (sessionStorage: this tab only, gone when it
// closes; they hold settings, never codes). Closing the tab or leaving the app with changes
// unsent asks first. Signing out discards them.
const STORE = 'texecom-dashboard-changes'
let kept = false
function keep() {
  if (kept || !import.meta.client)
    return
  kept = true
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) ?? '[]')
    if (Array.isArray(saved))
      changes.value = saved
  }
  catch {
    sessionStorage.removeItem(STORE)
  }
  watch(changes, c => c.length
    ? sessionStorage.setItem(STORE, JSON.stringify(c))
    : sessionStorage.removeItem(STORE), { deep: true })
  window.addEventListener('beforeunload', (e) => {
    if (changes.value.length)
      e.preventDefault()
  })
}

function keyOf(resource: string, number: number) {
  return `${resource}/${number}`
}

export function useChanges() {
  const { api } = useApi()
  keep()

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

  /** Whether a staged change touches a risky field: sending it needs confirmRisk. */
  const risky = computed(() => changes.value.some(c => Object.keys(c.after)
    .some(k => c.resource.fields.find(f => f.key === k)?.risk)))

  /**
   * Send every staged change. Those that succeed are dropped; the rest stay, with why.
   * confirmRisk accepts the risk of any risky setting among them (the service refuses otherwise).
   */
  async function send(confirmRisk = false): Promise<SendResult[]> {
    const results: SendResult[] = []
    for (const change of [...changes.value]) {
      try {
        await api(`config/${change.resource.key}/${change.number}`, {
          method: 'PATCH',
          body: { values: change.after, expect: change.before, confirm_risk: confirmRisk },
        })
        results.push({ change, ok: true, message: 'Saved' })
        discard(change)
      }
      catch (err) {
        const status = err instanceof ApiError
          ? err.status
          : 0
        const message = status === 409
          ? 'Changed on the panel since you started editing. Review it again.'
          : status === 423
            ? 'The alarm is armed. Disarm it, then send again.'
            : explainError(err)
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
    risky,
    stage,
    current,
    discard,
    send,
    find,
    savedAt,
  }
}
