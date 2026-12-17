<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

// A walk test without the panel's own (which beeps, task 16) and without someone watching a
// keypad: start it, walk the building, and each zone ticks as it goes active, from the panel's
// live zone events. Finish to see what was missed, and print the result. The last result is
// kept in this browser.

const { state, recent, streaming } = usePanel()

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

/** Zone types a walk can set off: entry/exit, interior and perimeter. */
const WALKABLE = new Set([1, 2, 3, 4])

const zones = computed(() => Object.entries(state.value?.zones ?? {})
  .map(([n, z]) => ({
    zone: Number(n),
    name: z.name || `Zone ${n}`,
    type: z.type,
    type_name: z.type_name,
  }))
  .sort((a, b) => a.zone - b.zone))

const chosen = ref<number[]>([])
watch(zones, (list) => {
  if (!chosen.value.length)
    chosen.value = list.filter(z => WALKABLE.has(z.type)).map(z => z.zone)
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

function start() {
  ticks.value = {}
  dropped.value = !streaming.value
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
watch(streaming, (up) => {
  if (running.value && !up)
    dropped.value = true
})

function finish() {
  running.value = false
  result.value = {
    started: startedAt.value!.toISOString(),
    finished: new Date().toISOString(),
    zones: zones.value.filter(z => chosen.value.includes(z.zone)).map(({ zone, name, type_name }) => ({ zone, name, type_name })),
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
    header: 'Active at',
    meta: {
      class: { th: 'text-right', td: 'text-right whitespace-nowrap tabular-nums' },
    },
  },
]
function printResult() {
  window.print()
}
const minutes = (r: Result) => Math.max(1, Math.round((new Date(r.finished).getTime() - new Date(r.started).getTime()) / 60_000))
</script>

<template>
  <PagePanel
    id="walk-test"
    title="Walk test"
    icon="i-lucide-footprints"
    narrow
    description="Walk past every detector and open every door and window. Each zone ticks as the panel reports it active. Nothing sounds and nothing is armed: this only listens. (The panel's own walk test, which beeps at the keypads, is separate.)"
  >
    <UAlert
      v-if="running && dropped"
      color="warning"
      variant="subtle"
      icon="i-lucide-unplug"
      title="The live connection dropped during the test"
      description="A zone active while it was down won't have ticked. Walk past anything still unticked again."
    />

    <UCard v-if="!running">
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-semibold text-highlighted">
            Zones to walk <span class="font-normal text-muted tabular-nums">· {{ chosen.length }} of {{ zones.length }}</span>
          </h2>
          <div class="flex items-center gap-1">
            <UButton size="sm" color="neutral" variant="ghost" label="All" @click="chosen = zones.map(z => z.zone)" />
            <UButton size="sm" color="neutral" variant="ghost" label="None" @click="chosen = []" />
            <UButton icon="i-lucide-play" label="Start" :disabled="!chosen.length || !state" @click="start" />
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
          :description="`Zone ${z.zone} · ${z.type_name}`"
          @update:model-value="v => toggle(z.zone, !!v)"
        />
      </div>
      <template #footer>
        <p class="text-xs text-muted">
          Entry/exit, interior and perimeter zones are picked to start with; 24-hour, fire and the like can't be walked.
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
            <UBadge :color="streaming ? 'success' : 'warning'" variant="subtle" :label="streaming ? 'Listening' : 'Reconnecting'" />
            <UButton color="neutral" icon="i-lucide-square" label="Finish" @click="finish" />
          </div>
        </div>
      </template>
      <UProgress :model-value="walking.length ? (100 * done) / walking.length : 0" class="mb-4" />
      <div class="grid gap-2 sm:grid-cols-2">
        <div
          v-for="z in walking"
          :key="z.zone"
          class="flex items-center justify-between gap-2 rounded-md px-3 py-2 transition-colors"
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
              Walk test: {{ missed.length ? `${missed.length} missed` : 'every zone passed' }}
            </h2>
            <p class="text-xs text-muted">
              {{ day(result.started) }}, {{ minutes(result) }} min, {{ passed.length }} of {{ result.zones.length }} zones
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
          :title="`Didn't trigger: ${missed.map(z => z.name).join(', ')}`"
          description="Walk past it again. If it still doesn't trigger, check the detector's LED, its battery (wireless) or its wiring."
        />
        <p v-if="result.dropped" class="text-warning">
          The live connection dropped during this test: a missed zone may have triggered unseen.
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
              Missed
              <UIcon name="i-lucide-circle-x" class="size-4" />
            </span>
          </template>
        </UTable>
      </div>
    </UCard>
  </PagePanel>
</template>
