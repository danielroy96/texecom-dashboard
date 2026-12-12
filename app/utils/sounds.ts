// The keypad's sounds, as the panel's firmware makes them (Premier Elite V6.06.03, read in Ghidra
// for alarm roadmap task 15; texecom-service docs/memory-map.md, Firmware, has the addresses).
//
// The panel plays a "sound mask" on its speaker from its 1 ms timer interrupt, on every fourth
// interrupt (RAM 0x392A & 3 == 3, firmware 0xBC742), so the speaker steps every 4 ms. It plays a
// PWM whose step value n sets the pitch and whose pulse width sets the volume. Every 100 ms the
// main loop works out each device's mask from the area flags. The hall keypad plays the same
// sounds, roughly in step. `Sounder` is the 4 ms part and `SoundPanel` the 100 ms part, both
// stepped exactly as the firmware steps them. They're plain code, so the audio worklet runs them and the tests check them.

/** The panel's CPU clock (f1). */
export const CLOCK_HZ = 24_000_000

/** How often the speaker engine steps: every 4th run of the panel's 1 ms interrupt. */
export const SPEAKER_MS = 4

/** The sound mask's bits. The lowest set bit is the one that plays. */
export const SOUND = {
  fire: 0x01,
  alarm: 0x02,
  fault: 0x04,
  accept: 0x08,
  error: 0x10,
  chime: 0x20,
  entry: 0x40,
  exit: 0x80,
} as const
export type SoundName = keyof typeof SOUND

/** The pulse width (out of 255) for volume levels 1-8: the firmware's table at 0xA0250. */
export const VOLUME_WIDTH = [1, 2, 3, 6, 10, 20, 30, 130] as const

/** The pulse width for a keypad volume (1-8, clamped). */
export function volumeWidth(volume: number): number {
  return VOLUME_WIDTH[Math.min(8, Math.max(1, Math.round(volume))) - 1]!
}

/** The pitch for PWM step value n: 24 MHz / (255 × (n + 1)); 0 for n = 0 (silent). */
export function toneHz(n: number): number {
  n &= 0xFF
  return n === 0
    ? 0
    : CLOCK_HZ / (255 * (n + 1))
}

/**
 * The speaker engine (firmware 0xBC7CD-0xBC98A), stepped every 4 ms (`SPEAKER_MS`). `mask` is RAM
 * 0x392D, `requests` 0x392C (accept and error clear their bits there when they end), `variant` is
 * 0x3875 bit 0 (entry clicks, exit's higher tone).
 */
export class Sounder {
  mask = 0
  requests = 0
  variant = false
  /** RAM 0x10E2: the PWM step value. It carries over from one sound to the next, as on the panel. */
  n = 0
  private running = false // TA3 started
  private count = 0 // RAM 0x392E
  private started = false // RAM 0x392B bit 0: a one-shot has started

  /** One step (4 ms). Returns the step value now playing: 0 is silence. */
  tick(): number {
    const m = this.mask
    if (m === 0) {
      this.running = false
      return 0
    }
    if (!this.running) {
      this.running = true
      this.count = 0xFE
      this.started = false
    }
    this.count = (this.count + 1) & 0xFF
    if (m & SOUND.fire) {
      if (this.count >= 4) {
        this.n += 3
        if (this.n > 0xFF)
          this.n = 0x5A
        this.count = 0
      }
    }
    else if (m & SOUND.alarm) {
      if (this.count >= 2) {
        this.n += 3
        if (this.n > 0x48)
          this.n = 0x18
        this.count = 0
      }
    }
    else if (m & SOUND.fault) {
      if (this.count > 0x80) {
        this.n = this.n === 0xC0
          ? 0x60
          : 0xC0
        this.count = 0
      }
    }
    else if (m & SOUND.accept) {
      if (!this.started) {
        this.started = true
        this.count = 0
        this.n = 0x3C
      }
      else if (this.count === 20) {
        this.n = 0x2D
      }
      else if (this.count === 40) {
        this.n = 0x22
      }
      else if (this.count === 60) {
        this.n = 0
      }
      else if (this.count === 150) {
        this.end(SOUND.accept)
      }
    }
    else if (m & SOUND.error) {
      if (!this.started) {
        this.started = true
        this.count = 0
        this.n = 0xFF
      }
      if (this.count === 60)
        this.n = 0
      if (this.count >= 150)
        this.end(SOUND.error)
    }
    else if (m & SOUND.chime) {
      if (!this.started) {
        this.started = true
        this.count = 0
        this.n = 0x48
      }
      if (this.count === 75)
        this.n = 0x5E
      if (this.count === 250) {
        this.n = 0
        this.mask &= ~SOUND.chime // only here: the main loop asks again while the chime lasts
        this.started = false
      }
    }
    else if (m & SOUND.entry) {
      if (this.count > 250) {
        this.count = 0
        this.n = 0x94
      }
      if (this.variant && this.count === 3)
        this.n = 0
      if (this.count === 125)
        this.n = 0
    }
    else {
      this.n = this.variant ? 0x4B : 0x94
    }
    return this.n & 0xFF
  }

  private end(bit: number) {
    this.mask &= ~bit
    this.requests &= ~bit
    this.started = false
  }
}

/** What the panel's area flags say, a bit per area (area A = bit 0). */
export interface AreaSounds {
  /** Flag 44, Internal Alarm. */
  alarm: number
  /** Flag 69, Fire Sounder. */
  fire: number
  /** Flag 17, Entry. */
  entry: number
  /** Flag 19, Exit. */
  exit: number
  /** Flag 16, Ready. */
  ready: number
  /** Flag 39, Chime Enabled. */
  chimeOn: number
  /** RAM 0x1638: exiting with 6 s or less of the exit timer left. */
  exitEnding: number
  /** RAM 0x163A: part set entry with 10 s or more left (the entry tone clicks). */
  entryQuiet: number
}

export const NO_AREAS: AreaSounds = {
  alarm: 0,
  fire: 0,
  entry: 0,
  exit: 0,
  ready: 0,
  chimeOn: 0,
  exitEnding: 0,
  entryQuiet: 0,
}

/** The keypad's own settings (Keypad Setup). */
export interface KeypadSetup {
  /** Its areas, a bit per area. */
  areas: number
  /** Its sounder options (config 0x1010): bit 0 Fire, 1 Alarm, 2 Fault, 3 Service, 4 Entry, 5 Exit, 6 Chime. */
  options: number
  /** Its volume, 1-8. */
  volume: number
}

export const ALL_TONES: KeypadSetup = { areas: 0xFF, options: 0x7F, volume: 4 }

/**
 * One keypad's sounds: the panel's main-loop requests and chime counters, its per-device filter
 * (0xE6946), and the speaker engine playing the result.
 */
export class SoundPanel {
  readonly sounder = new Sounder()
  areas: AreaSounds = { ...NO_AREAS }
  keypad: KeypadSetup = { ...ALL_TONES }
  /** RAM 0x10DC: areas whose exit tone was silenced with the Chime key. */
  exitSilenced = 0
  private chimeMimic = 0 // flag 38
  private chimeCount = 0 // RAM 0x3837
  private chimeWait = 0 // RAM 0x3836, in 100 ms ticks
  private ms = 0
  // RAM 0x392A, counted up by the 1 ms interrupt. Starting at 2, the speaker steps on the first
  // millisecond (right after the first 100 ms work) and every 4th after it.
  private interrupts = 2
  private playing = 0

  /** One millisecond: the main loop's work on every 100th, the speaker on every 4th. Returns the step value. */
  tick(): number {
    if (this.ms++ % 100 === 0)
      this.mainTick()
    if (++this.interrupts % SPEAKER_MS === SPEAKER_MS - 1)
      this.playing = this.sounder.tick()
    return this.playing
  }

  /**
   * Nothing is sounding or about to: no tone playing, nothing in this keypad's mask, no one-shot
   * or chime waiting. (The page then suspends its audio, so the browser stops showing it as playing.)
   */
  get quiet(): boolean {
    const s = this.sounder
    return this.playing === 0 && s.mask === 0
      && (s.requests & (SOUND.accept | SOUND.error | SOUND.chime)) === 0
      && this.chimeCount === 0 && this.chimeWait === 0
  }

  /** A one-shot tone at this keypad: accept (0x10D8) or error (0x10DA). */
  oneShot(bit: number) {
    this.sounder.requests |= bit
  }

  /**
   * A zone opened (0xEF71C): it chimes if chime is on in one of its areas. `chime` is the zone's
   * setting, 0 (off) to 3.
   */
  zoneOpened(zoneAreas: number, chime: number) {
    if (!(this.areas.chimeOn & zoneAreas) || !(chime & 3))
      return
    this.startChime(zoneAreas, chime & 3)
  }

  /** Chime turned on in these areas: the panel plays one chime burst (0xC0A43). */
  chimeTurnedOn(areas: number) {
    this.chimeMimic |= areas
    this.chimeCount = 2
    this.chimeWait = 1
  }

  private startChime(zoneAreas: number, type: number) {
    const busy = this.sounder.requests & (SOUND.fire | SOUND.alarm | SOUND.fault | SOUND.accept | SOUND.error)
    if (!busy && this.chimeCount === 0 && this.chimeWait === 0) {
      this.chimeCount = type === 2
        ? 4
        : type === 3
          ? 6
          : 2
      this.chimeWait = 1
    }
    this.chimeMimic |= zoneAreas
  }

  /** The main loop's 100 ms work: requests, this keypad's mask, then the chime counters. */
  private mainTick() {
    const s = this.sounder
    const a = this.areas
    const k = this.keypad.areas
    // Requests (0x392C) from the area flags: 0xF4BD7 and 0xBF8B4.
    let r = s.requests & (SOUND.accept | SOUND.error | SOUND.chime)
    if (a.fire)
      r |= SOUND.fire
    if (a.alarm)
      r |= SOUND.alarm
    if (a.entry)
      r |= SOUND.entry
    if (a.exit) {
      r |= SOUND.exit
      if (a.exit & ~a.ready)
        r |= SOUND.fault
    }
    s.requests = r

    // This keypad's mask (0xE6946).
    let m = r
    if (!(a.fire & k))
      m &= ~SOUND.fire
    if (!(a.alarm & k))
      m &= ~SOUND.alarm
    if (this.chimeMimic & k && this.chimeCount & 1)
      m |= SOUND.chime
    else
      m &= ~SOUND.chime
    if (!(a.entry & k))
      m &= ~SOUND.entry
    if ((a.exit & a.ready & k) === (a.exit & k))
      m &= ~SOUND.fault
    if ((this.exitSilenced & a.exit & k) === (a.exit & k))
      m &= ~(SOUND.fault | SOUND.exit)
    const o = this.keypad.options
    m &= o | 0xF8
    if (!(o & 0x10))
      m &= ~SOUND.entry
    if (!(o & 0x20))
      m &= ~SOUND.exit
    if (!(o & 0x40))
      m &= ~SOUND.chime
    s.variant = m & SOUND.entry
      ? !!(a.entryQuiet & k)
      : !!(m & SOUND.exit && a.exitEnding & k)
    s.mask = m | (s.mask & SOUND.accept) // a started accept tone plays on (as the speaker's does)

    // The chime counters (0xBDF01).
    if (this.chimeWait > 0) {
      if (--this.chimeWait === 0) {
        s.requests &= ~(SOUND.accept | SOUND.error)
        if (this.chimeCount === 0) {
          this.chimeMimic = 0
          s.requests &= ~SOUND.chime
        }
        else {
          this.chimeCount--
          if (this.chimeCount & 1)
            s.requests |= SOUND.chime
          this.chimeWait = 9
        }
      }
    }
    else if (s.requests & (SOUND.accept | SOUND.error)) {
      this.chimeWait = 5
    }
  }
}

/** A step value held from `at` ms on: a timeline of what a sounder plays. */
export interface Step { at: number, n: number }

/** Runs `panel` for `ms` milliseconds and lists each change of step value (for tests and checks). */
export function record(panel: SoundPanel, ms: number): Step[] {
  const out: Step[] = []
  for (let t = 0; t < ms; t++) {
    const n = panel.tick()
    if (out.at(-1)?.n !== n)
      out.push({ at: t, n })
  }
  return out
}

/**
 * The share of one audio sample that a pulse wave is high, for a pulse of `width` (0-1 of the
 * period) whose phase (in periods) goes from `from` to `from + step`. Integrating the pulse over the
 * sample keeps narrow pulses (quiet volumes are a few microseconds wide) as loud as they should be.
 */
export function pulseShare(from: number, step: number, width: number): number {
  const high = (x: number) => Math.floor(x) * width + Math.min(x - Math.floor(x), width)
  return step > 0
    ? (high(from + step) - high(from)) / step
    : 0
}
