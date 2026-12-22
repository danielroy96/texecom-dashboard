<script setup lang="ts">
import type { ExitTiming } from '~/utils/exitTimer'
import type { ArmMode, ArmResult, OpenZone } from '~/utils/types'
import { ApiError } from '~/utils/errors'
import { ARMING_MODE, entryDelays, entryPhase, exitSeconds, exitStatus } from '~/utils/exitTimer'
import { partArmNames } from '~/utils/partArm'

// Each area's state, and (when the service allows it, gateway.control) buttons to arm, part arm
// and disarm it, as at a keypad. Arming asks for a confirmation that names any open zones; when
// open zones stop it and they can all be omitted, a user's code omits them and arms. Disarming
// needs a panel user's code, which the service checks. While an area is arming, the time left
// counts down, as its arming mode times it. Chime shows per area once the service knows where
// the panel keeps it, with a switch when gateway.chime allows. The words are the panel's own:
// Full arm, Part arm 1 to 3 (with their Text names), Disarm.

const { api } = useApi()
const { info, state, onConfigRead } = usePanel()
const config = useConfig()
const toast = useToast()
// A command and its confirmation refer to the panel, even during a staged rename.
const areaSettings = useConfigItems('areas')
function areaValues(n: number) {
  return areaSettings.items.value.find(item => item.number === n)?.values
}
function areaName(n: number) {
  const name = String(areaValues(n)?.name ?? '').trim()
  return name
    ? `Area ${areaLetter(n)} · ${name}`
    : `Area ${areaLetter(n)}`
}

const live = useLivePanel()
const disarmNotice = useDisarmNotice()
const control = computed(() => !!info.value?.controls?.control)
const { omittable, setOmitted, explain: explainOmit } = useOmit()
const lockout = useCodeLockout()

// Only areas with zones in them: an empty area never reads "ready", which says nothing useful.
const areas = computed(() => areasInUse(state.value))

// ------------------------------------------------------------------ part arm names

// The panel's own texts, once they're read: until then the plain names do.
const { items: texts } = useConfigItems(() => control.value ? 'messages' : undefined)
const partNames = computed(() => partArmNames(texts.value[0]?.values))

// ------------------------------------------------------------------ exit countdown

// How long an exit lasts depends on how the area was set. From a keypad (this app's included), by
// the area's arming mode (utils/exitTimer): the exit delay for Timed exit and Deferred, the exit
// settle time once the exit door shuts for Entry/Exit. From this app's Set button (Connect's arm),
// by System config 58 Remote arming instead, which the service reads: its exit_seconds is the time.
const exitTimings = ref<Record<number, ExitTiming>>({}) // area -> its mode and times, from the settings
const exitEnds = ref<Record<number, number>>({}) // area -> when its exit ends (ms)
const exitTotals = ref<Record<number, number>>({}) // area -> how long its exit is (s), for the ring
const appSets = ref<Record<number, { secs: number | null, at: number }>>({}) // area -> a set from the Set button
const now = useNow()

async function readExitTiming(area: number) {
  try {
    const [settings, [timers]] = await Promise.all([
      config.items('areas'),
      config.items('system_timers'),
    ])
    const a = settings.find(i => i.number === area)
    if (!a || !timers)
      return
    exitTimings.value[area] = {
      mode: Number(a.values.arming_mode),
      exitTime: Number(a.values.exit_time),
      settle: Number(timers.values.exit_settle),
    }
  }
  catch {
    // the panel may be busy: what's known stays
  }
}

async function loadExitTiming(area: number): Promise<ExitTiming | undefined> {
  if (!exitTimings.value[area])
    await readExitTiming(area)
  return exitTimings.value[area]
}

// The exit times come from the settings kept here (useConfig), so they don't wait on the panel. The
// service reads them again behind, and says so when any changed.
onBeforeUnmount(onConfigRead((resource, changed) => {
  if (changed && !changed.length)
    return
  if (!resource || resource === 'areas' || resource === 'system_timers')
    Object.keys(exitTimings.value).forEach(area => void readExitTiming(Number(area)))
}))

/** An Entry/Exit zone in the area is open: the way out isn't shut yet. */
function exitDoorOpen(area: number) {
  const bit = 1 << (area - 1)
  return Object.values(state.value?.zones ?? {})
    .some(z => z.areas & bit && /entry\/exit/i.test(z.type_name ?? '') && z.active === true)
}

/** A set from the Set button in the last few seconds: timed by the service, not the arming mode. */
function setFromApp(area: number) {
  const s = appSets.value[area]
  return s && Date.now() - s.at < 15_000
    ? s
    : undefined
}

/** Starts (or restarts, or stops) an arming area's countdown from now. */
async function startExit(area: number) {
  const started = Date.now()
  const secs = exitSeconds(await loadExitTiming(area), exitDoorOpen(area))
  if (!live.value || state.value?.areas[area]?.state !== 'arming' || setFromApp(area))
    return // the Set button's answer has (or will have) the time
  if (secs === null)
    delete exitEnds.value[area]
  else
    setExit(area, started, secs)
}

function setExit(area: number, started: number, secs: number) {
  exitEnds.value[area] = started + secs * 1000
  exitTotals.value[area] = secs
}

// A page opened partway through an exit cannot know the remaining time. Count only
// from an observed start or a door change while connected.
watch(() => live.value
  ? areas.value.map(a => [
      a.n,
      a.state,
      exitDoorOpen(a.n),
    ] as const)
  : [], (now_, before) => {
  if (!live.value) {
    exitEnds.value = {}
    appSets.value = {}
    return
  }
  for (const [n, st, door] of now_) {
    const [, was, doorWas] = before?.find(([m]) => m === n) ?? []
    if (st !== 'arming') {
      delete exitEnds.value[n]
      if (was === 'arming')
        delete appSets.value[n]
    }
    else if (was === 'disarmed' || (was === 'arming' && door !== doorWas && exitTimings.value[n]?.mode === ARMING_MODE.entryExit)) {
      void startExit(n) // the exit started, or (Entry/Exit) the door opened or shut
    }
    else if (was !== 'arming') {
      void loadExitTiming(n) // still explain the exit mode when joining an exit in progress
    }
  }
}, { immediate: true })

/** What an arming area is waiting for, when there's no time to count down. */
function exitWait(area: number) {
  if (setFromApp(area))
    return null
  const mode = exitTimings.value[area]?.mode
  if (mode === ARMING_MODE.entryExit && exitDoorOpen(area))
    return 'arms once the exit door shuts'
  if (mode === ARMING_MODE.exitTerminator)
    return 'arms when the exit button is pressed'
  return null
}

function exitLeft(area: number) {
  const end = exitEnds.value[area]
  return end === undefined
    ? null
    : Math.min(exitTotals.value[area]!, Math.max(0, Math.ceil((end - now.value) / 1000)))
}

// ------------------------------------------------------------------ entry countdown

// When the entry delay starts, someone has to disarm before it runs out. The panel says "entry"
// through both delays, so the time each has comes from the area's settings: which one started it
// from the door that's open. As with the exit, only a start seen here can be counted from.
const entries = ref<Record<number, { at: number, door?: 1 | 2 }>>({})

function startEntry(area: number) {
  const doors = Object.values(state.value?.zones ?? {})
    .filter(z => z.areas & (1 << (area - 1)) && z.active && !z.bypassed && (z.type === 1 || z.type === 2))
  const type = doors.length === 1
    ? doors[0]?.type
    : undefined
  entries.value[area] = {
    at: Date.now(),
    door: type === 1 || type === 2
      ? type
      : undefined,
  }
}

watch(() => live.value
  ? areas.value.map(a => [a.n, a.state] as const)
  : [], (now_, before) => {
  if (!live.value) {
    entries.value = {}
    return
  }
  for (const [n, st] of now_) {
    const was = before?.find(([m]) => m === n)?.[1]
    if (st !== 'pending')
      delete entries.value[n]
    else if (was === 'armed_away' || was === 'armed_home')
      startEntry(n)
  }
})

/** The ring for an area that's counting down to arming or to an alarm. */
function countdown(area: number, status: string | null) {
  if (!live.value)
    return null
  if (status === 'pending') {
    const entry = entries.value[area]
    const delays = entry && !areaSettings.error.value && !areaSettings.stale.value
      ? entryDelays(areaValues(area), entry.door)
      : null
    const phase = entry && delays
      ? entryPhase(delays, (now.value - entry.at) / 1000)
      : null
    if (!phase) {
      return {
        left: null,
        total: null,
        tone: 'warning' as const,
        title: 'Disarm now',
        text: 'Entry delay in progress. Time left unknown.',
      }
    }
    return {
      left: phase.left,
      total: phase.total,
      tone: phase.second || !phase.left
        ? 'error' as const
        : 'warning' as const,
      title: 'Disarm now',
      text: !phase.left
        ? 'Entry time elapsed. Check the keypad.'
        : phase.second
          ? 'Second entry delay. Full alarm follows.'
          : 'Estimated entry time left.',
    }
  }
  const left = status === 'arming'
    ? exitLeft(area)
    : null
  return left
    ? {
        left,
        total: exitTotals.value[area] ?? null,
        tone: 'warning' as const,
        title: 'Leave now',
        text: 'Estimated exit time left.',
      }
    : null
}

/** Zones in the area that are active now (not omitted): what the panel waits on to finish arming. */
function activeIn(area: number) {
  return Object.entries(state.value?.zones ?? {})
    .filter(([, z]) => z.areas & (1 << (area - 1)) && z.active === true && !z.bypassed)
    .map(([n, z]) => z.name || `Zone ${n}`)
}

/** The exit's line on an arming area's row: the time left, then what the panel is finishing. */
function exitText(area: number) {
  const left = exitLeft(area)
  return left === null
    ? null
    : exitStatus(left, left > 0
        ? []
        : activeIn(area))
}

/** Why an area isn't ready to arm, for the "Not ready" badge's tooltip. */
function notReadyText(area: number) {
  const open = openIn(area).map(z => z.name || `Zone ${z.n}`)
  return open.length
    ? `Open: ${open.join(', ')}`
    : 'Something in this area isn\'t ready to arm: check the zones.'
}

// ------------------------------------------------------------------ setting

const arming = ref<{ area: number, mode: ArmMode } | null>(null)
const armBusy = ref<'arm' | 'omit' | null>(null)
const omitCode = ref('')
function canArm(area: number) {
  const status = state.value?.areas[area]
  return live.value && control.value && status?.state === 'disarmed' && !status.reset_required
}
const armAvailable = computed(() => arming.value && canArm(arming.value.area))
const omittedNames = ref<string[]>([])
watch(arming, () => {
  omitCode.value = ''
  omittedNames.value = []
})
const armError = ref<string | null>(null)
const refusedZones = ref<OpenZone[]>([])
// Whether every zone that stopped arming can be omitted (then a code omits them and arms).
const canOmitRefused = computed(() => refusedZones.value.length > 0
  && refusedZones.value.every(z => omittable.value.has(z.zone)))
const omitReady = computed(() => armAvailable.value && !armBusy.value && canOmitRefused.value && lockout.canSubmit(omitCode.value))

/** Zones in the area that aren't secure right now, from the live state. */
function openIn(area: number) {
  return Object.entries(state.value?.zones ?? {})
    .map(([n, z]) => ({
      n: Number(n),
      ...z,
    }))
    .filter(z => z.areas & (1 << (area - 1)) && (z.active || (z.condition && z.condition !== 'secure')) && !z.bypassed)
}

const comparing = ref<number | null>(null)
function armItems(area: number) {
  return [
    (['part1', 'part2', 'part3'] as const).map(mode => ({
      label: partNames.value[mode],
      icon: 'i-lucide-shield-half',
      onSelect: () => startArm(area, mode),
    })),
    [
      {
        label: 'Compare part arms…',
        icon: 'i-lucide-grid-3x3',
        onSelect: () => { comparing.value = area },
      },
    ],
  ]
}

function startArm(area: number, mode: ArmMode) {
  if (!canArm(area))
    return
  arming.value = { area, mode }
  armError.value = null
  refusedZones.value = []
}

async function arm() {
  if (!armAvailable.value || !arming.value || armBusy.value)
    return
  const { area, mode } = arming.value
  armBusy.value = 'arm'
  omitCode.value = ''
  armError.value = null
  refusedZones.value = []
  try {
    const res = await api<ArmResult>(`areas/${area}/arm`, {
      method: 'POST',
      body: { mode },
    })
    arming.value = null
    // Connect's arm follows Remote arming (System config 58), not the area's arming mode: the
    // service's exit_seconds is the time to leave.
    const secs = res.exit_seconds ?? null
    appSets.value[area] = {
      secs,
      at: Date.now(),
    }
    if (secs === null)
      delete exitEnds.value[area]
    else
      setExit(area, Date.now(), secs)
    const forceOmit = (res.force_omit ?? []).map(z => z.name || `Zone ${z.zone}`)
    toast.add({
      title: `Arming ${areaName(area)}`,
      description: (secs
        ? `${partNames.value[mode]}: ${secs} s to leave.`
        : partNames.value[mode]) + (forceOmit.length
        ? ` ${forceOmit.join(', ')} ${forceOmit.length === 1
          ? 'is'
          : 'are'} open and will be omitted if still open when the exit time ends.`
        : ''),
      color: 'secondary',
      icon: mode === 'full'
        ? 'i-lucide-shield-check'
        : 'i-lucide-shield-half',
    })
  }
  catch (err) {
    if (errorCode(err) === 'zones_open' && err instanceof ApiError)
      refusedZones.value = (err.data.zones as OpenZone[]) ?? []
    armError.value = explainError(err, {
      zones_open: canOmitRefused.value
        ? 'These zones are open and would be included. Close them, or omit them with a user\'s code and arm.'
        : 'These zones are open and would be included. Close them (or omit them at a keypad), then try again.',
      reset_required: 'After an alarm, the area needs an engineer reset (an engineer code or the anti-code at a keypad) before it can be armed: see System alerts.',
      not_unset: 'The area isn\'t disarmed any more.',
      refused: 'The panel refused. It may need a code at a keypad for this, or the area is set to refuse remote arming (Area options).',
    })
  }
  finally {
    armBusy.value = null
  }
}

// Open zones that stopped the set, omitted with a code, then the set again.
async function omitAndArm() {
  if (!omitReady.value)
    return
  armBusy.value = 'omit'
  let confirmed = 0
  try {
    for (const z of refusedZones.value) {
      if (!armAvailable.value || !omittable.value.has(z.zone))
        throw new Error('Check the area and zone status before trying again.')
      await setOmitted(z.zone, true, omitCode.value)
      omittedNames.value.push(z.name || `Zone ${z.zone}`)
      confirmed++
    }
  }
  catch (err) {
    lockout.note(err)
    // A retry must not send the same omit twice if the panel confirmed the first zones.
    refusedZones.value = refusedZones.value.slice(confirmed)
    armError.value = `${omittedNames.value.length
      ? `Already omitted: ${omittedNames.value.join(', ')}. `
      : ''}${explainOmit(err)}`
    return
  }
  finally {
    omitCode.value = ''
    armBusy.value = null
  }
  toast.add({
    title: omittedNames.value.length === 1
      ? `${omittedNames.value[0]} omitted`
      : `${omittedNames.value.length} zones omitted`,
    description: omittedNames.value.length > 1
      ? omittedNames.value.join(', ')
      : undefined,
    color: 'neutral',
    icon: 'i-lucide-circle-minus',
  })
  await arm()
}

// ------------------------------------------------------------------ chime

// A switch can still show an earlier reading. Wait for a confirmed value before using it.
const { data: chime, current: chimeCurrent, error: chimeError, loading: checkingChime, refetch: loadChime } = usePanelRead('chime')
const chimeBusy = ref<number | null>(null)
function canSetChime(area: number) {
  return live.value && !disarmNotice.value && chimeCurrent.value && !!chime.value?.chime && chimeBusy.value === null
    && chime.value.areas?.[area] !== undefined && state.value?.areas[area]?.state === 'disarmed'
}
async function setChime(area: number, on: boolean) {
  if (!canSetChime(area))
    return
  chimeBusy.value = area
  try {
    await api(`areas/${area}/chime`, {
      method: 'POST',
      body: { on },
    })
  }
  catch (err) {
    toast.add({
      title: `Chime didn't change`,
      description: explainError(err, { not_unset: 'Chime is only changed from here while the alarm is disarmed.' }),
      color: 'error',
      icon: 'i-lucide-circle-x',
    })
  }
  finally {
    await loadChime()
    chimeBusy.value = null
  }
}

// ------------------------------------------------------------------ disarming

const disarming = ref<number | null>(null)
const setStates = new Set([
  'arming',
  'armed_away',
  'armed_home',
  'pending',
  'triggered',
])
function hasAreaControls(status: string | null) {
  return control.value && (status === 'disarmed' || setStates.has(status ?? ''))
}

const disarmUnavailable = computed(() => {
  const area = disarming.value
  if (area !== null && (!control.value || !setStates.has(state.value?.areas[area]?.state ?? '')))
    return 'Area status or permissions have changed. Check the area again.'
  return undefined
})

function explainDisarm(err: unknown) {
  return explainError(err, { wrong_code: 'That code isn’t accepted for this area.' })
}

async function disarm(code: string) {
  const area = disarming.value
  if (area === null || disarmUnavailable.value)
    return
  const res = await api<{ user: string }>(`areas/${area}/disarm`, {
    method: 'POST',
    body: { code },
  })
  toast.add({
    title: `${areaName(area)} disarmed`,
    description: `With ${res.user}'s code.`,
    color: 'success',
    icon: 'i-lucide-shield-off',
  })
}
</script>

<template>
  <UCard :ui="{ header: 'py-1.5', body: 'p-4 sm:p-4' }">
    <template #header>
      <div class="flex min-h-11 items-center justify-between gap-3">
        <CardTitle :icon="viewFor('areas').icon" class="shrink-0">
          Areas
        </CardTitle>
        <slot />
      </div>
    </template>
    <UEmpty
      v-if="!areas.length" variant="naked" size="sm" :icon="viewFor('areas').icon"
      :title="live ? 'No areas in use' : 'Waiting for area status'"
      :description="live ? 'Areas appear here when they have zones assigned.' : undefined"
    />
    <div v-else class="@container/areas space-y-2">
      <div v-for="a in areas" :key="a.n" class="flex flex-wrap items-center justify-between gap-2 rounded-md bg-elevated/50 px-3 py-2">
        <div class="flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <!-- A named area gets its own line, so Not ready can appear without moving the keypad. -->
          <span class="text-sm font-medium wrap-anywhere" :class="{ 'basis-full': areaName(a.n) !== `Area ${areaLetter(a.n)}` }">
            {{ areaName(a.n) }}
          </span>
          <UBadge v-if="a.state && AREA_STATES[a.state]" class="shrink-0" :color="AREA_STATES[a.state]!.color" variant="subtle" :icon="AREA_STATES[a.state]!.icon" :label="AREA_STATES[a.state]!.label" />
          <UBadge v-else color="warning" variant="subtle" icon="i-lucide-circle-help" label="Unknown" />
          <StatusDetails
            v-if="a.reset_required && a.state === 'disarmed'" :title="areaName(a.n)" color="warning" label="Reset required"
            description="This area needs an engineer code or an authorised anti-code at a keypad before it can arm again."
          />
          <UPopover v-else-if="a.ready === false && a.state === 'disarmed'">
            <UButton size="xs" color="neutral" variant="outline" label="Not ready" class="shrink-0" :ui="{ leadingIcon: 'hidden @xs/areas:block' }" icon="i-lucide-info" />
            <template #content>
              <p class="max-w-[min(20rem,calc(100vw-2rem))] p-3 text-sm wrap-anywhere">
                {{ notReadyText(a.n) }}
              </p>
            </template>
          </UPopover>
          <span v-if="live && a.state === 'arming' && exitText(a.n) && !countdown(a.n, a.state)" class="text-sm wrap-anywhere text-warning tabular-nums">
            {{ exitText(a.n) }}
          </span>
          <span v-else-if="live && a.state === 'arming' && exitWait(a.n)" class="text-sm text-warning">
            {{ exitWait(a.n) }}
          </span>
        </div>
        <div
          v-if="hasAreaControls(a.state) || (chime?.mapped && chime.areas?.[a.n] !== undefined)"
          class="flex w-full flex-wrap items-center justify-between gap-2 @min-[36rem]/areas:w-auto @min-[36rem]/areas:gap-3"
        >
          <USwitch
            v-if="chime?.mapped && chime.areas && chime.areas[a.n] !== undefined"
            :model-value="chime.areas[a.n]"
            label="Chime" :aria-label="`Chime · ${areaName(a.n)}`"
            size="sm"
            :disabled="!canSetChime(a.n)"
            :loading="chimeBusy === a.n || (checkingChime && chimeBusy === null)"
            @update:model-value="v => setChime(a.n, !!v)"
          />
          <div v-if="hasAreaControls(a.state)" class="flex gap-1">
            <template v-if="a.state === 'disarmed'">
              <UFieldGroup size="sm">
                <UButton color="primary" variant="subtle" icon="i-lucide-shield-check" label="Full arm" :disabled="!canArm(a.n)" :aria-label="`Full arm ${areaName(a.n)}`" @click="startArm(a.n, 'full')" />
                <UDropdownMenu :items="armItems(a.n)">
                  <UButton color="primary" variant="outline" icon="i-lucide-shield-half" trailing-icon="i-lucide-chevron-down" label="Part arm" :disabled="!canArm(a.n)" :aria-label="`Part arm ${areaName(a.n)}`" />
                </UDropdownMenu>
              </UFieldGroup>
            </template>
            <UButton
              v-else
              size="sm"
              color="primary"
              variant="subtle"
              icon="i-lucide-shield-off"
              :label="a.state === 'arming' ? 'Cancel arming' : 'Disarm'"
              :disabled="!live" :aria-label="`${a.state === 'arming' ? 'Cancel arming' : 'Disarm'} ${areaName(a.n)}`" @click="disarming = a.n"
            />
          </div>
        </div>
        <CountdownRing v-if="countdown(a.n, a.state)" v-bind="countdown(a.n, a.state)!" />
      </div>
    </div>
    <p v-if="info && !control" class="mt-3 text-xs text-muted">
      The alarm service has disabled arming and disarming in the dashboard. Use a keypad or Home Assistant.
    </p>
    <UAlert
      v-if="chimeError && areas.length" color="warning" variant="subtle" icon="i-lucide-circle-x" class="mt-3"
      :title="chime ? 'Couldn’t refresh Chime' : 'Couldn’t read Chime'"
      :description="chime ? `${explainError(chimeError)} Showing the last reading.` : explainError(chimeError)"
      :actions="[{ label: 'Read chime again', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: checkingChime, onClick: loadChime }]"
    />
    <p v-else-if="info?.controls?.chime && chime && !chime.mapped" class="mt-3 text-xs text-muted">
      Chime can't be shown or switched here yet: where the panel keeps it isn't mapped. The keypad's Chime key turns it on and off.
    </p>
    <p v-else-if="live && disarmNotice && chime?.chime" class="mt-3 text-xs text-muted">
      Chime can be changed here when all areas are disarmed.
    </p>

    <UModal
      :open="arming !== null" :dismissible="!armBusy" :close="!armBusy"
      :title="arming ? `${partNames[arming.mode]}: ${areaName(arming.area)}?` : ''"
      description="Arming may be immediate or silent, depending on the area and panel settings."
      @update:open="v => { if (!v && !armBusy) arming = null }"
    >
      <template #body>
        <div v-if="arming" class="space-y-3 text-sm">
          <UAlert
            v-if="!armAvailable && !armBusy" color="warning" variant="subtle" :icon="live ? 'i-lucide-triangle-alert' : 'i-lucide-unplug'"
            :title="!live ? 'Waiting for current panel status' : 'Area status or permissions have changed. Check the area again.'"
          />
          <p v-else>
            Make sure everyone inside knows you’re about to arm this area.
          </p>
          <PartArmCoverage v-if="arming.mode !== 'full'" :area="arming.area" :mode="arming.mode" />
          <div v-if="armAvailable && openIn(arming.area).length && !refusedZones.length" class="rounded-md bg-elevated/50 px-3 py-2">
            <p class="font-medium text-highlighted">
              Open now
            </p>
            <ul class="mt-1 space-y-0.5">
              <li v-for="z in openIn(arming.area)" :key="z.n">
                {{ z.name || `Zone ${z.n}` }}
                <span class="text-muted">{{ z.type_name?.startsWith('Entry') ? '· fine if it\'s the way out' : `· ${z.condition === 'active' ? 'open' : z.condition}` }}</span>
              </li>
            </ul>
          </div>
          <UAlert v-if="armError" color="error" variant="subtle" icon="i-lucide-circle-x" :description="armError">
            <template v-if="refusedZones.length" #title>
              {{ refusedZones.map(z => z.name || `Zone ${z.zone}`).join(', ') }}
            </template>
          </UAlert>
          <form v-if="canOmitRefused" autocomplete="off" class="flex flex-wrap items-end justify-end gap-2" @submit.prevent="omitAndArm">
            <UFormField label="User code" hint="4 to 6 digits" class="min-w-0 flex-[1_1_12rem]">
              <CodeInput v-model="omitCode" :disabled="!!armBusy || !armAvailable" />
            </UFormField>
            <UButton
              type="submit"
              color="primary"
              icon="i-lucide-circle-minus"
              :label="arming.mode === 'full' ? 'Omit and arm' : 'Omit and part arm'"
              :loading="armBusy === 'omit'"
              :disabled="!omitReady"
              size="xl"
            />
          </form>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" :disabled="!!armBusy" @click="arming = null" />
          <UButton
            :color="canOmitRefused ? 'neutral' : 'primary'" :variant="canOmitRefused ? 'outline' : 'solid'"
            :icon="arming?.mode === 'full' ? 'i-lucide-shield-check' : 'i-lucide-shield-half'" :label="arming?.mode === 'full' ? 'Full arm' : 'Part arm'"
            :loading="armBusy === 'arm'" :disabled="!armAvailable || !!armBusy" @click="arm"
          />
        </div>
      </template>
    </UModal>

    <UModal
      :open="comparing !== null" :title="comparing ? `Part arms · ${areaName(comparing)}` : ''"
      description="Compare the zones watched by each arm mode." :ui="{ content: 'sm:max-w-2xl' }"
      @update:open="v => { if (!v) comparing = null }"
    >
      <template #body>
        <PartArmCoverage v-if="comparing" :area="comparing" />
      </template>
    </UModal>

    <CodePrompt
      :open="disarming !== null"
      :title="disarming ? `Disarm ${areaName(disarming)}` : ''"
      description="Enter a user code with Disarming permission for this area."
      icon="i-lucide-shield-off" label="Disarm"
      :unavailable="disarmUnavailable" :send="disarm" :explain="explainDisarm"
      @close="disarming = null"
    />
  </UCard>
</template>
