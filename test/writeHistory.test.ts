import type { WriteEntry } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { journalItems, matchingWrites, pendingRestores } from '~/utils/writeHistory'

function entry(id: number, overrides: Partial<WriteEntry> = {}): WriteEntry {
  return {
    id,
    time: '2026-12-22 09:45:19',
    resource: 'zones',
    number: 9,
    fields: ['name'],
    by: 'Test installer',
    address: 0,
    old: '48616c6c',
    new: '47617465',
    values: {
      name: { old: 'Hall', new: 'Gate' },
    },
    result: 'sent',
    ...overrides,
  }
}

describe('settings history', () => {
  it('does not mark a refused Undo as successful or remove it from the next group review', () => {
    const group = 'restore-42'
    const journal = journalItems([
      entry(5, { undo_of: 3, result: 'failed' }),
      entry(4, { undo_of: 2 }),
      entry(3, { group }),
      entry(2, { group }),
      entry(1, { group }),
    ], null)
    expect(matchingWrites(journal, 'failed', '').map(i => i.id)).toEqual([5])
    expect(matchingWrites(journal, 'undone', '').map(i => i.id)).toEqual([2])
    expect(matchingWrites(journal, 'available', '').map(i => i.id)).toEqual([3, 1])
    expect(matchingWrites(journal, 'restores', '#1').map(i => i.id)).toEqual([1])
    expect(pendingRestores(journal).get(group)?.map(i => i.id)).toEqual([3, 1])
  })

  it('keeps separate writes to the same item in the same restore distinct', () => {
    const group = 'restore-13'
    const journal = journalItems([
      entry(11, { group }),
      entry(1, {
        group,
        fields: ['chime'],
        values: {
          chime: { old: 0, new: 1 },
        },
      }),
    ], null)
    expect(journal.map(i => i.change.key)).toEqual(['11', '1'])
    expect(matchingWrites(journal, 'restores', '#1')).toEqual([journal[1]])
    expect(matchingWrites(journal, 'all', ' ZONE 9 installer Gate ')).toEqual([journal[0]])
    expect(matchingWrites(journal, 'all', '09:45:19 Hall')).toEqual([journal[0]])
  })

  it('never exposes secret values, bytes or error details in results or search', () => {
    const journal = journalItems([
      entry(2, { secret: true, error: 'private', result: 'failed' }),
      entry(1, {
        resource: 'users',
        fields: ['code'],
      }),
    ], null)
    expect(journal.every(i => i.secret && !i.canUndo && i.change.rows.length === 0)).toBe(true)
    for (const hidden of ['Hall', 'Gate', '48616c6c', 'private']) {
      expect(matchingWrites(journal, 'all', hidden)).toEqual([])
      expect(JSON.stringify(journal)).not.toContain(hidden)
    }
  })

  it('distinguishes older records from confirmed outcomes and falls back to printable bytes', () => {
    const journal = journalItems([
      entry(3, { result: undefined, undo_of: 1 }),
      entry(2, { result: undefined, values: undefined, new: '01aa' }),
      entry(1),
    ], null)
    expect(journal[1]?.change.rows[0]).toMatchObject({ before: '“Hall”', after: '01aa' })
    expect(journal[2]).toMatchObject({ undoUnconfirmed: true, canUndo: false })
    expect(matchingWrites(journal, 'undone', '')).toEqual([])
  })
})
