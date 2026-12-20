// When the keypad sound's AudioContext runs. It runs while something may sound, and is suspended
// while the panel is silent, so the browser only shows the tab as playing while it is. It also
// gets the audio going again whenever the browser has stopped it.
//
// Browsers only let audio start after a click or key on the page: a resume() before one stays
// pending, perhaps for good, and Safari stops ("interrupts") a context when the screen locks or
// another app plays. So a resume outside a click is given a while to work. If it doesn't, the
// gate waits for the next click or key: the page calls gesture() from inside that event's
// handler, where every browser lets the audio start.

/** What the gate needs of an AudioContext. Safari's state can also be "interrupted". */
export interface GatedContext {
  readonly state: string
  resume: () => Promise<void>
  suspend: () => Promise<void>
}

export class AudioGate {
  /** The sound is on and the keypad card is on screen. */
  private wanted = false
  /** The audio has run since it was last found stopped by the browser. */
  private ran = false
  /** A resume outside a click didn't work: wait for one. */
  private needsGesture = false
  private busy = false
  /** The last message to the worklet that may make a sound, and the last it was silent after. */
  private wokeAt = 0
  private quietAt = 0

  constructor(
    private readonly ctx: GatedContext,
    private readonly onChange: () => void = () => {},
    private readonly resumeTimeoutMs = 2000,
  ) {}

  /** Playing: on, and the browser has let the audio run. */
  get playing() {
    return this.wanted && this.ran
  }

  /** On, but the browser won't play anything until someone clicks or presses a key on the page. */
  get waitingForClick() {
    return this.wanted && !this.ran
  }

  /** Something may be sounding, or about to. */
  private get awake() {
    return this.wokeAt > this.quietAt
  }

  setWanted(on: boolean) {
    if (on && !this.wanted)
      this.needsGesture = false // a fresh start: try again
    this.wanted = on
    this.changed()
    this.reconcile()
  }

  /** A message that may make a sound went to the worklet (`gen` counts the messages). */
  wake(gen: number) {
    this.wokeAt = gen
    this.reconcile()
  }

  /** The worklet has been silent since it saw message `gen`. */
  quiet(gen: number) {
    this.quietAt = Math.max(this.quietAt, gen)
    this.reconcile()
  }

  /**
   * A click or key on the page. Call it synchronously from the event's handler: the one place every
   * browser lets audio start.
   */
  gesture() {
    if (!this.wanted || this.ctx.state === 'running' || !(this.needsGesture || !this.ran || this.awake))
      return
    this.ctx.resume().then(() => this.reconcile(), () => {})
  }

  /** Brings the context to the state it should be in. Also call it when its state changes. */
  reconcile() {
    const state = this.ctx.state
    if (state === 'running' && !this.ran) {
      this.ran = true
      this.needsGesture = false
      this.changed()
    }
    if (this.busy || state === 'closed')
      return
    // Run while something may sound, and once at the start to find out whether the browser lets it.
    const run = this.wanted && (this.awake || !this.ran)
    if (run && state !== 'running' && !this.needsGesture)
      this.transition(this.tryResume())
    else if (!run && state === 'running')
      this.transition(this.ctx.suspend())
  }

  /** Resumes, or gives up after a while and waits for a click (the resume may still finish later). */
  private async tryResume() {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.resumeTimeoutMs)
    })
    try {
      await Promise.race([
        this.ctx.resume(),
        timeout,
      ])
    }
    catch {}
    clearTimeout(timer)
    if (this.ctx.state !== 'running') {
      this.needsGesture = true
      if (this.ran) {
        this.ran = false
        this.changed()
      }
    }
  }

  private transition(p: Promise<void>) {
    this.busy = true
    p.catch(() => {}).finally(() => {
      this.busy = false
      this.reconcile() // anything that came in meanwhile
    })
  }

  private changed() {
    this.onChange()
  }
}
