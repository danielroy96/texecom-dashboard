import { describe, expect, it } from 'vitest'
import { ARMING_MODE, exitSeconds, exitStatus } from '~/utils/exitTimer'

describe('exitSeconds', () => {
  const t = (mode: number) => ({ mode, exitTime: 30, settle: 8 })

  it('runs out the exit delay for Timed exit and Deferred', () => {
    expect(exitSeconds(t(ARMING_MODE.timed), false)).toBe(30)
    expect(exitSeconds(t(ARMING_MODE.deferred), true)).toBe(30)
  })

  it('uses the exit settle time for Entry/Exit, once the door is shut', () => {
    expect(exitSeconds(t(ARMING_MODE.entryExit), false)).toBe(8)
    expect(exitSeconds(t(ARMING_MODE.entryExit), true)).toBeNull()
  })

  it('has nothing to count for Exit terminator, Instant or an unknown area', () => {
    expect(exitSeconds(t(ARMING_MODE.exitTerminator), false)).toBeNull()
    expect(exitSeconds(t(ARMING_MODE.instant), false)).toBeNull()
    expect(exitSeconds(undefined, false)).toBeNull()
  })
})

describe('exitStatus', () => {
  it('counts the seconds left to leave', () => {
    expect(exitStatus(12, [])).toBe('12 s to leave')
    expect(exitStatus(1, ['Living Room'])).toBe('1 s to leave')
  })

  it('says the panel is finishing once the time has run out', () => {
    expect(exitStatus(0, [])).toBe('Finishing arming')
  })

  it('names the zones it is still waiting for', () => {
    expect(exitStatus(0, ['Living Room'])).toBe('Finishing arming: waiting for Living Room')
    expect(exitStatus(0, ['Living Room', 'Front Door'])).toBe('Finishing arming: waiting for Living Room, Front Door')
  })
})
