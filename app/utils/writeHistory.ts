import type { Schema, WriteEntry } from './types'
import type { DiffGroup, DiffRow } from '~/components/DiffList.vue'
import { comparisonRow } from './comparisons'
import { fieldLabel, formatTime, isSecret, itemTitle, settingPlace, viewFor } from './format'

export type WriteFilter = 'all' | 'available' | 'restores' | 'undone' | 'failed'
export interface JournalItem {
  id: number
  date: string
  by: string
  change: DiffGroup
  icon: string
  group?: string
  undoOf?: number
  /** A code, tag or password: its values show only when asked for. */
  secret: boolean
  result?: WriteEntry['result']
  failure?: string
  undoneBy?: number
  undoUnconfirmed: boolean
  canUndo: boolean
}

// An older journal can contain only bytes, for example when the service
// didn't have a memory map. Only show readable ASCII as text.
function bytes(hex: string) {
  const b = hex?.match(/../g)?.map(x => Number.parseInt(x, 16)) ?? []
  return b.length && b.every(c => c >= 0x20 && c < 0x7F)
    ? `“${String.fromCharCode(...b).trimEnd()}”`
    : hex || '—'
}

/** The timeline needs only the item name, without decoding or searching any field values. */
export function journalTitle(w: WriteEntry, schema: Schema | null) {
  const resource = schema?.resources.find(r => r.key === w.resource)
  return resource
    ? itemTitle(resource, w.number, {})
    : viewFor(w.resource).title(w.number, {})
}

export function journalItems(writes: WriteEntry[], schema: Schema | null): JournalItem[] {
  // A refused undo leaves the original change in place. Older journal
  // entries might not have a result. The service skips those undos too.
  const undone = new Map<number, WriteEntry>()
  for (const w of writes) {
    if (w.undo_of && w.result !== 'failed' && !undone.has(w.undo_of))
      undone.set(w.undo_of, w)
  }

  return writes.map((w) => {
    const resource = schema?.resources.find(r => r.key === w.resource)
    const getField = (key: string) => resource?.fields.find(f => f.key === key)
    const keys = [
      ...new Set([
        ...(w.fields ?? []),
        ...Object.keys(w.values ?? {}),
      ]),
    ]
    const secret = !!w.secret || keys.some(k => isSecret(getField(k), k))
    // A code set before the service kept them (or one it's told to protect) has no bytes.
    const kept = !!w.new
    const rows: DiffRow[] = []
    const change: DiffGroup = {
      key: String(w.id),
      title: journalTitle(w, schema),
      rows,
    }

    if (kept || !secret) {
      for (const [key, values] of Object.entries(w.values ?? {})) {
        const f = getField(key)
        const row = comparisonRow(f, key, values.old, values.new, secret)
        row.risk = f?.risk
        if (resource && f)
          row.to = settingPlace(resource, f, w.number).to
        rows.push(row)
      }
      if (!rows.length) {
        const labels = keys.map((k) => {
          const f = getField(k)
          return f
            ? fieldLabel(f)
            : k
        })
        rows.push({
          label: labels.join(', ') || 'Configuration bytes',
          ...(secret
            ? {
                before: 'Set',
                after: 'Set',
                secret: { before: w.old, after: w.new },
              }
            : {
                before: bytes(w.old),
                after: bytes(w.new),
              }),
          risk: keys.map(k => getField(k)?.risk).filter(Boolean).join(' ') || undefined,
        })
      }
    }

    const undo = undone.get(w.id)
    const failed = w.result === 'failed'
    return {
      id: w.id,
      date: formatTime(w.time, { seconds: true }),
      by: w.by || 'Dashboard',
      change,
      icon: failed
        ? 'i-lucide-circle-x'
        : w.undo_of
          ? 'i-lucide-undo-2'
          : secret
            ? 'i-lucide-key-round'
            : w.group ? 'i-lucide-archive-restore' : 'i-lucide-pencil',
      group: w.group,
      undoOf: w.undo_of,
      secret,
      result: w.result,
      failure: failed && !secret
        ? w.error
        : undefined,
      undoneBy: undo?.id,
      undoUnconfirmed: !!undo && !undo.result,
      canUndo: (kept || !secret) && !failed && !w.undo_of && !undo,
    }
  })
}

/** A group review includes all outstanding writes, even across pages and searches. */
export function pendingRestores(items: JournalItem[]) {
  const groups = new Map<string, JournalItem[]>()
  for (const item of items) {
    if (item.group && item.canUndo) {
      const group = groups.get(item.group) ?? []
      group.push(item)
      groups.set(item.group, group)
    }
  }
  return groups
}

export function matchingWrites(items: JournalItem[], filter: WriteFilter, search: string) {
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    if ((filter === 'available' && !item.canUndo)
      || (filter === 'restores' && !item.group)
      || (filter === 'undone' && (!item.undoneBy || item.undoUnconfirmed))
      || (filter === 'failed' && item.result !== 'failed')) {
      return false
    }
    if (!terms.length)
      return true
    const text = [
      item.change.title,
      item.by,
      item.date,
      item.id,
      item.secret ? 'code' : '',
      ...item.change.rows.flatMap(r => [r.label, r.ref, r.before, r.after]),
    ].join(' ').toLowerCase()
    return terms.every(term => /^#\d+$/.test(term)
      ? item.id === Number(term.slice(1))
      : text.includes(term))
  })
}
