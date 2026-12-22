import type { Field, FieldValue, PlanItem, Schema, SnapshotDiff, Values } from './types'
import type { DiffGroup, DiffRow } from '~/components/DiffList.vue'
import { ApiError } from './errors'
import { fieldLabel, formatValue, isSecret, itemTitle, settingPlace, viewFor } from './format'

const reasons: Record<string, string> = {
  'read-only': 'Set by the panel. Read-only in the dashboard.',
  'codes off': 'Changing codes is turned off in the alarm service.',
  'no code': 'The backup has no code here. The engineer and master must always have one.',
  'unreadable': 'The backup’s value isn’t one the panel accepts.',
  'not the login': 'The panel doesn’t hold the UDL password the alarm service uses. Change it at the keypad.',
  'inapplicable': 'Does not apply to the restored settings.',
  'protected': 'Protected by the alarm service.',
}

export function comparisonRow(field: Field | undefined, key: string, before: FieldValue, after: FieldValue, secret = isSecret(field, key)): DiffRow {
  const shown = (v: FieldValue) => secret
    ? v ? 'Set' : 'Not set'
    : field
      ? formatValue(field, v)
      : String(v ?? '—')
  return {
    label: field
      ? fieldLabel(field)
      : key,
    ref: field?.ref,
    before: shown(before),
    after: shown(after),
    ...(secret
      ? {
          secret: { before, after },
        }
      : {}),
  }
}

type Change = SnapshotDiff['changes'][number] & { reason?: string, risk?: string }

export function planChanges(plan: PlanItem[]): Change[] {
  return plan.flatMap(p => Object.entries(p.values).map(([key, value]) => ({
    resource: p.resource,
    number: p.number,
    item: p.item ?? '',
    field: key,
    old: p.expect[key]!,
    new: value,
    risk: p.risks?.[key],
  })))
}

/** The same named item, values and manual references in history and a restore. */
export function comparisonGroups(changes: Change[], schema: Schema | null): DiffGroup[] {
  const groups = new Map<string, DiffGroup>()
  for (const c of changes) {
    const key = `${c.resource}/${c.number}`
    const resource = schema?.resources.find(r => r.key === c.resource)
    const field = resource?.fields.find(f => f.key === c.field)
    let group = groups.get(key)
    if (!group) {
      const values: Values = c.item
        ? { name: c.item }
        : {}
      group = {
        key,
        title: resource
          ? itemTitle(resource, c.number, values)
          : viewFor(c.resource).title(c.number, values),
        rows: [],
      }
      groups.set(key, group)
    }
    const row = comparisonRow(field, c.field, c.old, c.new)
    if (field && resource)
      row.to = settingPlace(resource, field, c.number).to
    if (c.reason)
      row.note = reasons[c.reason] ?? 'Not verified for this panel. Check the setting at the keypad.'
    if (c.risk)
      row.risk = c.risk
    group.rows.push(row)
  }
  // A single setting gets a Settings action. For multiple changes each
  // label opens its own field, which can belong to a different topic.
  for (const group of groups.values()) {
    const [first] = group.rows
    if (first && group.rows.length === 1) {
      group.to = first.to
      first.to = undefined
    }
  }
  return [
    ...groups.values(),
  ]
}

/**
 * The user codes a restore's later parts will write, by user number, so the service doesn't take
 * two users swapping codes for a clash.
 */
export function codesToCome(plan: PlanItem[]): Record<string, string> {
  return Object.fromEntries(plan.flatMap(({ resource, number, values }) =>
    resource === 'users' && typeof values.code === 'string'
      ? [
          [
            String(number),
            values.code,
          ],
        ]
      : []))
}

/** Filter whole items. A restore includes every listed field in a selected item. */
export function matchingGroups(groups: DiffGroup[], search: string) {
  const q = search.toLowerCase().trim()
  if (!q)
    return groups
  return groups.filter(g => g.title.toLowerCase().includes(q)
    || g.rows.some(row => [
      row.label,
      row.ref,
      row.before,
      row.after,
      row.risk,
      row.note,
    ]
      .some(text => text?.toLowerCase().includes(q))))
}

/** The review takes the original writes in the order in which they will be undone. */
export function undoGroups(changes: DiffGroup[]): DiffGroup[] {
  return changes.map(group => ({
    ...group,
    rows: group.rows.map(row => ({
      ...row,
      before: row.after,
      after: row.before,
      ...(row.secret
        ? {
            secret: { before: row.secret.after, after: row.secret.before },
          }
        : {}),
    })),
  }))
}

/** A stopped group undo reports done: [{ undone: [write IDs] }]. */
export function undoneCount(err: unknown) {
  const first = err instanceof ApiError && Array.isArray(err.data.done)
    ? err.data.done[0]
    : null
  return Array.isArray(first?.undone)
    ? first.undone.length
    : 0
}
