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

const { data, error: readError, checked, refetch, refresh, put } = usePanelRead('tests')
const error = computed(() => readError.value?.message ?? null)

// Starting or stopping a test moves `epoch` on. A load that went out before then answers with
// the test as it was (on the real panel a load can take seconds while a test stops), so its
// answer is dropped instead of bringing back a test that's over.
let epoch = 0
let timer: ReturnType<typeof setTimeout> | undefined
let mounted = false
async function poll(again = false) {
  if (!mounted)
    return
  clearTimeout(timer)
  const asked = ++epoch
  await (again
    ? refetch()
    : refresh())
  if (mounted && asked === epoch)
    timer = setTimeout(poll, data.value?.running ? 2000 : 30_000)
}
onMounted(() => {
  mounted = true
  void poll()
})
onBeforeUnmount(() => {
  mounted = false
  clearTimeout(timer)
})

// Starting from the bottom of the list must leave Stop in view once
// the dialog returns focus. Keep the first Tab for Stop.
const runSummary = useTemplateRef('runSummary')
function showRunning() {
  const card = runSummary.value?.$el
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'start' })
}

// The last visit's tests and results show at once, but not a test it left running: that may be over.
const running = computed(() => (checked.value && data.value?.running) || null)
const enabled = computed(() => data.value?.enabled ?? info.value?.controls?.tests ?? false)

// ------------------------------------------------------------------ starting

const live = useLivePanel()
const choosing = ref<SystemTest | null>(null)
const seconds = ref(30)
const outputs = ref<string[]>([])
const outputItems = computed(() => choosing.value?.outputs?.map(o => ({
  label: o.label,
  description: o.function || 'Function unknown',
  value: String(o.number),
})))
const here = ref(false)
const busy = ref(false)
const startError = ref<string | null>(null)
const now = useNow()

// Panel output 1 drives the bell: choosing it is like the bell test.
const outsideNow = computed(() => !!choosing.value?.outside
  && (choosing.value.key !== 'panel_outputs' || outputs.value.includes('1')))
watch(outsideNow, () => {
  here.value = false
})

const available = computed(() => live.value && checked.value && enabled.value && !running.value && !error.value)
const canStart = computed(() => available.value && !busy.value && !!choosing.value
  && (!outsideNow.value || here.value)
  && (!choosing.value.outputs || outputs.value.length > 0))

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
  if (!t || !canStart.value)
    return
  busy.value = true
  startError.value = null
  try {
    const res = await api<{ ok: boolean, run: TestRun }>(`tests/${t.key}/start`, {
      method: 'POST',
      body: {
        seconds: seconds.value,
        outputs: t.outputs
          ? outputs.value.map(Number).sort((a, b) => a - b)
          : undefined,
      },
    })
    // Show it running at once, from the start's own answer; the next poll catches up.
    epoch++
    if (data.value)
      put({ ...data.value, running: res.run })
    choosing.value = null
    clearTimeout(timer)
    if (mounted)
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
      put({
        ...data.value,
        running: null,
        runs: [res.run, ...data.value.runs],
      })
    }
    if (!res.ok) {
      toast.add({
        color: 'error',
        icon: 'i-lucide-circle-x',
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
    await poll(true)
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

const soak = computed(() => data.value?.soak ?? null)
const soakAreas = computed(() => soakTestAreas(soak.value?.areas))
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
    header: () => h('span', { class: 'sr-only' }, 'Test result'),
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
const runItems = computed(() => (data.value?.runs ?? []).map(r => ({
  value: r.started + r.test,
  run: r,
})))
</script>

<template>
  <PagePanel
    id="tests"
    title="System tests"
    icon="i-lucide-flask-conical"
    narrow
  >
    <template #description>
      Run a keypad System Test while all areas are disarmed. A test stops when you stop it, its time expires or an area is armed.
      To check detectors, use <ULink to="/walk-test" class="text-primary underline">
        Walk test
      </ULink>.
    </template>
    <UAlert
      v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x"
      :title="data ? 'Couldn\'t refresh the tests' : 'Couldn\'t load the tests'" :description="error"
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loadingAuto: true, onClick: () => poll(true) }]"
    />
    <UAlert
      v-else-if="data && !enabled"
      color="neutral"
      variant="subtle"
      icon="i-lucide-lock"
      title="Tests from the app are turned off"
      description="Running tests from this app is turned off in the alarm service's settings. Until it's on, use a keypad: code, Menu, Yes, then 4 (System Tests)."
    />

    <UCard
      v-if="running" ref="runSummary" as="section" :aria-label="`Active test · ${running.label}`" tabindex="-1"
      :ui="{ root: 'scroll-m-4 ring-2 ring-warning focus-visible:ring-3 focus:outline-none' }"
    >
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-1 wrap-anywhere">
          <CardTitle icon="i-lucide-flask-conical">
            {{ running.label }}
          </CardTitle>
          <p v-if="live && !error && remaining && remaining !== '0:00'" class="text-sm font-medium text-warning tabular-nums">
            Running · Stops in {{ remaining }}
          </p>
          <p v-else role="status" class="text-sm text-warning">
            Last reported running. Stop unconfirmed. Check the panel.
          </p>
        </div>
        <UButton color="error" size="lg" icon="i-lucide-square" label="Stop" :loading="stopping" @click="stopTest" />
      </div>
      <p class="mt-2 text-sm wrap-anywhere text-muted">
        <template v-if="detail(running)">
          {{ detail(running) }}.
        </template>
        {{ startedText }}
      </p>
    </UCard>

    <div v-if="!data && !error" class="space-y-3">
      <USkeleton v-for="n in 4" :key="n" class="h-16" />
    </div>
    <UCard v-if="data">
      <template #header>
        <CardTitle icon="i-lucide-flask-conical">
          Tests
        </CardTitle>
      </template>
      <UEmpty
        v-if="!data.tests.length" icon="i-lucide-flask-conical" variant="naked" size="sm"
        title="No system tests available" description="Check System Tests at a keypad."
      />
      <ul v-else class="divide-y divide-default">
        <li v-for="t in data.tests" :key="t.key" class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0">
          <p class="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 font-medium text-highlighted">
            <span>{{ t.label }}</span>
            <span v-if="t.loud || t.outside" class="inline-flex gap-1">
              <UBadge v-if="t.loud" color="warning" variant="subtle" size="sm" label="Loud" />
              <UBadge v-if="t.outside" color="warning" variant="subtle" size="sm" label="Outside" />
            </span>
          </p>
          <div class="col-span-full min-w-0 wrap-anywhere @md/panel:col-span-1">
            <p class="text-sm text-muted">
              {{ t.help }}
            </p>
            <UCollapsible v-if="t.outputs?.length" class="mt-1">
              <UButton
                color="neutral" variant="ghost" size="xs" class="group -ms-2"
                :label="`Output functions (${t.outputs.length})`" :aria-label="`Output functions (${t.outputs.length}) · ${t.label}`"
                trailing-icon="i-lucide-chevron-down" :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180' }"
              />
              <template #content>
                <dl class="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <template v-for="o in t.outputs" :key="o.number">
                    <dt class="font-medium tabular-nums">
                      {{ o.label }}
                    </dt>
                    <dd class="text-muted">
                      {{ o.function || 'Function unknown' }}
                    </dd>
                  </template>
                </dl>
              </template>
            </UCollapsible>
          </div>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-play"
            class="col-start-2 row-start-1"
            label="Start"
            :aria-label="`Start ${t.label}`" :disabled="!available"
            @click="choose(t)"
          />
        </li>
      </ul>
    </UCard>

    <UCard v-if="soak">
      <template #header>
        <CardTitle icon="i-lucide-test-tube-diagonal">
          Soak test
        </CardTitle>
      </template>
      <div class="space-y-3 text-sm">
        <p class="text-muted">
          An engineer starts a soak test at a keypad (Engineer Utils → Soak Test Areas).
          During the test, zones with the On test attribute log activations as soak test failures without raising an alarm.
        </p>
        <UAlert v-if="soak.error" color="error" variant="subtle" icon="i-lucide-circle-x" :description="soak.error.error" />
        <template v-else>
          <p v-if="soak.days != null" class="font-medium">
            Soak test time · {{ soak.days }} {{ soak.days === 1 ? 'day' : 'days' }}
          </p>
          <ul v-if="soakAreas.length" class="space-y-2">
            <li v-for="a in soakAreas" :key="a.number" class="flex flex-wrap items-center justify-between gap-1.5 wrap-anywhere">
              {{ areaName(a.number) }}
              <UBadge variant="subtle" :color="a.failed ? 'error' : 'primary'" :label="a.failed ? 'Soak test failed' : 'On soak test'" />
            </li>
          </ul>
          <UEmpty v-if="!soak.zones?.length" icon="i-lucide-test-tube-diagonal" description="No zone has the On test attribute." variant="naked" size="sm" />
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
        <CardTitle icon="i-lucide-clipboard-list">
          Recent runs
        </CardTitle>
      </template>
      <UAccordion :items="runItems" type="multiple" :ui="{ trigger: 'text-sm py-2.5', body: 'pb-3' }">
        <template #default="{ item }">
          <span class="flex min-w-0 flex-1 flex-col gap-1 text-start wrap-anywhere">
            <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="font-medium text-highlighted">{{ item.run.label }}</span>
              <UBadge :color="resultOf(item.run).color" variant="subtle" size="sm" :label="resultOf(item.run).label" />
            </span>
            <span class="text-xs font-normal text-muted">
              {{ when(item.run.started) }}<template v-if="detail(item.run)"> · {{ detail(item.run) }}</template><template v-if="duration(item.run)"> · {{ duration(item.run) }}</template><template v-if="item.run.user"> · {{ item.run.user }}</template>
            </span>
          </span>
        </template>
        <template #body="{ item }">
          <p v-if="item.run.message" class="text-sm wrap-anywhere text-warning">
            {{ item.run.message }}
          </p>
          <p v-if="!item.run.screens?.length && !item.run.message" class="text-xs text-muted">
            Nothing more was recorded.
          </p>
          <UTable
            v-if="item.run.screens?.length" tabindex="0" role="region" :aria-label="`Keypad screens · ${item.run.label}`"
            :data="item.run.screens" :columns="screenColumns" class="mt-1"
            :ui="{ root: 'table-scroll focus-visible:-outline-offset-2', th: 'px-2 py-1.5 text-xs', td: 'px-2 py-1 font-mono text-xs' }"
          />
        </template>
      </UAccordion>
    </UCard>

    <UModal
      :open="choosing !== null"
      :title="choosing ? `Start the ${choosing.label.toLowerCase()}` : ''"
      :dismissible="!busy" :close="!busy"
      @after:leave="showRunning"
      @update:open="v => { if (!v) choosing = null }"
    >
      <template #body>
        <div v-if="choosing" class="space-y-3">
          <UAlert
            v-if="choosing.loud || choosing.outside || choosing.outputs"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :description="choosing.help"
            :ui="{ root: 'gap-2 p-3', icon: 'max-sm:hidden' }"
          />
          <UCheckboxGroup
            v-if="outputItems" v-model="outputs" :items="outputItems" legend="Outputs to switch on"
            variant="table" :disabled="busy" :ui="{ item: 'px-3 py-2', wrapper: 'min-w-0 wrap-anywhere', description: 'text-xs' }"
          />
          <UFormField label="Run for">
            <USelect v-model="seconds" :items="testDurations(choosing)" :disabled="busy" class="w-full" />
          </UFormField>
          <UCheckbox v-if="outsideNow" v-model="here" :disabled="busy" :label="choosing.key === 'strobe' ? 'I understand the strobe will be visible outside' : 'I understand the external bell will be audible outside'" />
          <UAlert
            v-if="!available && !busy" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
            :description="running ? 'A test is already running. Close this dialog to see it.' : 'Tests are unavailable. Check the panel status.'"
          />
          <UAlert
            v-else-if="startError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="startError"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" :disabled="busy" @click="choosing = null" />
          <UButton
            icon="i-lucide-play" label="Start"
            :loading="busy" :disabled="!canStart"
            @click="startTest"
          />
        </div>
      </template>
    </UModal>
  </PagePanel>
</template>
