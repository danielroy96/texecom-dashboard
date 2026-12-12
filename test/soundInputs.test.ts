import type { StateSnapshot, ZoneState } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { areaFlag, areaMask, areaSounds, setOrUnsetDone } from '~/utils/soundInputs'

function zone(areas: number, more: Partial<ZoneState> = {}): ZoneState {
  return {
    name: 'Z',
    type: 1,
    type_name: 'Entry/Exit 1',
    areas,
    active: false,
    ...more,
  }
}

function snap(areas: Record<string, string>, zones: ZoneState[]): StateSnapshot {
  return {
    link: true,
    panel: null,
    areas: Object.fromEntries(Object.entries(areas).map(([n, state]) => [
      n,
      {
        state,
        ready: null,
        reset_required: null,
      },
    ])),
    zones: Object.fromEntries(zones.map((z, i) => [
      String(i + 1),
      z,
    ])),
    users: {},
    power: null,
    conditions: {
      mains: true,
      tampers: [],
      faults: [],
    },
  } as unknown as StateSnapshot
}

const ctx = {
  now: 100_000,
  exitStarted: {},
  timing: {},
  chimeOn: 0,
}

describe('areaSounds', () => {
  it('reads exit, entry and alarm from the area states', () => {
    const s = areaSounds(snap({
      1: 'arming',
      2: 'pending',
      3: 'triggered',
      4: 'disarmed',
    }, [
      zone(0x0F),
    ]), ctx)
    expect(s.exit).toBe(0x01)
    expect(s.entry).toBe(0x02)
    expect(s.alarm).toBe(0x04)
    expect(s.fire).toBe(0)
    expect(s.ready).toBe(0x0F)
  })

  it('isn\'t ready with an open zone that isn\'t omitted', () => {
    const s = areaSounds(snap({ 1: 'arming', 2: 'arming' }, [
      zone(0x01, { active: true }),
      zone(0x02, { active: true, bypassed: true }),
    ]), ctx)
    expect(s.ready & 0x03).toBe(0x02)
  })

  it('calls an alarm with a fire zone going a fire', () => {
    const s = areaSounds(snap({ 1: 'triggered' }, [
      zone(0x01, { type_name: 'Fire', alarmed: true }),
    ]), ctx)
    expect(s.fire).toBe(0x01)
  })

  it('marks the last 6 s of a timed exit', () => {
    const timing = {
      1: { exitSeconds: 30, timed: true },
      2: { exitSeconds: 30, timed: false },
    }
    const state = snap({ 1: 'arming', 2: 'arming' }, [
      zone(0x03),
    ])
    expect(areaSounds(state, {
      ...ctx,
      timing,
      exitStarted: { 1: 100_000 - 23_000, 2: 0 },
    }).exitEnding).toBe(0)
    expect(areaSounds(state, {
      ...ctx,
      timing,
      exitStarted: { 1: 100_000 - 24_000, 2: 0 },
    }).exitEnding).toBe(0x01)
  })
})

describe('areaMask', () => {
  it('turns option numbers into bits', () => {
    expect(areaMask([1, 3])).toBe(0b101)
    expect(areaMask([])).toBe(0)
    expect(areaMask('x')).toBe(0)
  })
})

describe('areaFlag', () => {
  it('reads one flag from the raw flags', () => {
    const bytes = Array.from({ length: 72 }).fill('00')
    bytes[39] = '05'
    expect(areaFlag(bytes.join(''), 39)).toBe(0x05)
    expect(areaFlag(bytes.join(''), 38)).toBe(0)
    expect(areaFlag('', 39)).toBeNull()
    expect(areaFlag('0102', 39)).toBeNull()
  })
})

describe('setOrUnsetDone', () => {
  it('finds areas that have just set or unset', () => {
    const before = new Map<number, string>()
    expect(setOrUnsetDone(before, snap({ 1: 'disarmed', 2: 'armed_away' }, []))).toBe(0) // first look
    expect(setOrUnsetDone(before, snap({ 1: 'arming', 2: 'armed_away' }, []))).toBe(0) // exit starts
    expect(setOrUnsetDone(before, snap({ 1: 'armed_away', 2: 'pending' }, []))).toBe(0x01) // 1 set
    expect(setOrUnsetDone(before, snap({ 1: 'armed_away', 2: 'disarmed' }, []))).toBe(0x02) // 2 unset
    expect(setOrUnsetDone(before, snap({ 1: 'triggered', 2: 'disarmed' }, []))).toBe(0)
    expect(setOrUnsetDone(before, snap({ 1: 'disarmed', 2: 'arming' }, []))).toBe(0x01) // alarm unset
    expect(setOrUnsetDone(before, snap({ 1: 'disarmed', 2: 'disarmed' }, []))).toBe(0x02) // exit cancelled
  })
})
