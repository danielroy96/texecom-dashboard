// The keypad's sounder, in the browser's audio thread: the firmware's sound logic (utils/sounds)
// stepped once a millisecond, and its PWM drawn sample by sample. Here the timing can't be held up
// by the page (a busy or background tab), as a timer on the page would be.
// Loaded by useKeypadSound with audioWorklet.addModule (built as its own script).

import type { AreaSounds, KeypadSetup } from '~/utils/sounds'
import { pulseShare, SoundPanel, toneHz, volumeWidth } from '~/utils/sounds'

declare const sampleRate: number
declare function registerProcessor(name: string, ctor: unknown): void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

/** Messages from the page. `gen` counts them, so a "quiet" answer says which it had seen. */
export type SounderMessage = SounderMessageBody & { gen?: number }

/** Messages to the page: a try-out has finished, or the panel has been silent a while. */
export type SounderReply = { type: 'testDone' } | { type: 'quiet', gen: number }

/**
 * How long the sounder must be silent before it says so (and repeats it), in ms. Long enough that
 * sounds close together (key clicks, the accept chirp after the exit tone, chimes) play on running
 * audio: each restart can cost the start of a sound while the output device wakes up.
 */
const QUIET_MS = 5000

type SounderMessageBody
  = | { type: 'areas', areas: AreaSounds, exitSilenced: number }
    | { type: 'keypad', keypad: KeypadSetup }
    | { type: 'oneShot', bit: number }
    | { type: 'zone', areas: number, chime: number }
    | { type: 'chimeOn', areas: number }
    | { type: 'click' }
    | { type: 'test', areas?: Partial<AreaSounds>, oneShot?: number, chime?: number, ms: number }
    | { type: 'stopTest' }

/** The key click: the keypad makes it itself, so it isn't in the panel's firmware. A guess: 10 ms at 2689 Hz. */
const CLICK = { n: 0x22, ms: 10 }

class KeypadSounder extends AudioWorkletProcessor {
  private panel = new SoundPanel()
  private test: { panel: SoundPanel, left: number } | null = null
  private n = 0
  private phase = 0
  private ms = 0
  private click = 0
  private gen = 0
  private quietMs = 0

  constructor() {
    super()
    this.port.onmessage = e => this.receive(e.data as SounderMessage)
  }

  private receive(m: SounderMessage) {
    if (m.gen !== undefined)
      this.gen = m.gen
    const p = this.panel
    switch (m.type) {
      case 'areas':
        p.areas = m.areas
        p.exitSilenced = m.exitSilenced
        break
      case 'keypad':
        p.keypad = m.keypad
        break
      case 'oneShot':
        p.oneShot(m.bit)
        break
      case 'zone':
        p.zoneOpened(m.areas, m.chime)
        break
      case 'chimeOn':
        p.chimeTurnedOn(m.areas)
        break
      case 'click':
        this.click = CLICK.ms
        break
      case 'test': {
        const t = new SoundPanel()
        t.keypad = { areas: 1, options: 0x7F, volume: p.keypad.volume }
        t.areas = {
          ...t.areas,
          ready: 1,
          ...m.areas,
        }
        if (m.oneShot)
          t.oneShot(m.oneShot)
        if (m.chime)
          t.zoneOpened(1, m.chime)
        this.test = { panel: t, left: m.ms }
        break
      }
      case 'stopTest':
        this.test = null
        break
    }
  }

  /** One millisecond of the panel (and of a test, which plays instead while it lasts). */
  private step() {
    const n = this.panel.tick()
    if (this.click > 0) {
      this.click--
      return CLICK.n
    }
    if (this.test) {
      const t = this.test.panel.tick()
      if (--this.test.left <= 0) {
        this.test = null
        this.reply({ type: 'testDone' })
      }
      return t
    }
    return n
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const out = outputs[0]?.[0]
    if (!out)
      return true
    const width = volumeWidth((this.test?.panel ?? this.panel).keypad.volume) / 255
    const perSample = 1000 / sampleRate
    for (let i = 0; i < out.length; i++) {
      this.ms += perSample
      while (this.ms >= 1) {
        this.ms -= 1
        this.n = this.step()
      }
      const hz = toneHz(this.n)
      if (hz === 0) {
        out[i] = 0
        continue
      }
      const inc = hz / sampleRate
      out[i] = pulseShare(this.phase, inc, width)
      this.phase = (this.phase + inc) % 1
    }
    // Silent a while: say so, so the page can suspend the audio (and say it again while it stays so).
    const quiet = !this.test && this.click === 0 && this.panel.quiet
    this.quietMs = quiet
      ? this.quietMs + out.length * perSample
      : 0
    if (this.quietMs >= QUIET_MS) {
      this.quietMs = 0
      this.reply({ type: 'quiet', gen: this.gen })
    }
    return true
  }

  private reply(r: SounderReply) {
    this.port.postMessage(r)
  }
}

registerProcessor('keypad-sounder', KeypadSounder)
