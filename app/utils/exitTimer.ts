import type { Values } from './types'

// How long an area's exit lasts, by its arming mode (areas.arming_mode, 0-based in the
// installation manual's order). Only Timed exit and Deferred run out the area's exit delay.
// Entry/Exit arms once the exit door has closed and the exit settle time (system timer 00) has
// passed; the panel was seen to arm after the settle time when the door wasn't opened at all.
// Exit terminator waits for the exit button, which the app can't see; Instant arms at once.

export const ARMING_MODE = {
  entryExit: 0,
  exitTerminator: 1,
  timed: 2,
  instant: 3,
  deferred: 4,
} as const

export interface ExitTiming {
  /** The area's arming mode. */
  mode: number
  /** The area's exit delay (areas.exit_time), in seconds. */
  exitTime: number
  /** The exit settle time (system_timers.exit_settle), in seconds. */
  settle: number
}

/**
 * Seconds left to leave, counted from now: from the start of the exit, or for Entry/Exit from
 * when the exit door last closed. null when there's nothing to count: the door is open (it counts
 * once it closes), the mode waits for the exit button, or it isn't known.
 */
export function exitSeconds(t: ExitTiming | undefined, doorOpen: boolean): number | null {
  switch (t?.mode) {
    case ARMING_MODE.timed:
    case ARMING_MODE.deferred:
      return t.exitTime
    case ARMING_MODE.entryExit:
      return doorOpen
        ? null
        : t.settle
    default:
      return null
  }
}

/**
 * What an arming area's row says about its exit: the seconds left to leave, then, once they have
 * run out and the area still isn't armed, that the panel is finishing. It waits for detectors to
 * settle (the exit settle time) and for every zone in the area to clear, so name any still active.
 */
export function exitStatus(left: number, active: string[]): string {
  if (left > 0)
    return `${left} s to leave`
  return active.length
    ? `Finishing arming: waiting for ${active.join(', ')}`
    : 'Finishing arming'
}

/**
 * Entry 2 is a different door. Second entry is the extra time after either door's delay.
 * If the door can't be identified, only count when both delays are the same.
 */
export function entryDelays(values: Values | undefined, door: 1 | 2 | undefined): [number, number] | null {
  if (!values || (!door && values.entry_time !== values.entry_2_time))
    return null
  const first = values[door === 2
    ? 'entry_2_time'
    : 'entry_time']
  const second = values.second_entry_time
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 999
  return valid(first) && valid(second)
    ? [first, second]
    : null
}

/**
 * Where an entry has got to: the entry delay, then the second entry delay (the panel gives one
 * more chance, with an internal alarm). At the end `left` stays 0 until the panel says it's in alarm.
 */
export function entryPhase([first, second]: [number, number], gone: number): { left: number, total: number, second: boolean } {
  const past = Math.max(0, gone)
  return past < first || !second
    ? {
        left: Math.max(0, Math.ceil(first - past)),
        total: first,
        second: false,
      }
    : {
        left: Math.max(0, Math.ceil(first + second - past)),
        total: second,
        second: true,
      }
}
