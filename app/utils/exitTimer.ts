// How long an area's exit lasts, by its arming mode (areas.arming_mode, 0-based in the
// installation manual's order). Only Timed exit and Deferred run out the area's exit delay.
// Entry/Exit sets once the exit door has closed and the exit settle time (system timer 00) has
// passed; the panel was seen to set after the settle time when the door wasn't opened at all.
// Exit terminator waits for the exit button, which the app can't see; Instant sets at once.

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
