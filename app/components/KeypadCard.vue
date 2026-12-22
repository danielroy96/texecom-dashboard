<script setup lang="ts">
import type { KeypadScreen } from '~/utils/types'

// The overview's keypad, drawn like the Premier Elite LCD keypad on the wall: what its screen
// shows right now (read from the panel every second while this is on screen), its indicators
// worked out from the panel's state, and its keys, which press the same keys on the panel's
// virtual keypad. Keys only work while the screen is live, so you can see what they do.
//
// The picker below the keys switches to a wired keypad's screen (the hall keypad): read-only,
// read from the panel's memory, so it pauses while the panel isn't taking UDL (for about a
// minute after someone types at a keypad).
//
// Everything is placed in percentages of the case, measured from a photo of the real keypad,
// and sized in container units. On small phones the case and key grid have minimum
// heights so the two halves of the rocker each have at least a 24 px touch target.

const { info, state } = usePanel()
const { api } = useApi()
const sound = useKeypadSound()

const APP: KeypadScreen = {
  id: 'app',
  label: 'This app',
  keys: true,
}
// The last list shows at once, so coming back needn't look them up first.
const { data: keypads, error: readError, current: listCurrent, refetch: loadScreens } = usePanelRead('display/screens')
const readChime = useSharedRead('chime')
const screens = computed(() => keypads.value?.screens?.length
  ? keypads.value.screens
  : [APP])
const STORE = 'texecom-keypad-screen'
const selected = ref(storedScreen())
function storedScreen() {
  try {
    return localStorage.getItem(STORE) ?? 'app'
  }
  catch {
    return 'app'
  }
}
watch(selected, (id) => {
  try {
    localStorage.setItem(STORE, id)
  }
  catch {}
})
const current = computed(() => screens.value.find(s => s.id === selected.value) ?? APP)
// The saved keypad's stream starts at once, before the list of keypads confirms it (a keypad
// that's gone is refused, and the list then puts This app back).
const { screen: display, error, errorCode, connected, paused } = useDisplay(selected)

const screensError = computed(() => readError.value
  ? explainError(readError.value)
  : null)
// Don't briefly show or enable This app while looking up a saved wired keypad.
const pending = computed(() => current.value.id !== selected.value)
const screen = computed(() => pending.value ? null : display.value)
// Only a new list can say a keypad has gone. A failed read keeps the saved selection, so a retry
// can restore it.
watch(keypads, () => {
  if (keypads.value && !screens.value.some(s => s.id === selected.value))
    selected.value = APP.id
})

const pickerItems = computed(() => screens.value.map(s => ({
  label: s.label,
  value: s.id,
})))

// Only areas with zones: an empty area never reads ready, which would keep the light off.
const areaStates = computed(() => areasInUse(state.value))
// The lights the panel sends its keypads, when the service has read them (texecom-service reads
// the byte in the background); otherwise they're worked out from the area states.
const leds = computed(() => screen.value?.leds)
const indicators = computed(() => {
  const l = leds.value
  const mains = l
    ? !l.mains_off
    : state.value?.conditions.mains
  const alarm = areaStates.value.some(a => a.state === 'triggered')
  const derivedArmed = areaStates.value.some(a => a.state?.startsWith('armed') || a.state === 'arming' || a.state === 'pending')
  const unconfirmed = !areaStates.value.length || areaStates.value.some(a => !a.state || !AREA_STATES[a.state] || a.state === 'unknown')
  const derivedReady = areaStates.value.length > 0 && areaStates.value.every(a => a.state === 'disarmed' && a.ready === true)
  const armed = l ? l.armed : derivedArmed
  const ready = l ? l.ready : derivedReady
  const extra = l
    ? [l.attention && 'needs attention (reset required, service due or confirm devices)', l.omitted && 'zones omitted'].filter(Boolean).join('; ')
    : ''
  const armedText = unconfirmed && !l
    ? 'Area status unknown'
    : 'Unarmed'
  const readinessText = !l && (unconfirmed || areaStates.value.some(a => a.ready === null))
    ? 'Readiness unknown'
    : 'Not ready'
  // The panel blanks all but the mains light until a code is entered at a keypad (firmware:
  // while RAM 0x3831 is zero), on the hall keypad too. Seen as nothing but bit 0 while the area
  // states say a light would be on: the lights stay off, as on the wall, and the hint says why.
  const hidden = !!l && (l.raw & 0xFE) === 0 && (derivedArmed || derivedReady)
  const why = '. The panel hides its lights until a code is entered at a keypad'
  return [
    {
      icon: 'i-lucide-power',
      color: 'green',
      top: '14.3%',
      on: mains === true,
      blink: mains === false,
      hint: (mains === false
        ? 'Power: on battery'
        : mains ? 'Power: mains on' : 'Power: mains unknown'),
    },
    {
      icon: 'i-lucide-house',
      color: 'red',
      top: '22.7%',
      on: armed || alarm,
      blink: alarm,
      hint: hidden && derivedArmed && !alarm
        ? `Off${why}; the area is armed`
        : (alarm
            ? 'Alarm'
            : armed
              ? 'Armed'
              : armedText) + (extra
            ? `; ${extra}`
            : ''),
    },
    {
      icon: 'i-lucide-check',
      color: 'green',
      top: '30.8%',
      on: ready,
      blink: false,
      hint: hidden && derivedReady
        ? `Off${why}; the panel reports the area ready to arm`
        : ready ? 'Ready to arm' : readinessText,
    },
  ]
})

function indicatorLabel(hint: string) {
  return leds.value
    ? hint
    : `${hint} (from panel status)`
}

const busyError = computed(() => errorCode.value === 'udl_busy')
const panelLive = useLivePanel()
const live = computed(() => panelLive.value && !!screen.value && connected.value && !error.value && !paused.value)
const acceptsKeys = computed(() => listCurrent.value && !pending.value && current.value.keys && !!info.value?.controls?.keypad)
const canPress = computed(() => live.value && acceptsKeys.value)
function keyTitle(name: string) {
  if (!acceptsKeys.value)
    return `${name} (read only)`
  return live.value
    ? name
    : `${name} (when the screen is live)`
}

// Presses go one at a time, in order. Nothing here records which keys: digits are codes.
const toast = useToast()
const pressing = ref<string | null>(null)
let queue: Promise<void> = Promise.resolve()
function press(key: string) {
  if (!canPress.value)
    return
  sound.keyPressed(key)
  queue = queue.then(async () => {
    if (!canPress.value)
      return
    pressing.value = key
    try {
      await api('keypad', {
        method: 'POST',
        body: { key },
      })
    }
    catch (err) {
      toast.add({
        title: 'The panel didn\'t take that key',
        description: explainError(err, { busy: 'The app is in the middle of something else on the keypad (a test, say). Try again when it\'s done.' }),
        color: 'error',
        icon: 'i-lucide-circle-x',
      })
    }
    finally {
      pressing.value = null
      // A keypad press can change the switch in Areas, even when the reply was lost.
      if (key === 'chime')
        void readChime().catch(() => {}) // the Areas card shows the failed read and retry
    }
  })
}

// The speaker: what the panel's keypads play, worked out as the panel's firmware does.
const soundButton = computed(() => {
  const volume = `volume ${sound.keypad.value.volume} of 8`
  if (sound.problem.value)
    return { icon: 'i-lucide-volume-x', colour: 'error' as const, hint: `The sound wouldn't start: ${sound.problem.value}` }
  if (sound.playing.value)
    return { icon: 'i-lucide-volume-2', colour: 'primary' as const, hint: `Sound on: exit, entry, chime and alarm tones as keypad 1 plays them (its tones, areas and ${volume}). Click to turn it off.` }
  if (sound.enabled.value)
    return { icon: 'i-lucide-volume-1', colour: 'warning' as const, hint: 'Sound is on, but the browser waits for a click on the page before it plays anything.' }
  return { icon: 'i-lucide-volume-off', colour: 'neutral' as const, hint: 'Sound off. Turn it on to hear the keypad\'s tones (exit, entry, chime, alarm) while this page is open.' }
})
const tryItems = computed(() => [
  [
    { label: 'Try a sound', type: 'label' as const },
  ],
  TRIES.map(t => ({
    label: t.label,
    icon: sound.trying.value === t.id
      ? 'i-lucide-square'
      : 'i-lucide-play',
    onSelect: () => sound.trying.value === t.id
      ? sound.stopTrying()
      : sound.tryOut(t.id),
  })),
])

const status = computed(() => {
  if (!panelLive.value)
    return { text: 'Last known', detail: 'Waiting for fresh panel status', colour: 'neutral' as const }
  if (paused.value)
    return { text: 'Paused', detail: 'Not reading the panel while this tab is in the background.', colour: 'neutral' as const }
  if (screensError.value)
    return { text: 'Unavailable', detail: 'Read the keypad list again to confirm the selected keypad.', colour: 'neutral' as const }
  if (!listCurrent.value)
    return { text: 'Checking', detail: 'Checking which keypads are available.', colour: 'neutral' as const }
  if (busyError.value)
    return { text: 'Waiting', detail: 'The panel pauses keypad reads for about a minute after a keypress and while an engineer uses the menu. Updates resume automatically.', colour: 'warning' as const }
  if (error.value)
    return { text: 'Unavailable', detail: error.value, colour: 'warning' as const }
  if (live.value) {
    if (!acceptsKeys.value) {
      const detail = current.value.id === APP.id || !info.value?.controls?.keypad
        ? 'Keypad controls are turned off in the alarm service.'
        : `Use the keys on ${current.value.label} or switch to This app to press keys here.`
      return { text: 'Read only', detail, colour: 'success' as const }
    }
    return { text: 'Live', detail: 'Read from the panel every second while this page is open.', colour: 'success' as const }
  }
  if (screen.value)
    return { text: 'Last known', detail: 'Waiting for a fresh keypad display before enabling keys.', colour: 'neutral' as const }
  return { text: 'Connecting', detail: 'Waiting for the panel…', colour: 'neutral' as const }
})

interface Key { label?: string, letters?: string, icon?: string, name: string, key?: string, col: number, row: number, rows?: number }
// Columns 1-3 are the number pad; column 4 is a gap; 5 and 6 are the function keys.
const keys: Key[] = [
  {
    label: '1',
    name: '1',
    col: 1,
    row: 1,
  },
  {
    label: '2',
    letters: 'abc',
    name: '2',
    col: 2,
    row: 1,
  },
  {
    label: '3',
    letters: 'def',
    name: '3',
    col: 3,
    row: 1,
  },
  {
    label: '4',
    letters: 'ghi',
    name: '4',
    col: 1,
    row: 2,
  },
  {
    label: '5',
    letters: 'jkl',
    name: '5',
    col: 2,
    row: 2,
  },
  {
    label: '6',
    letters: 'mno',
    name: '6',
    col: 3,
    row: 2,
  },
  {
    label: '7',
    letters: 'pqrs',
    name: '7',
    col: 1,
    row: 3,
  },
  {
    label: '8',
    letters: 'tuv',
    name: '8',
    col: 2,
    row: 3,
  },
  {
    label: '9',
    letters: 'wxyz',
    name: '9',
    col: 3,
    row: 3,
  },
  {
    icon: 'i-lucide-check',
    name: 'Yes',
    key: 'yes',
    col: 1,
    row: 4,
  },
  {
    label: '0',
    letters: '⎵',
    name: '0',
    col: 2,
    row: 4,
  },
  {
    icon: 'i-lucide-x',
    name: 'No',
    key: 'no',
    col: 3,
    row: 4,
  },
  {
    icon: 'i-lucide-house',
    name: 'Area',
    key: 'area',
    col: 5,
    row: 1,
  },
  {
    icon: 'i-lucide-music',
    name: 'Chime',
    key: 'chime',
    col: 5,
    row: 2,
  },
  {
    icon: 'i-lucide-house-plus',
    name: 'Part arm',
    key: 'part',
    col: 5,
    row: 3,
  },
  {
    icon: 'i-lucide-door-open',
    name: 'Omit',
    key: 'omit',
    col: 5,
    row: 4,
  },
  {
    icon: 'i-lucide-rotate-ccw',
    name: 'Reset',
    key: 'reset',
    col: 6,
    row: 1,
  },
  {
    name: 'Up and down',
    col: 6,
    row: 2,
    rows: 2,
  },
  {
    icon: 'i-lucide-menu',
    name: 'Menu',
    key: 'menu',
    col: 6,
    row: 4,
  },
]

// The keypad is a physical object: the same colours in light and dark mode.
const casing = {
  aspectRatio: '404 / 308',
  containerType: 'inline-size',
  background: 'linear-gradient(180deg, #f7f6f1 0%, #ecebe5 100%)',
  boxShadow: '0 1px 2px rgb(0 0 0 / 0.25), 0 8px 24px rgb(0 0 0 / 0.18), inset 0 1px 0 #fff',
}
const bezel = {
  left: '1.5%',
  top: '2.6%',
  width: '97%',
  height: '35.7%',
  background: '#1b1d22',
  boxShadow: 'inset 0 0.3cqw 0.8cqw rgb(0 0 0 / 0.6)',
}
const keyStyle = {
  background: 'linear-gradient(180deg, #ffffff 0%, #eef0f6 100%)',
  color: '#1f2a5a',
  boxShadow: '0 0 0 0.35cqw #5a74ff, 0 0 1.6cqw 0.2cqw rgb(70 100 255 / 0.55), 0 0.2cqw 0.2cqw rgb(0 0 0 / 0.2)',
}
const blueLed = { background: '#5b78ff', boxShadow: '0 0 1cqw 0.3cqw rgb(90 120 255 / 0.9)' }
// The indicator LEDs, as on the real keypad: power and ready green, armed red. Lit, a bright
// lens with a glow; unlit, the same lens dark, still faintly coloured.
const ledLit: Record<string, Record<string, string>> = {
  green: { background: 'radial-gradient(circle at 35% 35%, #d9ffe2 0%, #46f06e 35%, #14b33a 100%)', boxShadow: '0 0 1cqw 0.35cqw rgb(60 240 110 / 0.75)' },
  red: { background: 'radial-gradient(circle at 35% 35%, #ffe0dc 0%, #ff4a3a 35%, #c8140a 100%)', boxShadow: '0 0 1cqw 0.35cqw rgb(255 60 45 / 0.75)' },
}
const ledUnlit: Record<string, Record<string, string>> = {
  green: { background: 'radial-gradient(circle at 35% 35%, #3d5544 0%, #16301e 70%)', boxShadow: 'inset 0 0.15cqw 0.3cqw rgb(0 0 0 / 0.6)' },
  red: { background: 'radial-gradient(circle at 35% 35%, #5a3936 0%, #34120f 70%)', boxShadow: 'inset 0 0.15cqw 0.3cqw rgb(0 0 0 / 0.6)' },
}
</script>

<template>
  <div class="@container/keypad divide-y divide-default border-t border-default">
    <div class="p-3 @min-[20rem]/keypad:p-4 @md/keypad:p-6">
      <div class="relative mx-auto min-h-58 w-full max-w-md rounded-lg ring-1 ring-black/10 select-none" :style="casing">
        <!-- The black border around the screen -->
        <div class="absolute rounded-md" :style="bezel" />
        <div class="absolute" :style="{ left: '11.9%', top: '9.1%', width: '73.5%', height: '22.1%' }">
          <KeypadLcd :raw="screen?.raw" :lines="screen?.lines ?? null" :dim="!live" />
        </div>

        <!-- Its three indicators, down the right: a printed symbol, and an LED beside it -->
        <UTooltip v-for="i in indicators" :key="i.icon" :text="indicatorLabel(i.hint)">
          <div
            class="absolute flex -translate-y-1/2 items-center"
            :style="{ left: '87.6%', top: i.top, gap: '1.3cqw' }"
            :aria-label="indicatorLabel(i.hint)"
            role="img"
          >
            <UIcon :name="i.icon" :style="{ width: '3cqw', height: '3cqw', color: '#b9bcc6' }" />
            <span
              class="rounded-full"
              :class="i.blink ? 'animate-led-flash' : ''"
              :style="{ width: '1.6cqw', height: '1.6cqw', ...(i.on || i.blink ? ledLit[i.color] : ledUnlit[i.color]) }"
            />
          </div>
        </UTooltip>

        <!-- Along the bottom of the border: PROX, two lights and the maker's name -->
        <div
          class="absolute flex -translate-y-1/2 items-center font-semibold"
          :style="{ left: '6%', top: '34.3%', gap: '0.8cqw', fontSize: 'max(2.4cqw, 8px)', color: '#b9bcc6', letterSpacing: '0.1em' }"
        >
          <UIcon name="i-lucide-nfc" :style="{ width: '2.9cqw', height: '2.9cqw' }" />
          PROX
        </div>
        <div
          v-for="(light, n) in [{ icon: 'i-lucide-house', left: '28.5%' }, { icon: 'i-lucide-move-up-right', left: '68.5%' }]"
          :key="n"
          class="absolute flex -translate-y-1/2 items-center"
          :style="{ left: light.left, top: '34.3%', gap: '1.4cqw' }"
          aria-hidden="true"
        >
          <UIcon :name="light.icon" :style="{ width: '2.8cqw', height: '2.8cqw', color: '#b9bcc6' }" />
          <span class="rounded-full" :style="{ width: '1.3cqw', height: '1.3cqw', ...blueLed }" />
        </div>
        <div
          class="absolute -translate-1/2 font-bold"
          :style="{ left: '50%', top: '34.3%', fontSize: '3.6cqw', color: '#e6e7eb', letterSpacing: '0.01em' }"
        >
          Texecom
        </div>

        <!-- The keys -->
        <div
          class="absolute grid min-h-27"
          :style="{
            left: '8.4%',
            bottom: '10.7%',
            width: '82.4%',
            height: '41.9%',
            gridTemplateColumns: '1fr 1fr 1fr 0.25fr 1fr 1fr',
            gridTemplateRows: 'repeat(4, 1fr)',
            columnGap: '3.6cqw',
            rowGap: '2.6cqw',
          }"
        >
          <template v-for="k in keys" :key="k.name">
            <!-- The up/down rocker: one key, pressed at either end -->
            <div
              v-if="k.rows === 2"
              class="flex flex-col overflow-hidden rounded-md transition-opacity"
              :class="canPress ? '' : 'opacity-55'"
              :style="{ ...keyStyle, gridColumn: k.col, gridRow: `${k.row} / span 2` }"
            >
              <UTooltip
                v-for="end in [{ key: 'up', name: 'Up', flip: false }, { key: 'down', name: 'Down', flip: true }]"
                :key="end.key"
                :text="keyTitle(end.name)"
                :delay-duration="600"
              >
                <button
                  type="button"
                  :disabled="!canPress"
                  :aria-label="end.name"
                  class="flex flex-1 items-center justify-center transition-[filter] enabled:cursor-pointer enabled:hover:brightness-95 enabled:active:brightness-85 disabled:cursor-not-allowed"
                  :class="pressing === end.key ? 'brightness-85' : ''"
                  @click="press(end.key)"
                >
                  <UIcon name="i-lucide-triangle" :class="end.flip ? 'rotate-180' : ''" :style="{ width: '3cqw', height: '3cqw', fill: 'currentColor' }" />
                </button>
              </UTooltip>
            </div>
            <UTooltip v-else :text="keyTitle(k.name)" :delay-duration="600">
              <button
                type="button"
                :disabled="!canPress"
                :aria-label="k.letters ? `${k.name}${k.letters}` : `Keypad ${k.name}`"
                class="flex items-center justify-center rounded-md transition-[filter] enabled:cursor-pointer enabled:hover:brightness-95 enabled:active:brightness-85 disabled:cursor-not-allowed disabled:opacity-55"
                :class="pressing === (k.key ?? k.label) ? 'brightness-85' : ''"
                :style="{ ...keyStyle, gridColumn: k.col, gridRow: `${k.row} / span 1`, gap: '0.8cqw' }"
                @click="press(k.key ?? k.label!)"
              >
                <UIcon v-if="k.icon" :name="k.icon" :style="{ width: '3.6cqw', height: '3.6cqw' }" />
                <template v-else>
                  <span class="font-semibold" :style="{ fontSize: '3.4cqw' }">{{ k.label }}</span>
                  <span class="leading-none opacity-70" :style="{ fontSize: 'max(2cqw, 8px)' }">{{ k.letters }}</span>
                </template>
              </button>
            </UTooltip>
          </template>
        </div>

        <!-- The fold-down flap along the bottom -->
        <div class="absolute" :style="{ left: '4%', right: '4%', top: '93.5%', height: '0.3cqw', background: 'rgb(0 0 0 / 0.08)' }" />
      </div>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-1 px-3 py-3 @min-[20rem]/keypad:px-4 @min-[22rem]/keypad:gap-2 @md/keypad:px-6">
      <div class="flex min-w-0 flex-1 items-center gap-1 @min-[22rem]/keypad:gap-2">
        <UTooltip v-if="screens.length > 1" text="Which keypad's screen to show">
          <USelect v-model="selected" :items="pickerItems" size="sm" class="min-w-0 flex-1 max-w-28 @max-[22rem]/keypad:ps-2 @max-[22rem]/keypad:pe-6 @sm/keypad:max-w-36" :ui="{ content: 'min-w-36 max-w-[calc(100vw-2rem)]', itemLabel: 'whitespace-normal wrap-anywhere' }" aria-label="Keypad" />
        </UTooltip>
        <div role="status" class="shrink-0">
          <StatusDetails
            title="Keypad status" :label="status.text" :description="status.detail" :color="status.colour"
            class="@max-[20rem]/keypad:gap-0.5 @max-[20rem]/keypad:px-1"
          >
            <USeparator />
            <p v-if="!leds" class="text-xs text-muted">
              Keypad lights unavailable. These indicators use the panel’s power and area readings.
            </p>
            <ul class="space-y-2">
              <li v-for="indicator in indicators" :key="indicator.icon" class="flex items-start gap-2">
                <UIcon :name="indicator.icon" class="mt-0.5 size-4 shrink-0 text-muted" />
                {{ indicator.hint }}
              </li>
            </ul>
          </StatusDetails>
        </div>
      </div>
      <div class="-me-2 ms-auto flex items-center @min-[22rem]/keypad:gap-1">
        <div class="flex items-center">
          <UTooltip :text="soundButton.hint">
            <UButton
              :icon="soundButton.icon"
              :color="soundButton.colour"
              variant="ghost"
              size="sm"
              :aria-label="sound.enabled.value ? 'Turn the keypad sound off' : 'Turn the keypad sound on'"
              :aria-pressed="sound.enabled.value"
              @click="sound.toggle()"
            />
          </UTooltip>
          <UDropdownMenu :items="tryItems">
            <UButton icon="i-lucide-list-music" color="neutral" variant="ghost" size="sm" aria-label="Try a sound" />
          </UDropdownMenu>
        </div>
        <KeypadMessage v-if="info?.controls?.keypad" />
      </div>
    </div>
    <div v-if="screensError || status.colour === 'warning'" class="space-y-2 p-3 sm:px-6">
      <UAlert
        v-if="screensError"
        color="warning"
        variant="soft"
        icon="i-lucide-triangle-alert"
        title="Couldn’t check which keypads are available"
        :description="screensError"
        class="wrap-anywhere"
      >
        <template #actions>
          <UButton label="Retry" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="outline" loading-auto @click="loadScreens" />
        </template>
      </UAlert>
      <UAlert v-if="status.colour === 'warning'" color="warning" variant="soft" :icon="busyError ? 'i-lucide-hourglass' : 'i-lucide-triangle-alert'" :description="status.detail" class="wrap-anywhere" />
    </div>
  </div>
</template>
