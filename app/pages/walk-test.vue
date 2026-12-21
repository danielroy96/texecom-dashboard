<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { WalkTick } from '~/composables/useWalkActivity'

// A walk test without the panel's own (which beeps, task 16) and without someone watching a
// keypad: start it, walk the building, and each zone ticks as it goes active, from the panel's
// live zone events. Finish to see what was missed, and print the result. The last result is
// kept in this browser.

const { state, recent, schema, refresh } = usePanel()
const live = useLivePanel()
const checking = ref(false)

interface Result {
  started: string
  finished: string
  zones: Array<{ zone: number, name: string, type_name: string }>
  ticks: WalkTick[]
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

const search = ref('')
const choices = computed(() => {
  const q = search.value.trim().toLowerCase()
  const number = /^(?:zone\s*(?:#\s*)?|z|#)?(\d+)$/.exec(q)
  return zones.value.filter(z => number
    ? z.zone === Number(number[1])
    : `${z.name} ${z.type_name}`.toLowerCase().includes(q)).map(z => ({
    value: String(z.zone),
    label: z.name,
    description: [`Zone ${z.zone} · ${z.type_name}`, z.reason].filter(Boolean).join(' · '),
    disabled: !!z.reason,
  }))
})
const selected = computed({
  get: () => chosen.value.map(String),
  set: (items: string[]) => {
    chosen.value = items.map(Number).filter(n => eligible.value.includes(n))
  },
})

const running = ref(false)
const startedAt = ref<Date | null>(null)
const ticks = useWalkActivity(() => recent.value[0], n => running.value && chosen.value.includes(n))
const dropped = ref(false)
const result = ref<Result | null>(null)
const now = useNow()
const waitingOnly = ref(false)
const missedOnly = ref(false)
const report = useTemplateRef('report')
function showResult() {
  const card = report.value?.$el
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'start' })
}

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
  waitingOnly.value = false
  missedOnly.value = false
  search.value = ''
  ticks.value = {}
  dropped.value = false
  startedAt.value = new Date()
  result.value = null
  running.value = true
}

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

watch(running, (active) => {
  if (!active)
    void nextTick(showResult)
}, { flush: 'post' })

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

const walking = computed(() => selection.value.filter(z => !waitingOnly.value || !ticks.value[z.zone]))
const done = computed(() => Object.keys(ticks.value).length)
const elapsed = computed(() => {
  if (!startedAt.value)
    return ''
  const s = Math.max(0, Math.floor((now.value - startedAt.value.getTime()) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})

const resultRows = computed(() => {
  const detected = new Map(result.value?.ticks.map(t => [t.zone, t]))
  return result.value?.zones.map(z => ({
    ...z,
    tick: detected.get(z.zone),
  })) ?? []
})
const missed = computed(() => resultRows.value.filter(z => !z.tick).length)
const time = (iso: string) => formatTime(iso, { date: false, seconds: true })
type ResultRow = (typeof resultRows.value)[number]
const resultColumns: TableColumn<ResultRow>[] = [
  { id: 'zone', header: 'Zone' },
  {
    id: 'tick',
    header: 'Activity',
    meta: {
      class: { th: 'text-right', td: 'text-right tabular-nums' },
    },
  },
]
// Keep every result in the printout, even if only missed zones are on screen.
function resultClass(row: { original: ResultRow }) {
  return missedOnly.value && row.original.tick
    ? 'hidden print:table-row'
    : ''
}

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
    narrow requires="state"
    description="This check listens for zone activity. Normal alarm operation continues. For the panel’s own test, use Walk Test at the keypad."
  >
    <UAlert v-if="!live" color="warning" variant="subtle" icon="i-lucide-unplug" title="Waiting for current area and zone status" />

    <UCard v-if="!running">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <CardTitle :icon="viewFor('zones').icon">
            Zones to walk <span class="font-normal text-muted tabular-nums">· {{ chosen.length }} of {{ zones.length }}</span>
          </CardTitle>
          <UButton
            v-if="result" label="Last result" color="neutral" variant="ghost" size="sm"
            trailing-icon="i-lucide-arrow-down" @click="showResult"
          />
        </div>
        <div v-if="zones.length" class="mt-3 flex flex-wrap items-center gap-2">
          <FilterInput v-if="zones.length > 8 || search" v-model="search" label="Find a zone" class="w-full max-w-none basis-full @lg/panel:basis-32" />
          <UFieldGroup size="sm">
            <UButton color="neutral" variant="outline" label="All eligible" :disabled="!live || checking || !eligible.length" @click="chosen = [...eligible]" />
            <UButton color="neutral" variant="outline" label="None" :disabled="checking || !chosen.length" @click="initialised = true; chosen = []" />
          </UFieldGroup>
          <UButton icon="i-lucide-play" label="Start listening" class="ms-auto justify-center @max-sm/panel:w-full" :loading="checking" :disabled="!ready" @click="start" />
        </div>
        <p v-if="search" role="status" class="mt-2 text-xs text-muted">
          Showing {{ choices.length }} of {{ zones.length }} zones. Selection applies across searches.
        </p>
      </template>
      <div v-if="!state" class="grid gap-2 sm:grid-cols-2">
        <USkeleton v-for="n in 6" :key="n" class="h-12" />
      </div>
      <UEmpty v-else-if="!zones.length" :icon="viewFor('zones').icon" title="No zones reported" variant="naked" />
      <UEmpty v-else-if="!choices.length" icon="i-lucide-search-x" title="No matching zones" variant="naked" />
      <UCheckboxGroup
        v-else v-model="selected" aria-label="Zones to walk" :items="choices" :disabled="!live || checking"
        variant="card" :ui="{
          fieldset: 'grid grid-cols-1 gap-2 @lg/panel:grid-cols-2',
          item: 'px-3 py-2 opacity-100 has-disabled:border-dashed has-disabled:bg-muted',
          base: 'disabled:opacity-50',
          wrapper: 'min-w-0 wrap-anywhere',
          description: 'text-xs',
        }"
      />
      <template v-if="zones.length" #footer>
        <p class="text-xs text-muted">
          Only eligible detectors in disarmed areas are included. Listening stops if the connection or area status changes.
        </p>
      </template>
    </UCard>

    <UCard v-else :ui="{ root: 'overflow-clip', header: 'sticky -top-4 z-10 rounded-t-lg bg-default sm:-top-6 short:py-2' }">
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <CardTitle icon="i-lucide-footprints" class="tabular-nums">
              <span role="status">{{ done }} of {{ selection.length }} {{ selection.length === 1 ? 'zone' : 'zones' }}</span>
            </CardTitle>
            <p class="mt-1 flex items-center gap-2 text-sm text-muted tabular-nums">
              <UBadge :color="live ? 'success' : 'warning'" variant="subtle" :label="live ? 'Listening' : 'Reconnecting'" />
              {{ elapsed }}
            </p>
          </div>
          <UButton color="neutral" icon="i-lucide-square" label="Finish" @click="finish" />
        </div>
        <UProgress
          :model-value="done" :max="selection.length" class="mt-3"
          :get-value-label="() => 'Zones with activity'" :get-value-text="(value, total) => `${value} of ${total}`"
        />
        <USwitch v-if="selection.length > 8" v-model="waitingOnly" label="Hide zones with activity" size="sm" class="mt-3" />
      </template>
      <UEmpty v-if="!walking.length" title="Activity recorded in every selected zone" variant="naked" icon="i-lucide-circle-check" />
      <div v-else class="grid gap-2 @lg/panel:grid-cols-2">
        <div
          v-for="z in walking"
          :key="z.zone"
          class="flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2 transition-colors"
          :class="ticks[z.zone] ? 'bg-success/10' : 'bg-elevated/50'"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium wrap-anywhere">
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
          <span v-else class="inline-flex">
            <span class="sr-only">Waiting for activity</span>
            <UIcon name="i-lucide-circle-dashed" class="size-5 shrink-0 text-dimmed" />
          </span>
        </div>
      </div>
    </UCard>

    <UCard
      v-if="result && !running" ref="report" as="section" aria-label="Walk test result" tabindex="-1"
      data-print-area class="scroll-m-4 focus-visible:ring-2 focus-visible:ring-primary focus:outline-none"
    >
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <CardTitle icon="i-lucide-footprints">
            Walk test result
          </CardTitle>
          <UButton color="neutral" variant="outline" size="sm" icon="i-lucide-printer" :label="missedOnly ? 'Print all' : 'Print'" class="print:hidden" @click="printResult" />
        </div>
        <p class="mt-1 text-xs text-muted">
          {{ formatTime(result.started) }} · {{ duration(result) }}
        </p>
      </template>
      <div class="space-y-3 text-sm">
        <UAlert
          v-if="result.dropped" color="warning" variant="subtle" icon="i-lucide-unplug"
          title="Listening interrupted" description="The connection or zone eligibility changed. Activity may have been missed."
        />
        <UAlert
          v-if="missed" color="warning" variant="subtle" icon="i-lucide-circle-dashed"
          :title="resultRows.length === 1 ? 'No activity recorded' : `No activity recorded in ${missed} of ${resultRows.length} zones`"
          description="Missing activity alone does not confirm a detector fault."
        />
        <UAlert
          v-else color="success" variant="subtle" icon="i-lucide-circle-check"
          title="Activity recorded in every selected zone"
        />
        <USwitch v-if="missed && missed < resultRows.length" v-model="missedOnly" label="Hide zones with activity" size="sm" class="print:hidden" />
        <UTable
          :data="resultRows" :columns="resultColumns" :meta="{ class: { tr: resultClass } }"
          :ui="cardTableUI" tabindex="0" role="region" aria-label="Activity by zone"
        >
          <template #zone-cell="{ row: { original: z } }">
            <span class="block font-medium wrap-anywhere text-highlighted print:inline">{{ z.name }}</span>
            <span class="block text-xs wrap-anywhere text-muted print:ms-2 print:inline">Zone {{ z.zone }} · {{ z.type_name }}</span>
          </template>
          <template #tick-cell="{ row: { original: z } }">
            <span v-if="z.tick" class="inline-flex flex-wrap items-center justify-end gap-1 align-middle text-success">
              <span>{{ time(z.tick.at) }}</span>
              <span v-if="z.tick.count > 1">×{{ z.tick.count }}</span>
              <UIcon name="i-lucide-circle-check" class="size-4" />
            </span>
            <span v-else class="inline-flex items-center gap-1 align-middle text-warning">
              No activity
              <UIcon name="i-lucide-circle-dashed" class="size-4 shrink-0" />
            </span>
          </template>
        </UTable>
      </div>
    </UCard>
  </PagePanel>
</template>
