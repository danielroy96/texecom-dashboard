import type { AreaState, Field, Item, Resource } from '~/utils/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { packDrafts, unpackDrafts } from '~/utils/draftStorage'
import { toggleFlag, walkExclusion } from '~/utils/editing'
import { ApiError } from '~/utils/errors'
import { applies, fieldLabel, formatSchedule, namesFirst, settingPlace } from '~/utils/format'

const field: Field = {
  key: 'name',
  kind: 'text',
  label: 'Name',
  size: 8,
  status: 'verified',
  writable: true,
}
const resource: Resource = {
  key: 'zones',
  label: 'Zones',
  first: 1,
  count: 64,
  fields: [field],
}
const zone: Item = {
  number: 9,
  values: { name: 'Door' },
}
const api = vi.fn()
vi.stubGlobal('ref', ref)
vi.stubGlobal('computed', computed)
vi.stubGlobal('useApi', () => ({ api }))
const { textIssues, useChanges } = await import('~/composables/useChanges')
const { useBulkEdit } = await import('~/composables/useBulkEdit')
const drafts = useChanges()
beforeEach(() => {
  drafts.discard()
  api.mockReset()
})

describe('passive activity checks', () => {
  const safe: AreaState = { state: 'disarmed', ready: null, reset_required: null }
  const z = { areas: 3, type: 1 }
  it('requires a supported type and all assigned areas to be known and disarmed', () => {
    const areas = { 1: safe, 2: safe }
    expect(walkExclusion(z, areas, [1])).toBe('')
    expect(walkExclusion(z, areas, [])).toBeTruthy()
    expect(walkExclusion({ ...z, type: 9 }, areas, [1, 2, 3, 4])).toBeTruthy()
    expect(walkExclusion({ ...z, areas: 0 }, areas, [1])).toBeTruthy()
    expect(walkExclusion(z, { 1: safe }, [1])).toBeTruthy()
    for (const state of [
      null,
      'armed_home',
      'armed_away',
      'arming',
      'pending',
      'triggered',
    ]) {
      expect(walkExclusion(z, {
        1: safe,
        2: { ...safe, state },
      }, [1])).toBeTruthy()
    }
  })
})

describe('staged changes', () => {
  it('shares settings definitions across a bulk draft and restores older tabs', () => {
    const r = {
      ...resource,
      fields: [
        {
          ...field,
          risk: 'Check names before sending',
          help: 'Long description '.repeat(100),
        },
      ],
    }
    for (let number = 1; number <= 64; number++)
      drafts.stage(r, { ...zone, number }, 'Zone', 'name', 'Other')
    drafts.stage({ ...r, key: 'users' }, zone, 'User', 'name', 'Nick')
    const previous = JSON.stringify(drafts.changes.value)
    const saved = packDrafts(drafts.changes.value)
    expect(saved.length).toBeLessThan(previous.length / 4)
    const reloaded = unpackDrafts(saved)
    expect(reloaded).toEqual(drafts.changes.value)
    expect(reloaded[0]?.resource).toBe(reloaded[63]?.resource)
    expect(reloaded[64]?.resource.key).toBe('users')
    expect(unpackDrafts(previous)).toEqual(reloaded)
    expect(packDrafts(unpackDrafts(previous))).toBe(saved)
  })
  it('holds the whole send for unsupported text and keeps the draft editable', async () => {
    drafts.stage(resource, zone, 'Door', 'name', 'Café')
    drafts.stage(resource, { ...zone, number: 10 }, 'Room', 'name', 'New')
    const change = drafts.find('zones', 9)!
    expect(textIssues(change)[0]?.error).toMatch(/Character 4/)
    expect(change.after.name).toBe('Café')
    expect(drafts.blocked.value).toBe(true)
    expect(await drafts.send()).toEqual([])
    expect(api).not.toHaveBeenCalled()
    drafts.stage(resource, zone, 'Door', 'name', 'Cafe')
    expect(textIssues(change)).toHaveLength(0)
    expect(drafts.blocked.value).toBe(false)
    expect(drafts.count.value).toBe(2)
  })
  it('checks and resolves a holiday as one date, even for a day-only edit', async () => {
    const holiday = { ...resource, key: 'holidays' }
    const original = { day: 24, month: 12, year: 26 }
    const item = { number: 1, values: original }
    const selected = { ...original, day: 25 }
    const observed = { ...original, month: 11 }
    drafts.stageHoliday(holiday, item, selected)
    expect(drafts.count.value).toBe(1)
    api.mockRejectedValueOnce(new ApiError(409, 'conflict', {
      current: { values: observed },
    }))
    await drafts.send()
    expect(api.mock.calls[0]![1].body).toMatchObject({ expect: original, values: selected })
    expect(drafts.blocked.value).toBe(true)
    const date = drafts.find('holidays', 1)!
    drafts.resolveConflict(date, 'month', true)
    expect(drafts.blocked.value).toBe(false)
    expect(date.before).toEqual(observed)
    expect(date.after).toEqual(selected)
    date.observed = original
    drafts.resolveConflict(date, 'month', false)
    expect(drafts.count.value).toBe(0)
    drafts.stageHoliday(holiday, item, selected)
    drafts.stageHoliday(holiday, item, original)
    expect(drafts.count.value).toBe(0)
  })
  it('edits mixed flags independently and restores earlier drafts in either order', () => {
    const flags = {
      ...resource,
      fields: [
        { ...field, key: 'flags', kind: 'bitmask' as const },
      ],
    }
    const items = [
      {
        number: 9,
        values: { flags: [] },
      },
      {
        number: 10,
        values: {
          flags: [1],
        },
      },
    ]
    drafts.stage(flags, items[0]!, 'Door', 'flags', [3])
    for (const rows of [
      items,
      [...items].reverse(),
    ]) {
      const initial = rows.map(i => drafts.effective('zones', i).flags!)
      rows.forEach((i, n) => drafts.stage(flags, i, 'Zone', 'flags', toggleFlag(initial[n], 2, true)))
      expect(drafts.current('zones', items[1]!, 'flags')).toEqual([1, 2])
      rows.forEach((i, n) => drafts.stage(flags, i, 'Zone', 'flags', initial[n]!))
      expect(drafts.count.value).toBe(1)
      expect(drafts.current('zones', items[0]!, 'flags')).toEqual([3])
      expect(drafts.current('zones', items[1]!, 'flags')).toEqual([1])
    }
  })
  it('undoes just the edited setting by item number after the panel replaces and reorders rows', () => {
    const rows = ref<Item[]>([
      {
        number: 9,
        values: { name: 'Door', flags: [], chime: 0 },
      },
      {
        number: 10,
        values: {
          name: 'Room',
          flags: [1],
          chime: 2,
        },
      },
    ])
    drafts.stage(resource, rows.value[0]!, 'Door', 'chime', 1)
    const bulk = useBulkEdit(resource, () => rows.value)
    bulk.set('flags', current => toggleFlag(current, 1, true))
    expect(bulk.affected.value.get('flags')?.map(i => i.number)).toEqual([9])
    bulk.set('chime', () => 0)
    expect(bulk.affected.value.get('chime')).toHaveLength(2)
    rows.value = [
      {
        number: 10,
        values: {
          name: 'Living',
          flags: [1, 4],
          chime: 2,
        },
      },
      {
        number: 9,
        values: { name: 'Hall', flags: [], chime: 3 },
      },
    ]
    bulk.undo('chime')
    expect(drafts.find('zones', 9)).toMatchObject({
      before: { chime: 0 },
      after: {
        chime: 1,
        flags: [1],
      },
      observed: { chime: 3 },
    })
    expect(drafts.blocked.value).toBe(true)
    expect(bulk.affected.value.has('chime')).toBe(false)
    expect(drafts.find('zones', 10)).toBeUndefined()
    bulk.undo()
    expect(bulk.affected.value.size).toBe(0)
    expect(drafts.find('zones', 9)?.after).toEqual({ chime: 1 })
    expect(bulk.records.value[0]).toEqual(rows.value[0]!.values)
    expect(bulk.records.value[1]?.name).toBe('Hall')
  })
  it('keeps the reviewed queue stable and retries only failures', async () => {
    let finish!: () => void
    api.mockReturnValueOnce(new Promise<void>((resolve) => {
      finish = resolve
    })).mockRejectedValueOnce(new ApiError(400, 'Invalid field'))
    for (const number of [9, 10, 11])
      drafts.stage(resource, { ...zone, number }, 'Zone', 'name', 'New')
    const pending = drafts.send()
    drafts.discard(drafts.changes.value[1])
    drafts.discard()
    drafts.stage(resource, zone, 'Door', 'name', 'Later')
    expect(await drafts.send()).toEqual([])
    expect(drafts.count.value).toBe(3)
    finish()
    await pending
    expect(api.mock.calls.map(c => c[0])).toEqual(['config/zones/9', 'config/zones/10', 'config/zones/11'])
    expect(drafts.count.value).toBe(1)
    expect(drafts.progress.value['zones/10']).toBe('Failed')
    await drafts.send()
    expect(api.mock.calls[3]?.[0]).toBe('config/zones/10')
    expect(drafts.count.value).toBe(0)
  })
  it.each([0, 401, 403, 423, 429, 502, 503])('pauses the rest of a batch on a service-wide failure (%i)', async (status) => {
    api.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(status, 'Request failed'))
    for (const number of [9, 10, 11])
      drafts.stage(resource, { ...zone, number }, 'Zone', 'name', 'New')
    const results = await drafts.send()
    expect(results.map(r => r.ok)).toEqual([true, false])
    expect(drafts.progress.value).toEqual({ 'zones/9': 'Saved', 'zones/10': 'Failed', 'zones/11': 'Not sent' })
    expect(drafts.count.value).toBe(2)
    await drafts.send()
    expect(api.mock.calls.map(c => c[0])).toEqual([
      'config/zones/9',
      'config/zones/10',
      'config/zones/10',
      'config/zones/11',
    ])
  })
  it('checks live status between items and leaves the unattempted draft intact', async () => {
    let live = true
    api.mockImplementationOnce(async () => {
      live = false
    })
    for (const number of [9, 10])
      drafts.stage(resource, { ...zone, number }, 'Zone', 'name', 'New')
    await drafts.send(false, () => live)
    expect(api).toHaveBeenCalledTimes(1)
    expect(drafts.progress.value['zones/10']).toBe('Not sent')
    expect(drafts.find('zones', 10)?.failure).toBeUndefined()
  })
  it('shows a busy reply instead of asking for a conflict decision and stops sending', async () => {
    api.mockRejectedValueOnce(new ApiError(409, 'busy', { code: 'busy', busy_with: 'reading settings' }))
    for (const number of [9, 10])
      drafts.stage(resource, { ...zone, number }, 'Zone', 'name', 'New')
    await drafts.send()
    expect(api).toHaveBeenCalledTimes(1)
    expect(drafts.find('zones', 9)?.failure).toContain('reading settings')
    expect(drafts.blocked.value).toBe(false)
  })
  it('keeps a verified partial write out of the next request', async () => {
    const item = {
      ...zone,
      values: { name: 'Door', chime: 0 },
    }
    const r = {
      ...resource,
      fields: [
        field,
        { ...field, key: 'chime', kind: 'int' as const },
      ],
    }
    drafts.stage(r, item, 'Door', 'name', 'Hall')
    drafts.stage(r, item, 'Door', 'chime', 2)
    api.mockRejectedValueOnce(new ApiError(502, 'partial', {
      written: ['chime'],
    }))
    await drafts.send()
    const change = drafts.find('zones', 9)!
    expect(change.observed).toEqual({ chime: 2, name: 'Door' })
    expect(drafts.blocked.value).toBe(true)
    drafts.resolveConflict(change, 'chime', false)
    await drafts.send()
    expect(api.mock.calls[1]![1].body).toMatchObject({
      values: { name: 'Hall' },
    })
    expect(api.mock.calls[1]![1].body.expect).toEqual({ name: 'Door' })
  })
  it('retires a lost-reply warning when the panel confirms the value and never resends it', async () => {
    const { notePanelValues, onPanel } = await import('~/composables/useChanges')
    drafts.stage(resource, zone, 'Door', 'name', 'Hall')
    api.mockRejectedValueOnce(new ApiError(0, 'Lost reply'))
    await drafts.send()
    const change = drafts.find('zones', 9)!
    expect(change.failure).toMatch(/No reply/)
    notePanelValues('zones', [
      {
        ...zone,
        values: { name: 'Hall' },
      },
    ])
    expect(change.failure).toBeUndefined()
    expect(onPanel(change, 'name')).toBe(true)
    expect(drafts.blocked.value).toBe(true)
    drafts.resolveConflict(change, 'name', false)
    await drafts.send()
    expect(api).toHaveBeenCalledTimes(1)
    expect(drafts.count.value).toBe(0)
  })
  it('requires a deliberate conflict decision before replacing expect', async () => {
    drafts.stage(resource, zone, 'Door', 'name', 'Mine')
    api.mockRejectedValueOnce(new ApiError(409, 'conflict', {
      current: {
        values: { name: 'Theirs' },
      },
    }))
    await drafts.send()
    expect(drafts.blocked.value).toBe(true)
    await drafts.send()
    expect(api).toHaveBeenCalledTimes(1)
    drafts.resolveConflict(drafts.changes.value[0]!, 'name', true)
    await drafts.send()
    expect(api.mock.calls[1]?.[1].body.expect.name).toBe('Theirs')
  })
  it('marks a staged change whose item changed on the panel, before anything is sent', async () => {
    const { notePanelValues } = await import('~/composables/useChanges')
    drafts.stage(resource, zone, 'Door', 'name', 'Mine')
    notePanelValues('zones', [
      {
        number: 9,
        values: { name: 'Door' },
      },
    ])
    expect(drafts.blocked.value).toBe(false)
    notePanelValues('areas', [
      {
        number: 9,
        values: { name: 'Theirs' },
      },
    ])
    expect(drafts.blocked.value).toBe(false)
    notePanelValues('zones', [
      {
        number: 9,
        values: { name: 'Theirs' },
      },
    ])
    expect(drafts.blocked.value).toBe(true)
    await drafts.send()
    expect(api).not.toHaveBeenCalled()
    notePanelValues('zones', [zone])
    expect(drafts.blocked.value).toBe(false)
    expect(drafts.find('zones', 9)?.after).toEqual({ name: 'Mine' })
  })
  it('checks a stored type when the output group changes, including after a fresh read', async () => {
    const { notePanelValues } = await import('~/composables/useChanges')
    const type = {
      ...field,
      kind: 'enum' as const,
      key: 'area_type',
      when: { field: 'group', equals: 2 },
      options: [
        { label: 'Bell', value: 4 },
      ],
    }
    const r = {
      ...resource,
      key: 'outputs',
      fields: [
        type,
        { ...field, key: 'group' },
      ],
    }
    const item = {
      number: 2,
      values: { group: 1, area_type: 99 },
    }
    drafts.stage(r, item, 'Output', 'group', 2)
    expect(drafts.blocked.value).toBe(true)
    expect(await drafts.send()).toEqual([])
    notePanelValues('outputs', [
      {
        number: 2,
        values: { group: 1, area_type: 4 },
      },
    ])
    expect(drafts.blocked.value).toBe(false)
    drafts.discard()
    drafts.stage(r, {
      number: 2,
      values: { group: 2, area_type: 99 },
    }, 'Output', 'area_type', 4)
    notePanelValues('outputs', [item])
    expect(drafts.blocked.value).toBe(true)
  })
  it('blocks a hidden staged output and recognises keyswitch exclusions', () => {
    const type = {
      ...field,
      key: 'area_type',
      when: { field: 'group', equals: 2 },
    }
    const r = {
      ...resource,
      key: 'outputs',
      fields: [
        type,
        { ...field, key: 'group' },
      ],
    }
    const item = {
      number: 2,
      values: { group: 2, area_type: 4 },
    }
    drafts.stage(r, item, 'Output', 'area_type', 5)
    drafts.stage(r, item, 'Output', 'group', 1)
    expect(drafts.blocked.value).toBe(true)
    drafts.stage(r, item, 'Output', 'group', 2)
    expect(drafts.blocked.value).toBe(false)
    expect(applies({
      ...field,
      exclude_when: {
        field: 'type',
        in: [15, 16],
      },
    }, { type: 15 })).toBe(false)
  })
})

it('keeps period and item identity and prioritises manual terminology', () => {
  expect([0, 905, 2359, 1265].map(formatSchedule)).toEqual([
    '00:00',
    '09:05',
    '23:59',
    'Invalid time (1265)',
  ])
  expect(fieldLabel({ ...field, label: 'On at', section: 'Period b' })).toBe('Period B · On at')
  expect(settingPlace(resource, field, 9).to.query).toMatchObject({ field: 'name', item: '9' })
  expect(namesFirst('On at', [
    { label: 'Zone attributes' },
    { label: 'Period A · On at', fieldName: 'On at' },
    { label: 'Period B · On at', fieldName: 'On at' },
  ]).slice(0, 2).map(i => i.label)).toEqual(['Period A · On at', 'Period B · On at'])
  expect(namesFirst('Guard Access', [
    { label: 'Access' },
    {
      label: 'Zone type',
      options: ['Guard Access (Perimeter)'],
    },
  ])[0]?.label).toBe('Zone type')
})
