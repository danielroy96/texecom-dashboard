import type { LogPage } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { checkedLogPage } from '~/utils/eventLog'

describe('event log pages', () => {
  const all = { from: '', to: '' }
  const panel = {
    log: 'alarm',
    ordered: false,
    archive: false,
    entries: [
      { panel_time: '2026-12-07 21:01:45' },
      { panel_time: '2026-12-20 18:25:40' },
    ],
  } as LogPage

  it('keeps the panel log separate from archived results after a change of service mode', () => {
    expect(() => checkedLogPage(panel, 'alarm', { ...all, from: '2026-12-20' }, false)).toThrow(/date range/)
    expect(() => checkedLogPage(panel, 'alarm', { ...all, to: '2026-12-19' }, false)).toThrow(/date range/)
    expect(() => checkedLogPage(panel, 'alarm', all, true)).toThrow(/archive/)
    expect(() => checkedLogPage(panel, 'mandatory', all, false)).toThrow(/different log/)
  })

  it('orders panel alarms by panel time, preserving the order of an archived read', () => {
    expect(checkedLogPage(panel, 'alarm', all, false).entries).toEqual([...panel.entries].reverse())
    const page = { ...panel, archive: true, ordered: true }
    expect(checkedLogPage(page, 'alarm', all, true)).toBe(page)
  })
})
