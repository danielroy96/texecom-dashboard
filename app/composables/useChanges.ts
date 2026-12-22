import type { FieldValue, Item, Resource, Values } from '~/utils/types'
import { packDrafts, unpackDrafts } from '~/utils/draftStorage'
import { ApiError, errorCode, explainError } from '~/utils/errors'
import { applies, sameValue } from '~/utils/format'
import { panelTextError, twoLineMessage } from '~/utils/panelText'
import { outputChoice } from '~/utils/settingPreview'

// Edits are staged, not sent: every change across the app collects here, the header shows how
// many, and "Review and send" shows them side by side before anything reaches the panel. Each
// item is sent with the values it had when the edit started ("expect"), so a change made at
// the keypad in the meantime is caught rather than overwritten.

export interface Change {
  resource: Resource
  number: number
  title: string
  observed?: Values
  dependencies?: Values
  failure?: string
  before: Values
  after: Values
}

// Older saved drafts can contain a single part of a date. Keep the
// per-field review for those until the user chooses a complete date.
export function wholeHoliday(change: Change) {
  return change.resource.key === 'holidays' && ['day', 'month', 'year'].every(k => k in change.before && k in change.after)
}

export interface SendResult {
  change: Change
  ok: boolean
  message: string
}

const sending = ref(false)
const progress = ref<Record<string, 'Waiting' | 'Sending' | 'Saved' | 'Failed' | 'Not sent'>>({})
const changes = ref<Change[]>([])

// Bumped after a send saves anything, so pages showing settings read them again.
const savedAt = ref(0)

// Staged changes survive a reload of the tab (sessionStorage: this tab only, gone when it
// closes; they hold settings, never codes). Closing the tab or leaving the app with changes
// unsent asks first. Signing out discards them.
const STORE = 'texecom-dashboard-changes'
const volatileDrafts = ref(false)
let kept = false
function removeSaved() {
  try {
    sessionStorage.removeItem(STORE)
  }
  catch {
    // The browser may deny access to session storage altogether.
  }
}
function keep() {
  if (kept || !import.meta.client)
    return
  kept = true
  try {
    const saved = sessionStorage.getItem(STORE)
    if (saved)
      changes.value = unpackDrafts(saved)
  }
  catch {
    removeSaved()
  }
  watch(() => changes.value.length
    ? packDrafts(changes.value)
    : '', (saved) => {
    try {
      if (saved)
        sessionStorage.setItem(STORE, saved)
      else
        removeSaved()
      volatileDrafts.value = false
    }
    catch {
      // A full store must not bring an older set of edits back on reload.
      removeSaved()
      volatileDrafts.value = true
    }
  })
  window.addEventListener('beforeunload', (e) => {
    if (changes.value.length)
      e.preventDefault()
  })
}

function keyOf(resource: string, number: number) {
  return `${resource}/${number}`
}

export function conflicts(c: Change) {
  return Object.keys(c.before).filter(k => c.observed && k in c.observed && !sameValue(c.observed[k], c.before[k]))
}

// Conditional settings can become invalid even when their own bytes haven't
// changed. Output types also share a number whose meaning depends on the group.
function dependencies(resource: Resource, values: Values) {
  const result: Values = {}
  for (const field of resource.fields) {
    const condition = field.when ?? field.exclude_when
    if (condition && condition.field in values)
      result[condition.field] = values[condition.field]!
    if (resource.key === 'outputs' && field.when?.field === 'group' && field.kind === 'enum' && field.key in values)
      result[field.key] = values[field.key]!
  }
  return result
}

export function missingOutputType(c: Change) {
  const values = {
    ...c.dependencies,
    ...c.after,
  }
  const choice = outputChoice(c.resource, values)
  if (choice?.field.writable && !choice.option && ('group' in c.after || choice.field.key in c.after))
    return choice.field
}

function observe(change: Change, values: Values) {
  const next = dependencies(change.resource, values)
  if (Object.keys(next).some(k => !sameValue(next[k], change.dependencies?.[k])))
    change.dependencies = next

  const keys = Object.keys(change.before)
  if (!keys.some(k => !sameValue(change.before[k], values[k]))) {
    if (change.observed) {
      change.observed = undefined
      change.failure = undefined
    }
    return
  }
  if (keys.some(k => !sameValue(change.observed?.[k], values[k])))
    change.observed = Object.fromEntries(keys.map(k => [k, values[k]!]))
  // A fresh read can confirm a write whose reply never reached the dashboard.
  if (keys.every(k => sameValue(change.after[k], values[k])))
    change.failure = undefined
}

/** Already at the requested value, for example after a lost reply. */
export function onPanel(change: Change, field: string) {
  const keys = wholeHoliday(change)
    ? Object.keys(change.after)
    : [field]
  return keys.every(k => sameValue(change.after[k], change.observed?.[k]))
}

/**
 * A read of the panel's own values (not a stale cached one): a staged change whose item now holds
 * something else than when the edit started is marked, as a refused send marks it, so Review
 * shows what's on the panel now and asks which to keep before anything is sent.
 */
export function notePanelValues(resource: string, items: Item[]) {
  if (sending.value)
    return
  for (const change of changes.value) {
    if (change.resource.key !== resource)
      continue
    const item = items.find(i => i.number === change.number)
    if (item)
      observe(change, item.values)
  }
}

export function textIssues(c: Change) {
  return c.resource.fields.flatMap((field) => {
    const value = c.after[field.key]
    if (field.kind !== 'text' || typeof value !== 'string')
      return []
    const error = panelTextError(value, field.size, twoLineMessage(c.resource.key, field))
    return error
      ? [
          { field, error },
        ]
      : []
  })
}

export function inactiveKeys(c: Change) {
  const values = {
    ...c.dependencies,
    ...c.after,
  }
  return c.resource.fields.filter((f) => {
    const condition = f.when ?? f.exclude_when
    return f.key in c.after && condition && condition.field in values && !applies(f, values)
  }).map(f => f.key)
}

/** Keep the reasons shown in Review in step with the checks that block a send. */
export function reviewIssue(change: Change) {
  const keys = conflicts(change)
  const inactive = inactiveKeys(change)
  const invalid = textIssues(change)
  const missing = missingOutputType(change)
  if (!keys.length && !inactive.length && !invalid.length && !missing)
    return
  return {
    change,
    fields: change.resource.fields.filter(f => keys.includes(f.key)).slice(0, wholeHoliday(change)
      ? 1
      : undefined),
    inactive,
    invalid,
    missing,
  }
}

function recordFailure(change: Change, err: unknown) {
  const { status, data } = err instanceof ApiError
    ? err
    : { status: 0, data: {} as Record<string, unknown> }
  const current = data.current as Item | undefined
  if (status === 409 && current?.values) {
    observe(change, current.values)
    change.failure = undefined
    return { message: 'Review the current panel values.', pause: false }
  }

  const code = errorCode(err)
  const pause = !status || status >= 500 || [401, 403, 408, 423, 429].includes(status)
    || code === 'busy' || code === 'snapshot_due' || code === 'not_unset'
  const written = Array.isArray(data.written)
    ? data.written.filter((k): k is string => typeof k === 'string' && k in change.after)
    : []
  if (written.length) {
    // The service verified these addresses before a later write or read failed.
    // Keep them visible for review, but never resend them as unconfirmed edits.
    const observed = { ...change.before }
    for (const k of written)
      observed[k] = change.after[k]!
    change.observed = observed
    change.failure = 'The service confirmed part of this item before the request failed. Check the panel values before sending again.'
  }
  else {
    change.failure = status === 423
      ? 'Sending stopped. Every area must be disarmed before settings can change.'
      : explainError(err)
  }
  return { message: change.failure, pause }
}

export function useChanges() {
  const { api } = useApi()
  keep()

  const count = computed(() => changes.value.reduce((n, c) => n + (wholeHoliday(c)
    ? 1
    : Object.keys(c.after).length), 0))

  function find(resource: string, number: number) {
    return changes.value.find(c => keyOf(c.resource.key, c.number) === keyOf(resource, number))
  }

  function discardField(change: Change, field: string) {
    if (sending.value)
      return
    if (wholeHoliday(change)) {
      discard(change)
      return
    }
    delete change.after[field]
    delete change.before[field]
    if (change.observed)
      delete change.observed[field]
    if (!conflicts(change).length)
      change.failure = undefined
    if (!Object.keys(change.after).length)
      discard(change)
  }

  /** Undoing a bulk edit can restore a prior draft with its original expectation. */
  function stage(resource: Resource, item: Item, title: string, field: string, value: FieldValue, prior?: FieldValue) {
    if (sending.value)
      return
    let change = find(resource.key, item.number)
    if (sameValue(prior ?? item.values[field], value)) {
      if (change)
        discardField(change, field)
      return
    }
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
    change.dependencies = dependencies(resource, item.values)
    change.failure = undefined
    if (prior !== undefined) {
      change.before[field] = prior
      if (!sameValue(prior, item.values[field]))
        change.observed = { ...change.observed, [field]: item.values[field]! }
    }
    change.before[field] ??= item.values[field]!
    change.after[field] = value
  }

  // A holiday is a single packed value. Compare all three parts on send,
  // so a concurrent month edit cannot silently move a day to another month.
  function stageHoliday(resource: Resource, item: Item, after: { day: number, month: number, year: number }) {
    if (sending.value || resource.key !== 'holidays')
      return
    const existing = find(resource.key, item.number)
    const before = Object.fromEntries(Object.keys(after).map(k => [k, existing?.before[k] ?? item.values[k]!]))
    if (Object.keys(after).every(k => sameValue(item.values[k], (after as Values)[k]))) {
      if (existing)
        discard(existing)
      return
    }
    if (existing) {
      existing.before = before
      existing.after = after
      if (existing.observed) {
        existing.observed = {
          ...before,
          ...existing.observed,
        }
      }
      existing.failure = undefined
    }
    else {
      changes.value.push({
        resource,
        number: item.number,
        title: `Holiday ${item.number}`,
        before,
        after,
      })
    }
  }

  /** The value to show for a field: the staged one if there is one. */
  function current(resource: string, item: Item, field: string): FieldValue | undefined {
    const c = find(resource, item.number)
    return c && field in c.after
      ? c.after[field]
      : item.values[field]
  }

  function effective(resource: string, item: Item): Values {
    return {
      ...item.values,
      ...find(resource, item.number)?.after,
    }
  }

  function resolveConflict(change: Change, key: string, keepMine: boolean) {
    if (!change.observed || sending.value)
      return
    if (wholeHoliday(change)) {
      if (!keepMine || onPanel(change, key))
        discard(change)
      else
        change.before = change.observed
      change.observed = undefined
      change.failure = undefined
      savedAt.value = Date.now()
      return
    }
    if (keepMine && !sameValue(change.after[key], change.observed[key])) {
      change.before[key] = change.observed[key]!
    }
    else {
      delete change.before[key]
      delete change.after[key]
    }
    if (!Object.keys(change.after).length)
      discard(change)
    if (!conflicts(change).length) {
      change.observed = undefined
      change.failure = undefined
    }
    savedAt.value = Date.now()
  }

  function discard(change?: Change) {
    if (sending.value)
      return
    changes.value = change
      ? changes.value.filter(c => c !== change)
      : []
  }

  const issues = computed(() => {
    const result = new Map<string, NonNullable<ReturnType<typeof reviewIssue>>>()
    for (const change of changes.value) {
      const issue = reviewIssue(change)
      if (issue)
        result.set(keyOf(change.resource.key, change.number), issue)
    }
    return result
  })
  const blocked = computed(() => !!issues.value.size)

  /** Whether a staged change touches a risky field: sending it needs confirmRisk. */
  const risky = computed(() => changes.value.some(c => Object.keys(c.after)
    .some(k => c.resource.fields.find(f => f.key === k)?.risk)))

  /**
   * Send every staged change. Those that succeed are dropped; the rest stay, with why.
   * confirmRisk accepts the risk of any risky setting among them (the service refuses otherwise).
   */
  async function send(confirmRisk = false, canContinue = () => true): Promise<SendResult[]> {
    if (sending.value || !changes.value.length || (risky.value && !confirmRisk) || blocked.value)
      return []
    const results: SendResult[] = []
    const queue = changes.value.map(change => ({
      change,
      key: keyOf(change.resource.key, change.number),
      body: JSON.parse(JSON.stringify({ values: change.after, expect: change.before, confirm_risk: confirmRisk })),
    }))
    sending.value = true
    progress.value = Object.fromEntries(queue.map(q => [q.key, 'Waiting']))
    try {
      for (const { change, key, body } of queue) {
        if (!changes.value.includes(change) || !canContinue())
          break // signed out, offline or an area is no longer disarmed
        progress.value[key] = 'Sending'
        try {
          await api(`config/${key}`, { method: 'PATCH', body, retry: 0 })
          progress.value[key] = 'Saved'
          results.push({ change, ok: true, message: 'Saved' })
          changes.value = changes.value.filter(c => c !== change)
        }
        catch (err) {
          progress.value[key] = 'Failed'
          const { message, pause } = recordFailure(change, err)
          results.push({ change, ok: false, message })
          if (pause)
            break
        }
      }
    }
    finally {
      for (const { key } of queue) {
        if (progress.value[key] === 'Waiting')
          progress.value[key] = 'Not sent'
      }
      sending.value = false
      if (results.some(r => r.ok || r.change.observed))
        savedAt.value = Date.now()
    }
    return results
  }

  return {
    changes,
    volatileDrafts,
    sending,
    progress,
    effective,
    blocked,
    issues,
    resolveConflict,
    count,
    risky,
    stage,
    stageHoliday,
    current,
    discard,
    discardField,
    clearOnSignOut: () => { changes.value = [] },
    send,
    find,
    savedAt,
  }
}
