import type { PlanItem, Schema } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { codesToCome, comparisonGroups, matchingGroups, planChanges, undoGroups, undoneCount } from '~/utils/comparisons'
import { ApiError } from '~/utils/errors'
import { snapshotOption } from '~/utils/snapshots'

const schema: Schema = {
  panel: 'Elite 64',
  firmware: 'V6',
  writes: true,
  logs: [],
  resources: [
    {
      key: 'zones',
      label: 'Zones',
      first: 1,
      count: 64,
      fields: [
        {
          key: 'name',
          label: 'Zone text',
          ref: 'Zone setup (5.1)',
          kind: 'text',
          size: 16,
          writable: true,
          status: 'verified',
        },
        {
          key: 'enabled',
          label: 'Enabled',
          kind: 'bool',
          size: 1,
          writable: true,
          status: 'verified',
        },
      ],
    },
  ],
}
const plan: PlanItem[] = [
  {
    resource: 'zones',
    number: 9,
    item: 'Kitchen',
    values: { name: 'Kitchen', enabled: false },
    expect: { name: '', enabled: true, unrelated: 1 },
    risks: { enabled: 'Check coverage' },
  },
  {
    resource: 'expanders',
    number: 9,
    values: { volume: 5 },
    expect: { volume: 6 },
  },
]

describe('snapshot and restore comparisons', () => {
  it('keeps items with the same number separate and uses panel names, references and units', () => {
    const groups = comparisonGroups(planChanges(plan), schema)
    expect(groups.map(g => g.key)).toEqual(['zones/9', 'expanders/9'])
    expect(groups[0]).toMatchObject({
      title: 'Zone 9 · Kitchen',
      rows: [
        {
          label: 'Zone text',
          to: {
            path: '/settings/zones',
            query: { item: '9', field: 'name' },
          },
          ref: 'Zone setup (5.1)',
          before: '(blank)',
          after: 'Kitchen',
        },
        {
          label: 'Enabled',
          before: 'Yes',
          after: 'No',
          risk: 'Check coverage',
        },
      ],
    })
  })

  it('opens the changed field directly without opening a second editor for a one-item resource', () => {
    const single = {
      ...schema,
      resources: schema.resources.map(r => ({ ...r, count: 1 })),
    }
    const [group] = comparisonGroups(planChanges(plan).slice(0, 1), single)
    expect(group?.to).toEqual({
      path: '/settings/zones',
      query: { field: 'name', find: 'Zone text' },
    })
  })

  it('keeps the whole item in each match, even when just one field matches', () => {
    const groups = comparisonGroups(planChanges(plan), schema)
    for (const search of [
      '  kITChen ',
      'zone text',
      '5.1',
      'yes',
      '(blank)',
      'coverage',
      'Zone 9',
    ])
      expect(matchingGroups(groups, search)).toEqual([groups[0]])
    expect(matchingGroups(groups, '   ')).toBe(groups)
    expect(matchingGroups(groups, 'unrelated')).toEqual([])
  })

  it('keeps secret values out of the words and search, even without a matching schema', () => {
    const groups = comparisonGroups([
      {
        resource: 'users',
        number: 1,
        item: '',
        field: 'code',
        reason: 'codes off',
        old: 'private-old',
        new: 'private-new',
      },
    ], null)
    // Only `secret` holds them, which SecretValue shows when asked.
    expect(groups[0]?.rows[0]).toMatchObject({
      before: 'Set',
      after: 'Set',
      secret: { before: 'private-old', after: 'private-new' },
    })
    expect(matchingGroups(groups, 'private')).toEqual([])
    expect(matchingGroups(groups, 'turned off')).toEqual(groups)
    expect(undoGroups(groups)[0]?.rows[0]?.secret).toEqual({ before: 'private-new', after: 'private-old' })
  })

  it('lists the codes still to come in a restore sent in parts', () => {
    expect(codesToCome([
      {
        resource: 'users',
        number: 9,
        values: { code: '1357', name: 'Sam' },
        expect: {},
      },
      {
        resource: 'users',
        number: 10,
        values: { code: '' },
        expect: {},
      },
      {
        resource: 'users',
        number: 11,
        values: { name: 'Alex' },
        expect: {},
      },
      {
        resource: 'zones',
        number: 9,
        values: { code: 'x' },
        expect: {},
      },
    ])).toEqual({ 9: '1357', 10: '' })
  })

  it('reverses values for an undo without changing the original review or losing risks', () => {
    const groups = comparisonGroups(planChanges(plan), schema)
    const undo = undoGroups(groups)
    expect(undo[0]?.rows[1]).toMatchObject({ before: 'No', after: 'Yes', risk: 'Check coverage' })
    expect(groups[0]?.rows[1]?.before).toBe('Yes')
    expect(undoneCount(new ApiError(409, 'Stopped', {
      done: [
        {
          undone: [22, 21],
        },
      ],
    }))).toBe(2)
    expect(undoneCount(new Error('No reply'))).toBe(0)
  })

  it('distinguishes snapshots taken in the same second', () => {
    const s = {
      id: 15,
      taken: '2026-12-22 09:45:17',
      reason: 'taken by hand',
      panel: 'Elite 64',
      firmware: 'V6',
    }
    expect(snapshotOption(s).label).toContain('09:45:17')
    expect(snapshotOption(s).description).toBe('#15 · Manual snapshot')
    expect(snapshotOption({ ...s, id: 16 }).description).toContain('#16')
  })
})
