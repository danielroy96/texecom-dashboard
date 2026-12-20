<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { LogEntry, SystemTest, TestRun, Tests } from '~/utils/types'
import { ApiError } from '~/utils/errors'

// The panel's own tests: the bell, strobe, speaker, panel outputs and digi
// outputs tests, which the alarm service runs with the panel's own test command (it sets what the
// keypad's System Tests sets; no code, no keys). A test stops when you stop it, when its time is
// up, or if an area is armed. Soak test is shown read-only: which zones go on test, for how long,
// and any failures; it's started at a keypad (Engineer Utils). The walk test is the Walk test
// page.

const { api } = useApi()
const { info } = usePanel()

const data = ref<Tests | null>(null)
const error = ref<string | null>(null)

// Starting or stopping a test moves `epoch` on. A load that went out before then answers with
// the test as it was (on the real panel a load can take seconds while a test stops), so its
// answer is dropped instead of bringing back a test that's over.
let epoch = 0
async function load() {
  const asked = epoch
  try {
    const got = await api<Tests>('tests')
    if (asked !== epoch)
      return
    data.value = got
    error.value = null
  }
  catch (err) {
    if (asked === epoch)
      error.value = (err as Error).message
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
async function poll() {
  await load()
  timer = setTimeout(poll, data.value?.running ? 2000 : 30_000)
}
onMounted(poll)
onBeforeUnmount(() => clearTimeout(timer))

const running = computed(() => data.value?.running ?? null)
const enabled = computed(() => data.value?.enabled ?? info.value?.controls?.tests ?? false)

// ------------------------------------------------------------------ starting

const live = useLivePanel()
const choosing = ref<SystemTest | null>(null)
const seconds = ref(30)
const outputs = ref<number[]>([])
const here = ref(false)
const busy = ref(false)
const startError = ref<string | null>(null)
const now = useNow()

// Panel output 1 drives the bell: choosing it is like the bell test.
const outsideNow = computed(() => !!choosing.value?.outside
  && (choosing.value.key !== 'panel_outputs' || outputs.value.includes(1)))

function choose(t: SystemTest) {
  choosing.value = t
  seconds.value = t.default_seconds
  outputs.value = []
  here.value = false
  startError.value = null
}

function explain(err: unknown): string {
  const run = errorCode(err) === 'not_started' && err instanceof ApiError
    ? err.data.run as TestRun | undefined
    : undefined
  return explainError(err, {
    not_unset: 'Tests only run while every area is disarmed.',
    not_started: `The panel didn't show the test running, so it was stopped again.${run?.message
      ? ` (${run.message})`
      : ''}`,
  })
}

async function startTest() {
  const t = choosing.value
  if (!live.value || (outsideNow.value && !here.value) || !t || (t.outputs && !outputs.value.length))
    return
  busy.value = true
  startError.value = null
  try {
    const res = await api<{ ok: boolean, run: TestRun }>(`tests/${t.key}/start`, {
      method: 'POST',
      body: {
        seconds: seconds.value,
        outputs: t.outputs
          ? [...outputs.value].sort((a, b) => a - b)
          : undefined,
      },
    })
    // Show it running at once, from the start's own answer; the next poll catches up.
    epoch++
    if (data.value)
      data.value = { ...data.value, running: res.run }
    choosing.value = null
    clearTimeout(timer)
    timer = setTimeout(poll, 2000)
  }
  catch (err) {
    startError.value = explain(err)
  }
  finally {
    busy.value = false
  }
}

// ------------------------------------------------------------------ stopping

const stopping = ref(false)
const toast = useToast()
async function stopTest() {
  stopping.value = true
  try {
    const res = await api<{ ok: boolean, run: TestRun }>('tests/stop', { method: 'POST', body: {} })
    // Over, from the stop's own answer.
    epoch++
    if (data.value) {
      data.value = {
        ...data.value,
        running: null,
        runs: [res.run, ...data.value.runs],
      }
    }
    if (!res.ok) {
      toast.add({
        color: 'error',
        icon: 'i-lucide-triangle-alert',
        title: 'Check the panel',
        description: res.run.message,
      })
    }
  }
  catch (err) {
    toast.add({
      color: 'error',
      icon: 'i-lucide-circle-x',
      title: 'Couldn\'t stop the test',
      description: (err as Error).message,
    })
  }
  finally {
    stopping.value = false
    await load()
  }
}

const startedText = computed(() => {
  const r = running.value
  if (!r)
    return ''
  return `Started ${when(r.started)}${r.by
    ? ` by ${r.by}`
    : ''}.`
})

const remaining = computed(() => {
  if (!running.value?.ends)
    return ''
  const s = Math.max(0, Math.round((new Date(running.value.ends).getTime() - now.value) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})

// ------------------------------------------------------------------ results

const RESULTS: Record<string, { label: string, color: 'success' | 'neutral' | 'warning' | 'error' }> = {
  stopped: { label: 'Stopped', color: 'success' },
  timed_out: { label: 'Ran its time', color: 'success' },
  area_set: { label: 'Stopped: an area was armed', color: 'warning' },
  not_started: { label: 'Didn\'t start', color: 'warning' },
  stop_failed: { label: 'Didn\'t stop', color: 'error' },
  interrupted: { label: 'Stopped after a restart', color: 'warning' },
}
const resultOf = (r: TestRun) => RESULTS[r.result ?? ''] ?? { label: r.result ?? '', color: 'neutral' as const }
function when(iso?: string) {
  return iso
    ? formatTime(iso, { seconds: true })
    : ''
}
function duration(r: TestRun) {
  if (!r.ended)
    return ''
  const s = Math.round((new Date(r.ended).getTime() - new Date(r.started).getTime()) / 1000)
  return s < 120
    ? `${s} s`
    : `${Math.round(s / 60)} min`
}
// What a run did: an output test's outputs.
function detail(r: TestRun) {
  if (!r.outputs?.length)
    return ''
  return `${r.outputs.length === 1
    ? 'Output'
    : 'Outputs'} ${r.outputs.join(', ')}`
}

function toggleOutput(n: number, on: boolean | 'indeterminate') {
  outputs.value = on === true
    ? [
        ...new Set([...outputs.value, n]),
      ]
    : outputs.value.filter(o => o !== n)
}

function durations(t: SystemTest) {
  return [
    5,
    15,
    30,
    60,
    120,
    300,
    600,
    900,
    1200,
    1800,
  ]
    .filter(s => s <= t.max_seconds)
    .map(s => ({
      label: s < 60
        ? `${s} seconds`
        : `${s / 60} minute${s === 60
          ? ''
          : 's'}`,
      value: s,
    }))
}

const soak = computed(() => data.value?.soak ?? null)
const soakAreas = computed(() => Object.entries(soak.value?.areas ?? {})
  .filter(([, a]) => a.on_test || a.test_fail)
  .map(([n, a]) => ({
    area: areaLetter(Number(n)),
    ...a,
  })))

const areaName = useAreaName()

type SoakZone = NonNullable<Tests['soak']['zones']>[number]
const soakZoneColumns: TableColumn<SoakZone>[] = [
  {
    accessorKey: 'number',
    header: 'Zone',
    meta: {
      class: { td: 'w-16 tabular-nums' },
    },
  },
  {
    id: 'name',
    header: 'Name',
    cell: ({ row }) => row.original.name || `Zone ${row.original.number}`,
    meta: {
      class: { td: 'text-highlighted' },
    },
  },
  {
    id: 'failed',
    header: '',
    meta: {
      class: { td: 'text-right' },
    },
  },
]

/** Code 71 is a soak test failure: its parameter is the zone. */
const SOAK_FAIL = 71
function soakZone(e: LogEntry) {
  if (e.code !== SOAK_FAIL)
    return ''
  const name = soak.value?.zones?.find(z => z.number === e.parameter)?.name
  return name
    ? `${name} · zone ${e.parameter}`
    : `Zone ${e.parameter}`
}
const soakEventColumns: TableColumn<LogEntry>[] = [
  {
    id: 'when',
    header: 'When',
    cell: ({ row }) => formatTime(row.original.panel_time),
    meta: {
      class: { td: 'tabular-nums' },
    },
  },
  {
    accessorKey: 'name',
    header: 'Event',
    meta: {
      class: { td: 'text-highlighted' },
    },
  },
  {
    id: 'zone',
    header: 'Zone',
    cell: ({ row }) => soakZone(row.original),
  },
]

type Screen = NonNullable<TestRun['screens']>[number]
const screenColumns: TableColumn<Screen>[] = [
  {
    accessorKey: 'step',
    header: 'Step',
    meta: {
      class: { td: 'text-muted' },
    },
  },
  {
    id: 'line1',
    header: 'Line 1',
    cell: ({ row }) => row.original.lines[0],
    meta: {
      class: { td: 'whitespace-pre text-default' },
    },
  },
  {
    id: 'line2',
    header: 'Line 2',
    cell: ({ row }) => row.original.lines[1],
    meta: {
      class: { td: 'whitespace-pre text-default' },
    },
  },
]
const runItems = computed(() => (data.value?.runs ?? []).map((r, i) => ({
  value: String(i),
  run: r,
})))
</script>

<template>
  <PagePanel
    id="tests"
    title="System tests"
    icon="i-lucide-bell-ring"
    narrow
    description="The panel's own tests, as in a keypad's System Tests menu. The alarm service starts and stops them with the panel's test command. Each test stops when you stop it, when its time is up, or if an area is armed. For a walk test, use the Walk test page."
  >
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't load the tests" :description="error" />
    <UAlert
      v-else-if="data && !enabled"
      color="neutral"
      variant="subtle"
      icon="i-lucide-lock"
      title="Tests from the app are turned off"
      description="Running tests from this app is turned off in the alarm service's settings. Until it's on, use a keypad: code, Menu, Yes, then 4 (System Tests)."
    />

    <UCard v-if="running" :ui="{ root: 'ring-2 ring-warning' }">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold text-highlighted">
              {{ running.label }} · {{ live && !error ? 'Running' : 'Last reported running' }}
            </h2>
            <p class="text-sm text-muted">
              <template v-if="detail(running)">
                {{ detail(running) }}.
              </template>
              {{ startedText }}
              <template v-if="live && !error && remaining !== '0:00'">
                Automatic stop in {{ remaining }}.
              </template>
              <template v-else>
                Stop unconfirmed. Check the panel.
              </template>
            </p>
          </div>
          <UButton color="error" size="lg" icon="i-lucide-square" label="Stop" :loading="stopping" @click="stopTest" />
        </div>
      </template>
    </UCard>

    <div v-if="!data && !error" class="space-y-3">
      <USkeleton v-for="n in 4" :key="n" class="h-16" />
    </div>
    <UCard v-if="data">
      <template #header>
        <h2 class="font-semibold text-highlighted">
          Tests
        </h2>
      </template>
      <ul class="divide-y divide-default">
        <li v-for="t in data.tests" :key="t.key" class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0">
          <p class="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 font-medium text-highlighted">
            <span>{{ t.label }}</span>
            <span v-if="t.loud || t.outside" class="inline-flex gap-1">
              <UBadge v-if="t.loud" color="warning" variant="subtle" size="sm" label="Loud" />
              <UBadge v-if="t.outside" color="warning" variant="subtle" size="sm" label="Outside" />
            </span>
          </p>
          <div class="col-span-full @md/panel:col-span-1">
            <p class="text-sm text-muted">
              {{ t.help }}
            </p>
            <ul v-if="t.outputs" class="mt-1 text-xs text-muted">
              <li v-for="o in t.outputs" :key="o.number">
                {{ o.number }}: {{ o.function || 'not known' }}
              </li>
            </ul>
          </div>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-play"
            class="col-start-2 row-start-1"
            label="Start"
            :aria-label="`Start ${t.label}`" :disabled="!live || !enabled || !!running"
            @click="choose(t)"
          />
        </li>
      </ul>
    </UCard>

    <UCard v-if="soak">
      <template #header>
        <h2 class="font-semibold text-highlighted">
          Soak test
        </h2>
      </template>
      <div class="space-y-3 text-sm">
        <p class="text-muted">
          Zones with the On test attribute go on soak test when an engineer starts it for their area (Engineer Utils → Soak Test Areas). For {{ soak.days ?? '?' }} days they don't cause an alarm; an activation is logged as a soak test failure instead.
        </p>
        <UAlert v-if="soak.error" color="error" variant="subtle" icon="i-lucide-circle-x" :description="soak.error.error" />
        <template v-else>
          <UEmpty v-if="!soak.zones?.length" icon="i-lucide-flask-conical" description="No zone has the On test attribute." variant="naked" size="sm" />
          <UTable
            v-else
            tabindex="0" role="region" aria-label="Soak test zones"
            :data="soak.zones"
            :columns="soakZoneColumns" :ui="cardTableUI"
          >
            <template #failed-cell="{ row: { original: z } }">
              <UBadge v-if="z.failed" color="error" variant="subtle" size="sm" label="Failed" />
            </template>
          </UTable>
          <ul v-if="soakAreas.length" class="space-y-1">
            <li v-for="a in soakAreas" :key="a.area">
              {{ areaName(Number(a.area)) }}: {{ a.test_fail ? 'a zone has failed its soak test' : 'zones on soak test' }}
            </li>
          </ul>
          <div v-if="soak.events?.length">
            <p class="font-medium text-highlighted">
              Recent soak and walk tests
            </p>
            <UTable
              tabindex="0" role="region" aria-label="Soak test events"
              :data="soak.events"
              :columns="soakEventColumns" class="mt-1" :ui="cardTableUI"
            />
          </div>
        </template>
      </div>
    </UCard>

    <UCard v-if="data?.runs.length">
      <template #header>
        <h2 class="font-semibold text-highlighted">
          Recent runs
        </h2>
      </template>
      <UAccordion :items="runItems" type="multiple" :ui="{ trigger: 'text-sm py-2.5', body: 'pb-3' }">
        <template #leading="{ item }">
          <UBadge :color="resultOf(item.run).color" variant="subtle" size="sm" :label="resultOf(item.run).label" class="shrink-0" />
        </template>
        <template #default="{ item }">
          <span class="flex min-w-0 flex-wrap items-baseline gap-x-2 text-start">
            <span class="font-medium text-highlighted">{{ item.run.label }}</span>
            <span class="text-xs font-normal text-muted">{{ when(item.run.started) }}<template v-if="detail(item.run)"> · {{ detail(item.run) }}</template><template v-if="duration(item.run)"> · {{ duration(item.run) }}</template><template v-if="item.run.user"> · {{ item.run.user }}</template></span>
          </span>
        </template>
        <template #body="{ item }">
          <p v-if="item.run.message" class="text-sm text-warning">
            {{ item.run.message }}
          </p>
          <p v-if="!item.run.screens?.length && !item.run.message" class="text-xs text-muted">
            Nothing more was recorded.
          </p>
          <UTable v-if="item.run.screens?.length" :data="item.run.screens" :columns="screenColumns" class="mt-1" :ui="{ th: 'px-2 py-1.5 text-xs', td: 'px-2 py-1 font-mono text-xs' }" />
        </template>
      </UAccordion>
    </UCard>

    <UModal
      :open="choosing !== null"
      :title="choosing ? `Start the ${choosing.label.toLowerCase()}` : ''"
      description="The alarm service starts it with the panel's test command."
      @update:open="v => { if (!v) choosing = null }"
    >
      <template #body>
        <form v-if="choosing" class="space-y-3" @submit.prevent="startTest">
          <UAlert
            v-if="choosing.loud || choosing.outside || choosing.outputs"
            color="warning"
            variant="subtle"
            :icon="choosing.outside ? 'i-lucide-megaphone' : 'i-lucide-zap'"
            :description="choosing.help"
          />
          <UFormField v-if="choosing.outputs" label="Outputs to switch on">
            <div class="space-y-1">
              <UCheckbox
                v-for="o in choosing.outputs"
                :key="o.number"
                :model-value="outputs.includes(o.number)"
                :label="`${o.label}: ${o.function || 'not known'}`"
                @update:model-value="v => toggleOutput(o.number, v)"
              />
            </div>
          </UFormField>
          <UFormField label="Run for">
            <USelect v-model="seconds" :items="durations(choosing)" class="w-full" />
          </UFormField>
          <UCheckbox v-if="outsideNow" v-model="here" :label="choosing.key === 'strobe' ? 'I understand the strobe will be visible outside' : 'I understand the external bell will be audible outside'" />
          <UAlert
            v-if="startError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="startError"
          />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="choosing = null" />
          <UButton
            color="primary"
            icon="i-lucide-play"
            class="col-start-2 row-start-1"
            label="Start"
            :loading="busy"
            :disabled="!live || (outsideNow && !here) || (!!choosing?.outputs && !outputs.length)"
            @click="startTest"
          />
        </div>
      </template>
    </UModal>
  </PagePanel>
</template>
