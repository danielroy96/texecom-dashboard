<script setup lang="ts">
import type { Outputs } from '~/utils/types'

// The panel's outputs and which are on, as Wintex's "Zones & Outputs" status shows them. The
// alarm service reads the panel's own output locations when it connects, then follows the
// panel's output messages, live from the event stream. "Not reported" is a location it has
// neither read nor heard about. PC control outputs are bits the panel keeps for software (and its
// keypad menu and SMS) to switch; an output set to a PC control type follows its bit. With
// gateway.control on, each has a switch here. So do the control timers, which turn on and off
// on their schedule; switching one changes it until its next scheduled change. Timers that arm or
// disarm an area aren't switched from here.

const { api } = useApi()
const { state } = usePanel()

const toast = useToast()
const data = ref<Outputs | null>(null)
const switching = ref<number | null>(null)
const error = ref<string | null>(null)
const showAll = ref(false)

async function load() {
  try {
    data.value = await api<Outputs>('outputs')
    error.value = null
  }
  catch (err) {
    error.value = (err as Error).message
  }
}
onMounted(load)

/** The newest state of a location: the event stream's, else what the page loaded. */
function location(n: number) {
  return state.value?.outputs?.find(l => l.location === n) ?? data.value?.locations.find(l => l.location === n) ?? null
}

const rows = computed(() => (data.value?.outputs ?? [])
  .map((o) => {
    const loc = o.location === null
      ? null
      : location(o.location)
    return {
      ...o,
      on: loc && o.bit !== null
        ? !!(loc.state & (1 << o.bit))
        : null,
      at: loc?.at ?? null,
    }
  })
  // Outputs set to "Not used" say nothing, unless they've been seen on.
  .filter(o => showAll.value || o.group !== 0 || o.on))

/** Locations that aren't any configured output's (custom outputs, network devices). */
const others = computed(() => {
  const covered = new Set((data.value?.outputs ?? []).map(o => o.location).filter(l => l !== null))
  const all = new Map<number, { location: number, name: string, state: number, at: string }>()
  for (const l of [
    ...(data.value?.locations ?? []),
    ...(state.value?.outputs ?? []),
  ])
    all.set(l.location, l)
  return [
    ...all.values(),
  ]
    .filter(l => !covered.has(l.location))
    .sort((a, b) => a.location - b.location)
})

/** PC outputs worth showing: named, followed by an output, or on (all of them with "Show unused"). */
const pcOutputs = computed(() => (data.value?.pc_outputs ?? [])
  .filter(p => showAll.value || p.text || p.outputs.length || p.on))

const outputName = (n: number) => data.value?.outputs.find(o => o.number === n)?.name ?? `Output ${n}`

const areaLetters = (list: number[]) => list.map(a => String.fromCharCode(64 + a)).join(', ')

/** What a timer drives, in words. */
function timerDrives(t: Outputs['control_timers'][number]) {
  const parts: string[] = []
  if (t.outputs.length)
    parts.push(`drives ${t.outputs.map(outputName).join(', ')}`)
  if (t.arms.length)
    parts.push(`arms area ${areaLetters(t.arms)}`)
  if (t.disarms.length)
    parts.push(`disarms area ${areaLetters(t.disarms)}`)
  if (t.locks_out.length)
    parts.push(`locks out ${t.locks_out.map(u => u.name || `user ${u.number}`).join(', ')} while on`)
  const s = parts.join('; ') || 'Drives nothing'
  return s.charAt(0).toUpperCase() + s.slice(1)
}

async function setTimer(n: number, on: boolean) {
  switching.value = 100 + n
  try {
    await api(`timers/${n}`, {
      method: 'POST',
      body: { on },
    })
    await load()
  }
  catch (err) {
    toast.add({
      color: 'error',
      icon: 'i-lucide-circle-alert',
      title: `Couldn't switch control timer ${n}`,
      description: explainError(err, {
        time_arming: 'This timer arms or disarms an area. Switch it at a keypad.',
        not_confirmed: 'The panel took the write, but didn\'t show the timer changed.',
      }),
    })
    await load()
  }
  finally {
    switching.value = null
  }
}

async function setPC(n: number, on: boolean) {
  switching.value = n
  try {
    await api(`outputs/pc/${n}`, {
      method: 'POST',
      body: { on },
    })
    await load()
  }
  catch (err) {
    toast.add({
      color: 'error',
      icon: 'i-lucide-circle-alert',
      title: `Couldn't switch PC output ${n}`,
      description: explainError(err, {
        not_confirmed: 'The panel took the request, but didn\'t show the output changed.',
      }),
    })
    await load()
  }
  finally {
    switching.value = null
  }
}

function outputsOn(s: number) {
  const on = bitsOn(s, 8)
  return on.length
    ? `${on.join(', ')} on`
    : 'all off'
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="flex items-center gap-2 font-semibold text-highlighted">
          <UIcon name="i-lucide-toggle-right" class="size-5 text-muted" />
          Outputs
        </h2>
        <USwitch v-model="showAll" size="sm" label="Show unused" />
      </div>
    </template>
    <UAlert v-if="error" color="warning" variant="subtle" icon="i-lucide-circle-alert" :description="error" class="mb-3" />
    <div v-if="data" class="space-y-3">
      <UAlert
        v-if="data.config_error"
        color="neutral"
        variant="subtle"
        icon="i-lucide-info"
        :description="data.config_error.code === 'udl_busy' ? 'The panel isn\'t letting us read the output settings just now, so their types are missing. They come back by themselves.' : data.config_error.error"
      />
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-1 pr-3 font-medium">
                Output
              </th>
              <th class="py-1 pr-3 font-medium">
                Type
              </th>
              <th class="py-1 pr-3 font-medium">
                Now
              </th>
              <th class="py-1 font-medium">
                Changed
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="o in rows" :key="o.number">
              <td class="py-1.5 pr-3 font-medium whitespace-nowrap">
                {{ o.name }}
              </td>
              <td class="py-1.5 pr-3 text-muted">
                {{ o.function ?? '—' }}
              </td>
              <td class="py-1.5 pr-3">
                <UBadge
                  v-if="o.on !== null"
                  :color="o.on ? 'warning' : 'neutral'"
                  variant="subtle"
                  :label="o.on ? 'On' : 'Off'"
                />
                <span v-else class="text-xs text-muted" :title="o.location === null ? 'Where this output\'s state comes from isn\'t known yet' : 'The panel hasn\'t reported it since the alarm service started'">
                  {{ o.location === null ? 'Not mapped' : 'Not reported' }}
                </span>
              </td>
              <td class="py-1.5 whitespace-nowrap text-muted">
                {{ o.at ? ago(o.at) : '—' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="data.pc_outputs.length" class="text-sm">
        <p class="text-xs font-medium text-muted">
          PC control outputs
        </p>
        <p v-if="data.pc_error" class="text-xs text-muted">
          Couldn't read them: {{ data.pc_error.error }}
        </p>
        <ul v-else-if="pcOutputs.length" class="mt-1 space-y-1">
          <li v-for="p in pcOutputs" :key="p.number" class="flex items-center justify-between gap-3">
            <span>
              {{ p.text || p.name }}<span v-if="p.text" class="text-muted"> · PC output {{ p.number }}</span>
              <span class="block text-xs text-muted">{{ p.outputs.length ? `Drives ${p.outputs.map(outputName).join(', ')}` : 'No output set to follow it' }}</span>
            </span>
            <USwitch
              v-if="data.pc_control && p.on !== null"
              :model-value="p.on"
              :loading="switching === p.number"
              :disabled="switching !== null"
              :aria-label="`PC output ${p.number}`"
              @update:model-value="v => setPC(p.number, v)"
            />
            <UBadge v-else-if="p.on !== null" :color="p.on ? 'warning' : 'neutral'" variant="subtle" :label="p.on ? 'On' : 'Off'" />
          </li>
        </ul>
        <p v-else class="text-xs text-muted">
          None named, used or on. "Show unused" lists all eight.
        </p>
      </div>
      <div v-if="data.control_timers?.length || data.timers_error" class="text-sm">
        <p class="text-xs font-medium text-muted">
          Control timers
        </p>
        <p v-if="data.timers_error && !data.control_timers.length" class="text-xs text-muted">
          Couldn't read them: {{ data.timers_error.error }}
        </p>
        <ul v-else class="mt-1 space-y-1">
          <li v-for="t in data.control_timers" :key="t.number" class="flex items-center justify-between gap-3">
            <span>
              Control timer {{ t.number }}
              <span class="block text-xs text-muted">{{ timerDrives(t) }}</span>
            </span>
            <USwitch
              v-if="data.pc_control && !t.arms.length && !t.disarms.length && !data.timers_error"
              :model-value="t.on"
              :loading="switching === 100 + t.number"
              :disabled="switching !== null"
              :aria-label="`Control timer ${t.number}`"
              @update:model-value="v => setTimer(t.number, v)"
            />
            <UBadge v-else :color="t.on ? 'warning' : 'neutral'" variant="subtle" :label="t.on ? 'On' : 'Off'" />
          </li>
        </ul>
      </div>
      <div v-if="others.length" class="text-sm">
        <p class="text-xs font-medium text-muted">
          Also reported
        </p>
        <ul class="mt-1 space-y-0.5">
          <li v-for="l in others" :key="l.location" class="flex justify-between gap-2">
            <span>{{ l.name }}</span>
            <span class="text-muted tabular-nums">{{ outputsOn(l.state) }} · {{ ago(l.at) }}</span>
          </li>
        </ul>
      </div>
      <p class="text-xs text-muted">
        The alarm service reads the outputs when it connects to the panel, and the panel reports each change. Which bit is which output is inferred, not yet checked against the panel. PC control outputs and control timers switch only with the service's gateway.control on; to drive something with one, set an output's type to PC control or Control timer. A switched timer still changes at its next scheduled time.
      </p>
    </div>
  </UCard>
</template>
