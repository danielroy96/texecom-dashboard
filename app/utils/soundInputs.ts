import type { AreaSounds } from '~/utils/sounds'
import type { StateSnapshot } from '~/utils/types'

// What the panel's sound logic needs to know (its area flags), worked out from what the app gets
// live: the area states and zones from the gateway's stream. Connect's area flags would say it
// exactly, but the stream doesn't carry them, so:
//  - Internal Alarm (flag 44) is "triggered", which also covers silent alarms;
//  - Fire Sounder (flag 69) is a triggered area with a fire zone active or in alarm;
//  - Ready (flag 16) is no open, un-omitted zone in the area;
//  - the exit timer's last 6 s (RAM 0x1638) is timed from when the app saw the exit start, for
//    the arming modes that run out an exit time (Timed exit, Deferred).

/** The area settings the exit tone needs (config `areas`). */
export interface AreaTiming {
  /** The exit delay, in seconds. */
  exitSeconds: number
  /** Whether the area arms when the exit time runs out (arming mode Timed exit or Deferred). */
  timed: boolean
}

export interface SoundContext {
  /** Now, in ms. */
  now: number
  /** When the app saw each area's exit start (ms), by area number. */
  exitStarted: Record<number, number>
  timing: Record<number, AreaTiming>
  /** Areas with chime on (Connect flag 39), a bit per area. */
  chimeOn: number
}

/** The area flags the sounds follow, from the app's live state. */
export function areaSounds(state: StateSnapshot | null | undefined, ctx: SoundContext): AreaSounds {
  const out: AreaSounds = {
    alarm: 0,
    fire: 0,
    entry: 0,
    exit: 0,
    ready: 0,
    chimeOn: ctx.chimeOn,
    exitEnding: 0,
    entryQuiet: 0,
  }
  if (!state)
    return out
  const zones = Object.values(state.zones ?? {})
  for (const [key, area] of Object.entries(state.areas ?? {})) {
    const n = Number(key)
    const bit = 1 << (n - 1)
    const inArea = zones.filter(z => z.areas & bit)
    const open = inArea.some(z => z.active === true && !z.bypassed)
    if (zones.length
      ? !open
      : area.ready !== false) {
      out.ready |= bit
    }
    switch (area.state) {
      case 'triggered':
        out.alarm |= bit
        if (inArea.some(z => /fire/i.test(z.type_name ?? '') && (z.active || z.alarmed)))
          out.fire |= bit
        break
      case 'pending':
        out.entry |= bit
        break
      case 'arming': {
        out.exit |= bit
        const t = ctx.timing[n]
        const started = ctx.exitStarted[n]
        if (t?.timed && started !== undefined && ctx.now - started >= (t.exitSeconds - 6) * 1000)
          out.exitEnding |= bit
        break
      }
    }
  }
  return out
}

/** Areas as a bitmask from a settings bitmask value (option numbers, area 1 = 1). */
export function areaMask(value: unknown): number {
  return Array.isArray(value)
    ? value.reduce((m: number, v) => m | (typeof v === 'number' && v >= 1
        ? 1 << (v - 1)
        : 0), 0)
    : 0
}

/** One area flag from GET /v1/alerts' `area_flags` (all 72, raw hex), as a bitmask of areas. */
export function areaFlag(hex: string | undefined | null, flag: number): number | null {
  if (!hex || hex.length % 2)
    return null
  const bytes = hex.match(/../g)!.map(b => Number.parseInt(b, 16))
  const size = bytes.length / 72
  if (!Number.isInteger(size) || size < 1)
    return null
  let mask = 0
  for (let i = 0; i < size; i++)
    mask |= bytes[flag * size + i]! << (8 * i)
  return mask
}

/**
 * Areas that have just finished setting (exit over, now set) or unsetting (from set, exit, entry
 * or alarm), between two snapshots of the area states. The panel plays the accept tone for each
 * (the setting procedure's result, firmware 0xE0A42). `before` is updated to `state`'s states. An
 * area seen for the first time counts as no change.
 */
export function setOrUnsetDone(before: Map<number, string>, state: StateSnapshot | null): number {
  let done = 0
  for (const [key, area] of Object.entries(state?.areas ?? {})) {
    const n = Number(key)
    const was = before.get(n)
    const now = area.state ?? ''
    before.set(n, now)
    if (was === undefined || was === now)
      continue
    const set = was === 'arming' && now.startsWith('armed')
    const unset = was !== '' && was !== 'disarmed' && now === 'disarmed'
    if (set || unset)
      done |= 1 << (n - 1)
  }
  return done
}
