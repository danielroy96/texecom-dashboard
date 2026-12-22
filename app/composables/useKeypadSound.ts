import type { AreaTiming } from '~/utils/soundInputs'
import type { KeypadSetup } from '~/utils/sounds'
import type { SounderMessage, SounderReply } from '~/worklets/keypadSounder'
import { AudioGate } from '~/utils/audioGate'
import { areaFlag, areaMask, areaSounds, setOrUnsetDone } from '~/utils/soundInputs'
import { ALL_TONES, SOUND } from '~/utils/sounds'

// The keypad card's speaker: plays what the panel's keypads play.
//
// The firmware's sound logic runs in an audio worklet (worklets/keypadSounder); this feeds it the
// panel's state as the app sees it, keypad 1's sounder options, areas and volume, and each zone's
// chime. Off until turned on: browsers only start sound after a click, and it's remembered on this
// device. While it's on and the keypad card is on screen, it sounds as the panel says. The audio is
// suspended while the panel is silent (the worklet says when), so the browser only shows the tab
// as playing while it is; anything that can make a sound resumes it first (utils/audioGate, which
// also starts it again after the browser has stopped it).
//
// Browsers only start audio in a click or key event's handler, so the audio is started there, never
// after an await. Every click or key on the page while the sound is on and not playing tries again.

const STORE = 'texecom-keypad-sound'

/** The sounds the card offers to try. */
export const TRIES = [
  {
    id: 'exit',
    label: 'Exit',
    message: {
      areas: { exit: 1 },
      ms: 3000,
    },
  },
  {
    id: 'exit-ending',
    label: 'Exit, last 6 seconds',
    message: {
      areas: { exit: 1, exitEnding: 1 },
      ms: 3000,
    },
  },
  {
    id: 'fault',
    label: 'Exit with a zone open',
    message: {
      areas: { exit: 1, ready: 0 },
      ms: 3000,
    },
  },
  {
    id: 'entry',
    label: 'Entry',
    message: {
      areas: { entry: 1 },
      ms: 3000,
    },
  },
  {
    id: 'entry-quiet',
    label: 'Entry, part armed',
    message: {
      areas: { entry: 1, entryQuiet: 1 },
      ms: 3000,
    },
  },
  {
    id: 'chime1',
    label: 'Chime 1',
    message: {
      areas: { chimeOn: 1 },
      chime: 1,
      ms: 1200,
    },
  },
  {
    id: 'chime2',
    label: 'Chime 2',
    message: {
      areas: { chimeOn: 1 },
      chime: 2,
      ms: 3000,
    },
  },
  {
    id: 'chime3',
    label: 'Chime 3',
    message: {
      areas: { chimeOn: 1 },
      chime: 3,
      ms: 4800,
    },
  },
  {
    id: 'accept',
    label: 'Accept',
    message: { oneShot: SOUND.accept, ms: 700 },
  },
  {
    id: 'error',
    label: 'Error',
    message: { oneShot: SOUND.error, ms: 700 },
  },
  {
    id: 'alarm',
    label: 'Alarm',
    message: {
      areas: { alarm: 1 },
      ms: 3000,
    },
  },
  {
    id: 'fire',
    label: 'Fire',
    message: {
      areas: { fire: 1 },
      ms: 3000,
    },
  },
] as const

const enabled = ref(stored())
const playing = ref(false)
const problem = ref<string | null>(null)
const trying = ref<string | null>(null)
let shown = 0 // keypad cards on screen
let gate: AudioGate | null = null
let ready: Promise<void> | null = null // the worklet loaded
let node: AudioWorkletNode | null = null
let gestureAt = 0 // when a click on the page started the sound
let gen = 0 // messages sent to the worklet

function stored() {
  try {
    return localStorage.getItem(STORE) === 'on'
  }
  catch {
    return false
  }
}
function remember(on: boolean) {
  try {
    localStorage.setItem(STORE, on ? 'on' : 'off')
  }
  catch {}
}

/** Sends the worklet a message. `wake`: it may make a sound, so the audio resumes if it's suspended. */
function send(m: SounderMessage, wake = false) {
  if (!node)
    return
  gen++
  node.port.postMessage({ ...m, gen })
  if (wake)
    gate?.wake(gen)
}

function onReply(r: SounderReply) {
  if (r.type === 'testDone')
    trying.value = null
  else if (r.type === 'quiet')
    gate?.quiet(r.gen) // silent since message r.gen: suspend, unless something may sound since
}

/** The sound is on and a keypad card is on screen. */
function wanted() {
  return enabled.value && shown > 0
}

/**
 * Sets up the audio, if it isn't yet, and lets the gate start it. Synchronous up to the returned
 * promise (the worklet loading), so that in a click's handler the start is inside the click.
 */
function startAudio(): Promise<void> {
  if (!ready) {
    const c = new AudioContext()
    const g = new AudioGate(c, () => {
      playing.value = g.playing
    })
    c.addEventListener('statechange', () => g.reconcile())
    gate = g
    ready = (async () => {
      const { default: url } = await import('~/worklets/keypadSounder.ts?worker&url')
      await c.audioWorklet.addModule(url)
      const n = new AudioWorkletNode(c, 'keypad-sounder', {
        numberOfInputs: 0,
        outputChannelCount: [1],
      })
      n.port.onmessage = e => onReply(e.data as SounderReply)
      // The keypad's small speaker: no bass, soft top.
      n.connect(new BiquadFilterNode(c, { type: 'highpass', frequency: 300, Q: 0.7 }))
        .connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: 6000, Q: 0.7 }))
        .connect(new GainNode(c, { gain: 0.5 }))
        .connect(c.destination)
      node = n
    })()
    ready.catch(() => {
      // Start afresh next time.
      ready = null
      gate = null
      g.setWanted(false)
      void c.close()
    })
  }
  gate!.setWanted(wanted())
  return ready
}

/**
 * Any click or key on the page (pointerdown for a mouse, pointerup for touch, keydown: the events
 * browsers let start audio). While the sound is on but not playing, this starts it.
 */
function onGesture() {
  if (!wanted() || problem.value)
    return
  if (!playing.value)
    gestureAt = Date.now()
  if (!gate)
    void startAudio().catch(() => {})
  gate?.gesture()
}

if (import.meta.client) {
  for (const type of ['pointerdown', 'pointerup', 'keydown'])
    document.addEventListener(type, onGesture, true)
  // Back from the background (Safari may have stopped the audio meanwhile).
  document.addEventListener('visibilitychange', () => gate?.reconcile())
}

export function useKeypadSound() {
  const { state, streaming } = usePanel()
  const config = useConfig()
  const readAlerts = useSharedRead('alerts')

  const keypad = ref<KeypadSetup>({ ...ALL_TONES })
  const zoneChime = new Map<number, number>()
  const timing: Record<number, AreaTiming> = {}
  const exitStarted: Record<number, number> = {}
  const lastActive = new Map<number, boolean>()
  const lastStates = new Map<number, string>()
  let chirpsFrom = 0 // no set/unset chirps before this: just after the stream came back, a change is old news
  let chimeOn = 0
  let exitSilenced = 0
  let loaded = false
  let ticker: ReturnType<typeof setInterval> | undefined
  let chimeTicker: ReturnType<typeof setInterval> | undefined

  async function loadSettings() {
    const [kp, zones, areas] = await Promise.allSettled([
      config.items('keypads'),
      config.items('zones'),
      config.items('areas'),
    ])
    if (kp.status === 'fulfilled') {
      const k = kp.value.find(i => i.number === 1)?.values
      if (k) {
        keypad.value = {
          areas: areaMask(k.areas) || 0xFF,
          options: areaMask(k.sounder) & 0x7F,
          volume: typeof k.volume === 'number'
            ? k.volume
            : ALL_TONES.volume,
        }
      }
    }
    if (zones.status === 'fulfilled') {
      for (const z of zones.value) {
        zoneChime.set(z.number, typeof z.values.chime === 'number'
          ? z.values.chime
          : 0)
      }
    }
    if (areas.status === 'fulfilled') {
      for (const a of areas.value) {
        const exit = a.values.exit_time
        const mode = a.values.arming_mode
        timing[a.number] = {
          exitSeconds: typeof exit === 'number'
            ? exit
            : 0,
          timed: mode === 2 || mode === 4,
        }
      }
    }
    send({
      type: 'keypad',
      keypad: { ...keypad.value },
    })
  }

  /** Chime on or off (Connect area flag 39), from the gateway's alerts (which carry the raw flags). */
  async function loadChime(maxAge?: number) {
    try {
      const a = await readAlerts(maxAge)
      const f = areaFlag(a.area_flags, 39)
      if (f !== null)
        chimeOn = f
    }
    catch {}
  }

  function update() {
    const s = state.value
    const now = Date.now()
    for (const [key, a] of Object.entries(s?.areas ?? {})) {
      if (a.state === 'arming')
        exitStarted[Number(key)] ??= now
      else
        delete exitStarted[Number(key)]
    }
    // While the event stream is down the area states may be stale (an exit that has since ended):
    // stay quiet rather than sound them.
    const areas = areaSounds(streaming.value ? s : null, { now, exitStarted, timing, chimeOn })
    exitSilenced &= areas.exit // a silenced exit tone comes back for the next exit
    const k = keypad.value.areas
    send({ type: 'areas', areas, exitSilenced }, !!((areas.alarm | areas.fire | areas.entry | areas.exit) & k))
    // A set or unset finished: the panel's accept tone (0xE0A42).
    if (setOrUnsetDone(lastStates, s) & k && streaming.value && now >= chirpsFrom)
      send({ type: 'oneShot', bit: SOUND.accept }, true)
  }

  /** Zones that have just opened chime (when chime's on in their areas). */
  function zonesOpened() {
    for (const [key, z] of Object.entries(state.value?.zones ?? {})) {
      const n = Number(key)
      const was = lastActive.get(n)
      lastActive.set(n, z.active === true)
      if (was === false && z.active === true) {
        const chime = zoneChime.get(n) ?? 0
        send({ type: 'zone', areas: z.areas, chime }, chime > 0 && !!(chimeOn & z.areas))
      }
    }
  }

  watch(state, () => {
    zonesOpened()
    update()
  }, { deep: true })
  watch(streaming, (up) => {
    if (up)
      chirpsFrom = Date.now() + 5000 // the state is re-read on reconnecting
    update()
  })

  async function begin() {
    try {
      problem.value = null
      await startAudio()
      if (!loaded) {
        loaded = true
        await Promise.all([
          loadSettings(),
          loadChime(0), // with the alerts card's own read, when both have just opened
        ])
      }
      else {
        send({
          type: 'keypad',
          keypad: { ...keypad.value },
        })
      }
      zonesOpened()
      update()
      clearInterval(ticker)
      clearInterval(chimeTicker)
      ticker = setInterval(update, 500) // the exit tone's last seconds
      chimeTicker = setInterval(loadChime, 60_000, 30_000) // the alerts card may have just read them
    }
    catch (err) {
      problem.value = (err as Error).message || 'The browser wouldn\'t start the sound.'
      playing.value = false
    }
  }

  function pause() {
    clearInterval(ticker)
    clearInterval(chimeTicker)
    gate?.setWanted(wanted())
  }

  async function toggle() {
    if (enabled.value && Date.now() - gestureAt < 1000)
      return // this click started the sound: it isn't also a click to turn it off
    enabled.value = !enabled.value
    remember(enabled.value)
    if (enabled.value)
      await begin()
    else
      pause()
  }

  /** Plays one of TRIES (turning the sound on). */
  async function tryOut(id: string) {
    const t = TRIES.find(x => x.id === id)
    if (!t)
      return
    if (!playing.value) {
      enabled.value = true
      remember(true)
      await begin()
    }
    trying.value = id
    send({ type: 'test', ...t.message }, true)
  }

  function stopTrying() {
    send({ type: 'stopTest' })
    trying.value = null
  }

  /**
   * A key pressed on the app's keypad: its click and, for Chime, what the panel plays. During exit,
   * Chime silences the exit tone (0xC0A1C); otherwise it turns chime on (one chime burst) or off
   * (the accept tone), which shows in the area flags a moment later.
   */
  function keyPressed(key: string) {
    if (!playing.value)
      return
    send({ type: 'click' }, true)
    if (key !== 'chime')
      return
    const exiting = areaSounds(state.value, {
      now: Date.now(),
      exitStarted,
      timing,
      chimeOn,
    }).exit & keypad.value.areas
    if (exiting) {
      exitSilenced ^= exiting
      update()
      return
    }
    const before = chimeOn
    setTimeout(async () => {
      await loadChime()
      const k = keypad.value.areas
      if (chimeOn & ~before & k)
        send({ type: 'chimeOn', areas: chimeOn & ~before }, true)
      else if (before & ~chimeOn & k)
        send({ type: 'oneShot', bit: SOUND.accept }, true)
    }, 1500)
  }

  onMounted(() => {
    shown++
    // Before any click the browser won't play: the first click or key on the page starts it.
    if (enabled.value)
      void begin()
  })
  onBeforeUnmount(() => {
    shown--
    pause()
  })

  return {
    enabled: readonly(enabled),
    playing: readonly(playing),
    problem: readonly(problem),
    trying: readonly(trying),
    keypad: readonly(keypad),
    toggle,
    tryOut,
    stopTrying,
    keyPressed,
  }
}
