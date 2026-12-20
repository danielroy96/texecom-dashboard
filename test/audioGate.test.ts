import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioGate } from '~/utils/audioGate'

/**
 * An AudioContext as browsers treat one: resume() only works once the page is allowed to play
 * (a click), and until then stays pending, as the Web Audio spec says; a later resume that works
 * settles the pending ones too. State changes land a moment after the call, as in Safari.
 */
class FakeContext {
  state = 'suspended'
  allowed = false
  resumes = 0
  suspends = 0
  private pending: (() => void)[] = []
  onstate = () => {}

  resume() {
    this.resumes++
    return new Promise<void>((resolve) => {
      this.pending.push(resolve)
      if (this.allowed)
        this.run()
    })
  }

  suspend() {
    this.suspends++
    return Promise.resolve().then(() => this.set('suspended'))
  }

  /** The browser stops it (Safari, when the screen locks). */
  interrupt() {
    this.set('interrupted')
  }

  private run() {
    void Promise.resolve().then(() => {
      this.set('running')
      for (const r of this.pending.splice(0))
        r()
    })
  }

  private set(s: string) {
    if (this.state === s)
      return
    this.state = s
    this.onstate()
  }
}

function setup(allowed: boolean) {
  const ctx = new FakeContext()
  ctx.allowed = allowed
  const gate = new AudioGate(ctx, () => {}, 2000)
  ctx.onstate = () => gate.reconcile()
  return { ctx, gate }
}

/** Lets the promises and the state changes settle. */
async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms)
}

describe('audioGate', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs once to find out it may, then suspends while nothing can sound', async () => {
    const { ctx, gate } = setup(true)
    gate.setWanted(true)
    await settle()
    expect(gate.playing).toBe(true)
    expect(ctx.state).toBe('suspended')
  })

  it('waits for a click when the browser won\'t start it, and a click starts it', async () => {
    const { ctx, gate } = setup(false)
    gate.setWanted(true)
    await settle(2500)
    expect(gate.waitingForClick).toBe(true)
    const tries = ctx.resumes
    await settle(10_000)
    expect(ctx.resumes).toBe(tries) // no retrying in a loop

    ctx.allowed = true // the click
    gate.gesture()
    await settle()
    expect(gate.playing).toBe(true)
    expect(gate.waitingForClick).toBe(false)
  })

  it('starts when a click lets an earlier, pending resume finish', async () => {
    const { ctx, gate } = setup(false)
    gate.setWanted(true)
    await settle(2500)
    ctx.allowed = true
    void ctx.resume() // a resume from something else in the click
    await settle()
    expect(gate.playing).toBe(true)
  })

  it('resumes for a sound and suspends once the worklet says it is quiet', async () => {
    const { ctx, gate } = setup(true)
    gate.setWanted(true)
    await settle()
    gate.wake(5)
    await settle()
    expect(ctx.state).toBe('running')
    gate.quiet(4) // silent since a message before the sound: not yet
    await settle()
    expect(ctx.state).toBe('running')
    gate.quiet(5)
    await settle()
    expect(ctx.state).toBe('suspended')
  })

  it('a sound while it is suspending resumes it straight after', async () => {
    const { ctx, gate } = setup(true)
    gate.setWanted(true)
    await settle()
    gate.wake(1)
    await settle()
    gate.quiet(1) // the suspend starts...
    gate.wake(2) // ...and a chime comes before it lands
    await settle()
    expect(ctx.state).toBe('running')
  })

  it('starts again after the browser stops it while something is sounding', async () => {
    const { ctx, gate } = setup(true)
    gate.setWanted(true)
    await settle()
    gate.wake(1)
    await settle()
    ctx.interrupt()
    await settle()
    expect(ctx.state).toBe('running')
  })

  it('after the browser stops it and won\'t resume, says so and takes the next click', async () => {
    const { ctx, gate } = setup(true)
    gate.setWanted(true)
    await settle()
    gate.wake(1)
    await settle()
    ctx.allowed = false
    ctx.interrupt()
    await settle(2500)
    expect(gate.waitingForClick).toBe(true)
    ctx.allowed = true
    gate.gesture()
    await settle()
    expect(ctx.state).toBe('running')
    expect(gate.playing).toBe(true)
  })

  it('suspends when the sound is turned off or the card goes, whatever is sounding', async () => {
    const { ctx, gate } = setup(true)
    gate.setWanted(true)
    await settle()
    gate.wake(1)
    await settle()
    gate.setWanted(false)
    await settle()
    expect(ctx.state).toBe('suspended')
    expect(gate.playing).toBe(false)
    gate.gesture() // clicks while it's off do nothing
    await settle()
    expect(ctx.state).toBe('suspended')
  })
})
