<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

// A walk test without the panel's own (which beeps, task 16) and without someone watching a
// keypad: start it, walk the building, and each zone ticks as it goes active, from the panel's
// live zone events. Finish to see what was missed, and print the result. The last result is
// kept in this browser.

const { state, recent, schema, refresh } = usePanel()
const live = useLivePanel()
const checking = ref(false)

interface Tick {
  zone: number
  at: string
  count: number
}

interface Result {
  started: string
  finished: string
  zones: Array<{ zone: number, name: string, type_name: string }>
  ticks: Tick[]
  /** Whether the event stream dropped at any point (a zone could have been missed). */
  dropped: boolean
}

const STORAGE_KEY = 'texecom-dashboard:walk-test'

const zones = computed(() => Object.entries(state.value?.zones ?? {})
  .map(([n, z]) => ({
    zone: Number(n),
    name: z.name || `Zone ${n}`,
    reason: walkExclusion(z, state.value!.areas, schema.value?.walk_types ?? []),
    type_name: z.type_name,
  }))
  .sort((a, b) => a.zone - b.zone))

const chosen = ref<number[]>([])
const eligible = computed(() => zones.value.filter(z => !z.reason).map(z => z.zone))
let initialised = false
watch(eligible, (list) => {
  if (!initialised && list.length) {
    initialised = true
    chosen.value = list
  }
}, { immediate: true })

function toggle(zone: number, on: boolean) {
  chosen.value = on
    ? [
        ...new Set([...chosen.value, zone]),
      ]
    : chosen.value.filter(z => z !== zone)
}

const running = ref(false)
const startedAt = ref<Date | null>(null)
const ticks = ref<Record<number, Tick>>({})
const dropped = ref(false)
const result = ref<Result | null>(null)
const now = useNow()

onMounted(() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved)
      result.value = JSON.parse(saved) as Result
  }
  catch {
    // no storage here: the result just isn't kept
  }
})

const ready = computed(() => live.value && !!chosen.value.length && chosen.value.every(n => eligible.value.includes(n)))
const selection = ref<Result['zones']>([])
async function start() {
  if (!ready.value || checking.value)
    return
  checking.value = true
  await refresh()
  checking.value = false
  if (!ready.value)
    return
  selection.value = zones.value.filter(z => chosen.value.includes(z.zone)).map(({ zone, name, type_name }) => ({ zone, name, type_name }))
  ticks.value = {}
  dropped.value = false
  startedAt.value = new Date()
  result.value = null
  running.value = true
}

watch(() => recent.value[0], (ev) => {
  if (!running.value || !ev || ev.type !== 'zone' || !ev.active || !chosen.value.includes(ev.zone))
    return
  const t = ticks.value[ev.zone]
  ticks.value[ev.zone] = t
    ? { ...t, count: t.count + 1 }
    : {
        zone: ev.zone,
        at: ev.at.toISOString(),
        count: 1,
      }
})
watch(ready, (ok) => {
  if (ok)
    return
  if (running.value) {
    dropped.value = true
    finish()
  }
  chosen.value = chosen.value.filter(n => eligible.value.includes(n))
}, { flush: 'sync' })
watch(eligible, (list) => {
  if (!running.value)
    chosen.value = chosen.value.filter(n => list.includes(n))
})

function finish() {
  running.value = false
  result.value = {
    started: startedAt.value!.toISOString(),
    finished: new Date().toISOString(),
    zones: selection.value,
    ticks: Object.values(ticks.value),
    dropped: dropped.value,
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(result.value))
  }
  catch {
    // not kept
  }
}

const walking = computed(() => zones.value.filter(z => chosen.value.includes(z.zone)))
const done = computed(() => walking.value.filter(z => ticks.value[z.zone]).length)
const elapsed = computed(() => {
  if (!startedAt.value)
    return ''
  const s = Math.floor((now.value - startedAt.value.getTime()) / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})

const missed = computed(() => result.value?.zones.filter(z => !result.value!.ticks.some(t => t.zone === z.zone)) ?? [])
const passed = computed(() => result.value?.zones.filter(z => result.value!.ticks.some(t => t.zone === z.zone)) ?? [])
const tickOf = (zone: number) => result.value?.ticks.find(t => t.zone === zone)
const time = (iso: string) => formatTime(iso, { date: false, seconds: true })
const day = (iso: string) => formatTime(iso)
const resultColumns: TableColumn<Result['zones'][number]>[] = [
  { id: 'zone', header: 'Zone' },
  {
    id: 'tick',
    header: 'Activity detected',
    meta: {
      class: { th: 'text-right', td: 'text-right whitespace-nowrap tabular-nums' },
    },
  },
]
function printResult() {
  window.print()
}
function duration(r: Result) {
  const seconds = Math.round((Date.parse(r.finished) - Date.parse(r.started)) / 1000)
  return seconds < 60
    ? `${seconds} s`
    : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}
</script>

<template>
  <PagePanel
    id="walk-test"
    title="Walk test"
    icon="i-lucide-footprints"
    narrow
    description="This check records live zone activity. Normal alarm operation continues. For the panel’s own test, use Walk Test at the keypad."
  >
    <UAlert v-if="!live" color="warning" title="Waiting for current area and zone status" />
    <UAlert v-if="result?.dropped" color="warning" title="Listening interrupted" description="The connection or zone eligibility changed. Activity may have been missed." />

    <UCard v-if="!running">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold text-highlighted">
            Zones to walk <span class="font-normal text-muted tabular-nums">· {{ chosen.length }} of {{ zones.length }}</span>
          </h2>
          <div class="flex flex-wrap items-center gap-1">
            <UButton size="sm" color="neutral" variant="ghost" label="All eligible" :disabled="!live || checking" @click="chosen = [...eligible]" />
            <UButton size="sm" color="neutral" variant="ghost" label="None" @click="initialised = true; chosen = []" />
            <UButton icon="i-lucide-play" label="Start listening" :loading="checking" :disabled="!ready" @click="start" />
          </div>
        </div>
      </template>
      <div v-if="!state" class="grid gap-2 sm:grid-cols-2">
        <USkeleton v-for="n in 6" :key="n" class="h-10" />
      </div>
      <div v-else class="grid gap-1.5 sm:grid-cols-2">
        <UCheckbox
          v-for="z in zones"
          :key="z.zone"
          :model-value="chosen.includes(z.zone)"
          :label="z.name"
          :description="[`Zone ${z.zone} · ${z.type_name}`, z.reason].filter(Boolean).join(' · ')"
          :disabled="!live || checking || !!z.reason"
          @update:model-value="v => toggle(z.zone, !!v)"
        />
      </div>
      <template #footer>
        <p class="text-xs text-muted">
          Only eligible detectors in disarmed areas are included. Listening stops if the connection or area status changes.
        </p>
      </template>
    </UCard>

    <UCard v-else>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold text-highlighted">
            {{ done }} of {{ walking.length }} zones
            <span class="font-normal text-muted tabular-nums">· {{ elapsed }}</span>
          </h2>
          <div class="flex items-center gap-2">
            <UBadge :color="live ? 'success' : 'warning'" variant="subtle" :label="live ? 'Listening' : 'Reconnecting'" />
            <UButton color="neutral" icon="i-lucide-square" label="Finish" @click="finish" />
          </div>
        </div>
      </template>
      <UProgress :model-value="walking.length ? (100 * done) / walking.length : 0" class="mb-4" />
      <div class="grid gap-2 sm:grid-cols-2">
        <div
          v-for="z in walking"
          :key="z.zone"
          class="flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2 transition-colors"
          :class="ticks[z.zone] ? 'bg-success/10' : 'bg-elevated/50'"
        >
          <div class="min-w-0">
            <p class="truncate text-sm font-medium">
              {{ z.name }}
            </p>
            <p class="text-xs text-muted">
              Zone {{ z.zone }} · {{ z.type_name }}
            </p>
          </div>
          <span v-if="ticks[z.zone]" class="flex shrink-0 items-center gap-1 text-xs text-success tabular-nums">
            {{ time(ticks[z.zone]!.at) }}<template v-if="ticks[z.zone]!.count > 1"> ×{{ ticks[z.zone]!.count }}</template>
            <UIcon name="i-lucide-circle-check" class="size-5" />
          </span>
          <UIcon v-else name="i-lucide-circle-dashed" class="size-5 shrink-0 text-dimmed" />
        </div>
      </div>
    </UCard>

    <UCard v-if="result && !running" class="print-area">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold text-highlighted">
              Walk test: {{ missed.length ? `No activity recorded for ${missed.length}` : 'activity detected in every selected zone' }}
            </h2>
            <p class="text-xs text-muted">
              {{ day(result.started) }}, {{ duration(result) }}, {{ passed.length }} of {{ result.zones.length }} zones
            </p>
          </div>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-printer" label="Print" class="print:hidden" @click="printResult" />
        </div>
      </template>
      <div class="space-y-3 text-sm">
        <UAlert
          v-if="missed.length"
          color="warning"
          variant="subtle"
          icon="i-lucide-circle-x"
          :title="`No activity recorded for ${missed.map(z => z.name).join(', ')}`"
          description="Missing activity alone does not confirm a detector fault."
        />
        <p v-if="result.dropped" class="text-warning">
          Listening was interrupted. Some activity may be missing.
        </p>
        <UTable :data="result.zones" :columns="resultColumns" :ui="{ td: 'py-1.5', th: 'py-1.5' }">
          <template #zone-cell="{ row: { original: z } }">
            {{ z.name }} <span class="text-muted">· zone {{ z.zone }} · {{ z.type_name }}</span>
          </template>
          <template #tick-cell="{ row: { original: z } }">
            <span v-if="tickOf(z.zone)" class="inline-flex items-center gap-1 text-success">
              {{ time(tickOf(z.zone)!.at) }}{{ tickOf(z.zone)!.count > 1 ? ` ×${tickOf(z.zone)!.count}` : '' }}
              <UIcon name="i-lucide-circle-check" class="size-4" />
            </span>
            <span v-else class="inline-flex items-center gap-1 text-warning">
              No activity recorded
              <UIcon name="i-lucide-circle-x" class="size-4" />
            </span>
          </template>
        </UTable>
      </div>
    </UCard>
  </PagePanel>
</template>
