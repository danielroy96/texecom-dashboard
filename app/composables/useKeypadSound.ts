import type { AreaTiming } from '~/utils/soundInputs'
import type { KeypadSetup } from '~/utils/sounds'
import type { Item } from '~/utils/types'
import type { SounderMessage } from '~/worklets/keypadSounder'
import { areaFlag, areaMask, areaSounds } from '~/utils/soundInputs'
import { ALL_TONES, SOUND } from '~/utils/sounds'

// The keypad card's speaker: plays what the panel's keypads play (alarm roadmap task 15).
//
// The firmware's sound logic runs in an audio worklet (worklets/keypadSounder); this feeds it the
// panel's state as the app sees it, keypad 1's sounder options, areas and volume, and each zone's
// chime. Off until turned on: browsers only start sound after a click, and it's remembered on this
// device. While it's on and the keypad card is on screen, it sounds as the panel says.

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
    label: 'Entry, part set',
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
      ms: 1000,
    },
  },
  {
    id: 'chime2',
    label: 'Chime 2',
    message: {
      areas: { chimeOn: 1 },
      chime: 2,
      ms: 2800,
    },
  },
  {
    id: 'chime3',
    label: 'Chime 3',
    message: {
      areas: { chimeOn: 1 },
      chime: 3,
      ms: 4600,
    },
  },
  {
    id: 'accept',
    label: 'Accept',
    message: { oneShot: SOUND.accept, ms: 300 },
  },
  {
    id: 'error',
    label: 'Error',
    message: { oneShot: SOUND.error, ms: 300 },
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
const waitingForClick = ref(false)
const problem = ref<string | null>(null)
const trying = ref<string | null>(null)
let ctx: AudioContext | null = null
let node: AudioWorkletNode | null = null
let gestureAt = 0 // when a click on the page started the sound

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

function send(m: SounderMessage) {
  node?.port.postMessage(m)
}

/** Starts the audio (from a click, or the browser won't play it). */
async function startAudio() {
  if (!ctx) {
    const c = new AudioContext()
    const { default: url } = await import('~/worklets/keypadSounder.ts?worker&url')
    await c.audioWorklet.addModule(url)
    const n = new AudioWorkletNode(c, 'keypad-sounder', {
      numberOfInputs: 0,
      outputChannelCount: [1],
    })
    n.port.onmessage = (e) => {
      if ((e.data as { type?: string })?.type === 'testDone')
        trying.value = null
    }
    // The keypad's small speaker: no bass, soft top.
    n.connect(new BiquadFilterNode(c, { type: 'highpass', frequency: 300, Q: 0.7 }))
      .connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: 6000, Q: 0.7 }))
      .connect(new GainNode(c, { gain: 0.5 }))
      .connect(c.destination)
    ctx = c
    node = n
  }
  await ctx.resume()
  playing.value = ctx.state === 'running'
}

export function useKeypadSound() {
  const { state } = usePanel()
  const { api } = useApi()

  const keypad = ref<KeypadSetup>({ ...ALL_TONES })
  const zoneChime = new Map<number, number>()
  const timing: Record<number, AreaTiming> = {}
  const exitStarted: Record<number, number> = {}
  const lastActive = new Map<number, boolean>()
  let chimeOn = 0
  let exitSilenced = 0
  let loaded = false
  let ticker: ReturnType<typeof setInterval> | undefined
  let chimeTicker: ReturnType<typeof setInterval> | undefined

  async function loadSettings() {
    const [kp, zones, areas] = await Promise.allSettled([
      api<{ items: Item[] }>('config/keypads'),
      api<{ items: Item[] }>('config/zones'),
      api<{ items: Item[] }>('config/areas'),
    ])
    if (kp.status === 'fulfilled') {
      const k = kp.value.items.find(i => i.number === 1)?.values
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
      for (const z of zones.value.items) {
        zoneChime.set(z.number, typeof z.values.chime === 'number'
          ? z.values.chime
          : 0)
      }
    }
    if (areas.status === 'fulfilled') {
      for (const a of areas.value.items) {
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
  async function loadChime() {
    try {
      const a = await api<{ area_flags?: string }>('alerts')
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
    const areas = areaSounds(s, { now, exitStarted, timing, chimeOn })
    exitSilenced &= areas.exit // a silenced exit tone comes back for the next exit
    send({ type: 'areas', areas, exitSilenced })
  }

  /** Zones that have just opened chime (when chime's on in their areas). */
  function zonesOpened() {
    for (const [key, z] of Object.entries(state.value?.zones ?? {})) {
      const n = Number(key)
      const was = lastActive.get(n)
      lastActive.set(n, z.active === true)
      if (was === false && z.active === true)
        send({ type: 'zone', areas: z.areas, chime: zoneChime.get(n) ?? 0 })
    }
  }

  watch(state, () => {
    zonesOpened()
    update()
  }, { deep: true })

  async function begin() {
    try {
      await startAudio()
      waitingForClick.value = false
      problem.value = null
      if (!loaded) {
        loaded = true
        await Promise.all([
          loadSettings(),
          loadChime(),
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
      chimeTicker = setInterval(loadChime, 60_000)
    }
    catch (err) {
      problem.value = (err as Error).message || 'The browser wouldn\'t start the sound.'
      playing.value = false
    }
  }

  function pause() {
    clearInterval(ticker)
    clearInterval(chimeTicker)
    void ctx?.suspend()
    playing.value = false
  }

  /** Waits for any click or key on the page: browsers don't start sound before one. */
  function onFirstGesture() {
    waitingForClick.value = true
    const go = () => {
      gestureAt = Date.now()
      document.removeEventListener('pointerdown', go, true)
      document.removeEventListener('keydown', go, true)
      if (enabled.value)
        void begin()
    }
    document.addEventListener('pointerdown', go, true)
    document.addEventListener('keydown', go, true)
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
    send({ type: 'test', ...t.message })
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
    send({ type: 'click' })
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
        send({ type: 'chimeOn', areas: chimeOn & ~before })
      else if (before & ~chimeOn & k)
        send({ type: 'oneShot', bit: SOUND.accept })
    }, 1500)
  }

  onMounted(() => {
    if (!enabled.value)
      return
    if (ctx)
      void begin()
    else
      onFirstGesture()
  })
  onBeforeUnmount(pause)

  return {
    enabled: readonly(enabled),
    playing: readonly(playing),
    waitingForClick: readonly(waitingForClick),
    problem: readonly(problem),
    trying: readonly(trying),
    keypad: readonly(keypad),
    toggle,
    tryOut,
    stopTrying,
    keyPressed,
  }
}
