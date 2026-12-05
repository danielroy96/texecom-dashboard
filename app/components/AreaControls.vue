<script setup lang="ts">
import type { ArmMode, ArmResult, Chime, Item, OpenZone } from '~/utils/types'
import { ApiError } from '~/composables/useApi'

// Each area's state, and (when the service allows it, gateway.control) buttons to set, part set
// and unset it, as at a keypad. Setting asks for a confirmation that names any open zones; when
// open zones stop it and they can all be omitted, a user's code omits them and sets. Unsetting
// needs a panel user's code, which the service checks. While an area is in its exit delay, the
// time left counts down. Chime shows per area once the service knows where the panel keeps it,
// with a switch when gateway.chime allows.

const { api } = useApi()
const { info, state } = usePanel()
const toast = useToast()

const control = computed(() => !!info.value?.controls?.control)
const { omittable, load: loadOmittable, setOmitted, explain: explainOmit } = useOmit()

// Only areas with zones in them: an empty area never reads "ready", which says nothing useful.
const areas = computed(() => {
  const used = Object.values(state.value?.zones ?? {}).reduce((mask, z) => mask | z.areas, 0)
  return Object.entries(state.value?.areas ?? {})
    .map(([n, a]) => ({
      n: Number(n),
      ...a,
    }))
    .filter(a => used & (1 << (a.n - 1)))
})

// ------------------------------------------------------------------ part arm names

const partNames = ref<Record<ArmMode, string>>({
  full: 'Full set',
  part1: 'Part set 1',
  part2: 'Part set 2',
  part3: 'Part set 3',
})
async function loadPartNames() {
  try {
    const v = (await api<Item>('config/messages/1')).values
    for (const n of [1, 2, 3] as const) {
      const text = String(v[`part_arm_${n}`] ?? '').trim()
      if (text)
        partNames.value[`part${n}`] = `${text} (part ${n})`
    }
  }
  catch {
    // the panel may be busy: the plain names do
  }
}

// ------------------------------------------------------------------ exit countdown

const exitTimes = ref<Record<number, number>>({}) // area -> seconds, from its settings
const exitEnds = ref<Record<number, number>>({}) // area -> when the exit delay ends (ms)
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined

async function exitTime(area: number) {
  if (exitTimes.value[area] === undefined) {
    try {
      const v = (await api<Item>(`config/areas/${area}`)).values
      exitTimes.value[area] = Number(v.exit_time)
    }
    catch {
      return null
    }
  }
  return exitTimes.value[area] ?? null
}

watch(() => areas.value.map(a => [a.n, a.state] as const), async (now_, before) => {
  for (const [n, st] of now_) {
    const was = before?.find(([m]) => m === n)?.[1]
    if (st === 'arming' && was !== 'arming' && exitEnds.value[n] === undefined) {
      const secs = await exitTime(n)
      if (secs)
        exitEnds.value[n] = Date.now() + secs * 1000
    }
    if (st !== 'arming')
      delete exitEnds.value[n]
  }
}, { immediate: true })

onMounted(() => {
  if (control.value) {
    void loadPartNames()
    void loadOmittable()
  }
  void loadChime()
  tick = setInterval(() => (now.value = Date.now()), 500)
})
watch(control, (on) => {
  if (on) {
    void loadPartNames()
    void loadOmittable()
  }
})
onBeforeUnmount(() => clearInterval(tick))

function exitLeft(area: number) {
  const end = exitEnds.value[area]
  return end === undefined
    ? null
    : Math.max(0, Math.ceil((end - now.value) / 1000))
}

// ------------------------------------------------------------------ setting

const arming = ref<{ area: number, mode: ArmMode } | null>(null)
const armBusy = ref(false)
const armError = ref<string | null>(null)
const refusedZones = ref<OpenZone[]>([])
// Whether every zone that stopped the set can be omitted (then a code omits them and sets).
const canOmitRefused = computed(() => refusedZones.value.length > 0 && !!omittable.value
  && refusedZones.value.every(z => omittable.value!.has(z.zone)))

/** Zones in the area that aren't secure right now, from the live state. */
function openIn(area: number) {
  return Object.entries(state.value?.zones ?? {})
    .map(([n, z]) => ({
      n: Number(n),
      ...z,
    }))
    .filter(z => z.areas & (1 << (area - 1)) && (z.active || (z.condition && z.condition !== 'secure')) && !z.bypassed)
}

function armItems(area: number) {
  return (['part1', 'part2', 'part3'] as const).map(mode => ({
    label: partNames.value[mode],
    icon: 'i-lucide-shield-half',
    onSelect: () => startArm(area, mode),
  }))
}

function startArm(area: number, mode: ArmMode) {
  arming.value = { area, mode }
  armError.value = null
  refusedZones.value = []
}

async function arm() {
  if (!arming.value)
    return
  const { area, mode } = arming.value
  armBusy.value = true
  armError.value = null
  refusedZones.value = []
  try {
    const res = await api<ArmResult>(`areas/${area}/arm`, {
      method: 'POST',
      body: { mode },
    })
    arming.value = null
    if (res.exit_seconds)
      exitEnds.value[area] = Date.now() + res.exit_seconds * 1000
    toast.add({
      title: `Setting area ${areaLetter(area)}`,
      description: res.exit_seconds
        ? `${partNames.value[mode]}: ${res.exit_seconds} s to leave.`
        : partNames.value[mode],
      color: 'info',
      icon: 'i-lucide-shield-check',
    })
  }
  catch (err) {
    const e = err instanceof ApiError
      ? err
      : null
    switch (e?.data.code) {
      case 'zones_open':
        refusedZones.value = (e.data.zones as OpenZone[]) ?? []
        armError.value = canOmitRefused.value
          ? 'These zones are open and would be included. Close them, or omit them with a user\'s code and set.'
          : 'These zones are open and would be included. Close them (or omit them at a keypad), then try again.'
        break
      case 'reset_required':
        armError.value = 'The area needs a reset after an alarm first: see System alerts.'
        break
      case 'not_unset':
        armError.value = 'The area isn\'t unset any more.'
        break
      case 'refused':
        armError.value = 'The panel refused. It may need a code at a keypad for this, or the area is set to refuse remote arming (Area options).'
        break
      default:
        armError.value = (err as Error).message
    }
  }
  finally {
    armBusy.value = false
  }
}

// Open zones that stopped the set, omitted with a code, then the set again.
const omitCode = ref('')

async function omitAndArm() {
  if (!/^\d{4,6}$/.test(omitCode.value))
    return
  armBusy.value = true
  try {
    for (const z of refusedZones.value)
      await setOmitted(z.zone, true, omitCode.value)
  }
  catch (err) {
    armError.value = `Omitting stopped: ${explainOmit(err).message}`
    armBusy.value = false
    return
  }
  finally {
    omitCode.value = ''
  }
  await arm()
}

// ------------------------------------------------------------------ chime

const chime = ref<Chime | null>(null)
const chimeBusy = ref<number | null>(null)
async function loadChime() {
  try {
    chime.value = await api<Chime>('chime')
  }
  catch {
    // the panel may be busy: shown as unknown
  }
}
async function setChime(area: number, on: boolean) {
  chimeBusy.value = area
  try {
    await api(`areas/${area}/chime`, {
      method: 'POST',
      body: { on },
    })
  }
  catch (err) {
    const e = err instanceof ApiError
      ? err
      : null
    toast.add({
      title: `Chime didn't change`,
      description: e?.data.code === 'not_unset'
        ? 'Chime is only changed from here while the alarm is unset.'
        : (err as Error).message,
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
  }
  finally {
    chimeBusy.value = null
    await loadChime()
  }
}

// ------------------------------------------------------------------ unsetting

const disarming = ref<number | null>(null)
const code = ref('')
const disarmBusy = ref(false)
const disarmError = ref<string | null>(null)
const lockedUntil = ref<number | null>(null)
const lockedLeft = computed(() => lockedUntil.value === null
  ? 0
  : Math.max(0, Math.ceil((lockedUntil.value - now.value) / 1000)))

function startDisarm(area: number) {
  disarming.value = area
  code.value = ''
  disarmError.value = null
}

async function disarm() {
  const area = disarming.value
  if (area === null || !/^\d{4,6}$/.test(code.value))
    return
  disarmBusy.value = true
  disarmError.value = null
  try {
    const res = await api<{ user: string }>(`areas/${area}/disarm`, {
      method: 'POST',
      body: { code: code.value },
    })
    disarming.value = null
    toast.add({
      title: `Area ${areaLetter(area)} unset`,
      description: `With ${res.user}'s code.`,
      color: 'success',
      icon: 'i-lucide-shield-off',
    })
  }
  catch (err) {
    const e = err instanceof ApiError
      ? err
      : null
    switch (e?.data.code) {
      case 'wrong_code':
        disarmError.value = 'That code isn\'t accepted for this area.'
        break
      case 'locked_out':
        lockedUntil.value = Date.now() + Number(e.data.retry_after ?? 90) * 1000
        disarmError.value = 'Too many wrong codes. Wait, then try again, or use a keypad.'
        break
      case 'not_set':
        disarmError.value = 'The area is already unset.'
        break
      default:
        disarmError.value = (err as Error).message
    }
  }
  finally {
    code.value = ''
    disarmBusy.value = false
  }
}

const setStates = new Set([
  'arming',
  'armed_away',
  'armed_home',
  'pending',
  'triggered',
])
</script>

<template>
  <UCard>
    <template #header>
      <h2 class="font-semibold text-highlighted">
        Areas
      </h2>
    </template>
    <div class="space-y-2">
      <div v-for="a in areas" :key="a.n" class="flex flex-wrap items-center justify-between gap-2 rounded-md bg-elevated/50 px-3 py-2">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <span class="text-sm font-medium whitespace-nowrap">Area {{ areaLetter(a.n) }}</span>
          <UBadge v-if="a.state && AREA_STATES[a.state]" :color="AREA_STATES[a.state]!.color" variant="subtle" :icon="AREA_STATES[a.state]!.icon" :label="AREA_STATES[a.state]!.label" />
          <UBadge v-if="a.ready === false && a.state === 'disarmed'" color="neutral" variant="outline" label="Not ready" />
          <span v-if="a.state === 'arming' && exitLeft(a.n) !== null" class="text-sm text-warning tabular-nums">
            {{ exitLeft(a.n) }} s to leave
          </span>
        </div>
        <div class="flex items-center gap-3">
          <USwitch
            v-if="chime?.mapped && chime.areas && chime.areas[a.n] !== undefined"
            :model-value="chime.areas[a.n]"
            label="Chime"
            size="sm"
            :disabled="!chime.chime || a.state !== 'disarmed' || chimeBusy !== null"
            :loading="chimeBusy === a.n"
            @update:model-value="v => setChime(a.n, !!v)"
          />
          <div v-if="control" class="flex gap-1">
            <template v-if="a.state === 'disarmed'">
              <UButton size="sm" color="primary" variant="subtle" icon="i-lucide-shield-check" label="Set" @click="startArm(a.n, 'full')" />
              <UDropdownMenu :items="armItems(a.n)">
                <UButton size="sm" color="neutral" variant="subtle" icon="i-lucide-shield-half" trailing-icon="i-lucide-chevron-down" label="Part set" />
              </UDropdownMenu>
            </template>
            <UButton
              v-else-if="a.state && setStates.has(a.state)"
              size="sm"
              color="warning"
              variant="subtle"
              icon="i-lucide-shield-off"
              :label="a.state === 'arming' ? 'Cancel' : 'Unset'"
              @click="startDisarm(a.n)"
            />
          </div>
        </div>
      </div>
    </div>
    <p v-if="info && !control" class="mt-3 text-xs text-muted">
      Setting and unsetting from this app is off (gateway.control in the lab repo's stacks/texecom/config.yml). Home Assistant or a keypad can.
    </p>
    <p v-if="info?.controls?.chime && chime && !chime.mapped" class="mt-3 text-xs text-muted">
      Chime can't be shown or switched here yet: where the panel keeps it isn't mapped. The keypad's Chime key turns it on and off.
    </p>

    <UModal
      :open="arming !== null"
      :title="arming ? `${partNames[arming.mode]}: area ${areaLetter(arming.area)}?` : ''"
      description="The panel starts its exit delay, with the exit tones, as at a keypad."
      @update:open="v => { if (!v) arming = null }"
    >
      <template #body>
        <div v-if="arming" class="space-y-3 text-sm">
          <p>Make sure nobody's staying inside without knowing.</p>
          <div v-if="openIn(arming.area).length && !refusedZones.length" class="rounded-md bg-elevated/50 px-3 py-2">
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
          <form v-if="canOmitRefused" class="flex gap-2" @submit.prevent="omitAndArm">
            <UInput
              v-model="omitCode"
              type="password"
              inputmode="numeric"
              autocomplete="off"
              maxlength="6"
              placeholder="Code to omit them"
              class="flex-1"
              :ui="{ base: 'tracking-[0.3em] tabular-nums' }"
              @update:model-value="v => (omitCode = String(v).replace(/\D/g, '').slice(0, 6))"
            />
            <UButton
              type="submit"
              color="primary"
              icon="i-lucide-eye-off"
              :label="arming.mode === 'full' ? 'Omit and set' : 'Omit and part set'"
              :loading="armBusy"
              :disabled="omitCode.length < 4"
            />
          </form>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="arming = null" />
          <UButton color="primary" icon="i-lucide-shield-check" :label="arming?.mode === 'full' ? 'Set' : 'Part set'" :loading="armBusy" @click="arm" />
        </div>
      </template>
    </UModal>

    <UModal
      :open="disarming !== null"
      :title="disarming ? `Unset area ${areaLetter(disarming)}` : ''"
      description="Enter a user's code, as at a keypad."
      @update:open="v => { if (!v) disarming = null }"
    >
      <template #body>
        <form class="space-y-3" @submit.prevent="disarm">
          <UInput
            v-model="code"
            type="password"
            inputmode="numeric"
            autocomplete="off"
            maxlength="6"
            placeholder="Code"
            size="xl"
            autofocus
            :disabled="lockedLeft > 0"
            class="w-full"
            :ui="{ base: 'text-center tracking-[0.5em] tabular-nums' }"
            @update:model-value="v => (code = String(v).replace(/\D/g, '').slice(0, 6))"
          />
          <UAlert
            v-if="disarmError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="lockedLeft > 0 ? `${disarmError} (${lockedLeft} s)` : disarmError"
          />
          <p class="text-xs text-muted">
            The alarm service checks the code against the panel's users and never sends it anywhere else. Three wrong codes lock this out for a while.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="disarming = null" />
          <UButton
            color="warning"
            icon="i-lucide-shield-off"
            label="Unset"
            :loading="disarmBusy"
            :disabled="code.length < 4 || lockedLeft > 0"
            @click="disarm"
          />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
