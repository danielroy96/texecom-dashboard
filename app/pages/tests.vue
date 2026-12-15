<script setup lang="ts">
import type { SystemTest, TestRun, Tests } from '~/utils/types'
import { ApiError } from '~/utils/errors'

// The panel's own tests (alarm roadmap 16), with a user's code (one with System Tests). The bell,
// strobe, speaker, panel outputs and digi outputs tests use the panel's own test command, which
// sets what the keypad's System Tests sets, so no key is pressed; the walk test still goes through
// the user menu at the panel's virtual keypad, shown live as it goes. A test stops when you stop
// it, when its time is up, or if an area is set. Soak test is shown read-only: which zones go on
// test, for how long, and any failures; it's started at a keypad (Engineer Utils).

const { api } = useApi()
const { info } = usePanel()

const data = ref<Tests | null>(null)
const error = ref<string | null>(null)

async function load() {
  try {
    data.value = await api<Tests>('tests')
    error.value = null
  }
  catch (err) {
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

const choosing = ref<SystemTest | null>(null)
const code = ref('')
const seconds = ref(30)
const volume = ref(6)
const outputs = ref<number[]>([])
const here = ref(false)
const busy = ref(false)
const startError = ref<string | null>(null)
const failedRun = ref<TestRun | null>(null)
const lockout = useCodeLockout()
const now = useNow()

function choose(t: SystemTest) {
  choosing.value = t
  code.value = ''
  seconds.value = t.default_seconds
  volume.value = t.default_volume ?? 8
  outputs.value = []
  here.value = false
  startError.value = null
  failedRun.value = null
}

function explain(err: unknown): string {
  lockout.note(err)
  if (errorCode(err) === 'not_started' && err instanceof ApiError)
    failedRun.value = (err.data.run as TestRun) ?? null
  return explainError(err, {
    wrong_code: 'That code can\'t run tests (the user needs System Tests in their config).',
    not_unset: 'Tests only run while every area is unset.',
    not_started: choosing.value?.methods[0] === 'panel'
      ? 'The panel didn\'t show the test running, so it was stopped again.'
      : 'The keypad didn\'t show what was expected, so the test wasn\'t started and the keypad was taken back to its idle screen. Its screens are below.',
  })
}

async function startTest() {
  const t = choosing.value
  if (!t || !/^\d{4,6}$/.test(code.value) || (t.outputs && !outputs.value.length))
    return
  busy.value = true
  startError.value = null
  failedRun.value = null
  try {
    await api(`tests/${t.key}/start`, {
      method: 'POST',
      body: {
        code: code.value,
        seconds: seconds.value,
        volume: t.volume
          ? volume.value
          : undefined,
        outputs: t.outputs
          ? [...outputs.value].sort((a, b) => a - b)
          : undefined,
      },
    })
    choosing.value = null
    await load()
    clearTimeout(timer)
    timer = setTimeout(poll, 2000)
  }
  catch (err) {
    startError.value = explain(err)
  }
  finally {
    code.value = ''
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
    if (!res.ok) {
      toast.add({
        color: 'error',
        icon: 'i-lucide-triangle-alert',
        title: res.run.method === 'panel'
          ? 'Check the panel'
          : 'Check the keypad',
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
  const parts = [`Started ${when(r.started)}`]
  if (r.method === 'panel')
    parts.push('with the panel\'s test command')
  if (r.user) {
    parts.push(`${r.method === 'panel'
      ? 'and'
      : 'with'} ${r.user}'s code`)
  }
  return `${parts.join(' ')}${r.by
    ? `, by ${r.by}`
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
  area_set: { label: 'Stopped: an area was set', color: 'warning' },
  not_started: { label: 'Didn\'t start', color: 'warning' },
  stop_failed: { label: 'Didn\'t stop', color: 'error' },
  interrupted: { label: 'Stopped after a restart', color: 'warning' },
}
const resultOf = (r: TestRun) => RESULTS[r.result ?? ''] ?? { label: r.result ?? '', color: 'neutral' as const }
function when(iso?: string) {
  return iso
    ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' })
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
// What a run did: its volume or outputs.
function detail(r: TestRun) {
  if (r.outputs?.length) {
    return `${r.outputs.length === 1
      ? 'Output'
      : 'Outputs'} ${r.outputs.join(', ')}`
  }
  return r.volume
    ? `Volume ${r.volume}`
    : ''
}

function toggleOutput(n: number, on: boolean | 'indeterminate') {
  outputs.value = on === true
    ? [
        ...new Set([...outputs.value, n]),
      ]
    : outputs.value.filter(o => o !== n)
}

// Panel output 1 drives the bell: choosing it is like the bell test.
const outsideNow = computed(() => !!choosing.value?.outside
  && (choosing.value.key !== 'panel_outputs' || outputs.value.includes(1)))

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
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-4">
    <PageHeader
      title="System tests"
      icon="i-lucide-bell-ring"
      description="The panel's own tests, as in the keypad's user menu (System Tests and Walk Test), with a user's code. The alarm service starts and stops them with the panel's own test command; the walk test it steps through on the panel's keypad, checking the screen before each key. Each test stops when you stop it, when its time is up, or if an area is set."
    />

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't load the tests" :description="error" />
    <UAlert
      v-else-if="data && !enabled"
      color="neutral"
      variant="subtle"
      icon="i-lucide-lock"
      title="Tests from the app are turned off"
      description="Running tests from this app is turned off in the alarm service's settings. Until it's on, use a keypad: code, Menu, Yes, then 4 (System Tests) or 5 (Walk Test)."
    />

    <KeypadCard />

    <UCard v-if="running" :ui="{ root: 'ring-2 ring-warning' }">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold text-highlighted">
              {{ running.label }} running
            </h2>
            <p class="text-sm text-muted">
              <template v-if="detail(running)">
                {{ detail(running) }}.
              </template>
              {{ startedText }} Stops by itself in {{ remaining }}.
            </p>
          </div>
          <UButton color="error" size="lg" icon="i-lucide-square" label="Stop" :loading="stopping" @click="stopTest" />
        </div>
      </template>
      <ol v-if="running.screens.length" class="space-y-1 font-mono text-xs">
        <li v-for="(s, i) in running.screens" :key="i" class="flex gap-3">
          <span class="w-20 shrink-0 text-muted">{{ s.step }}</span>
          <span class="whitespace-pre">{{ s.lines[0] }} / {{ s.lines[1] }}</span>
        </li>
      </ol>
    </UCard>

    <UCard v-if="data">
      <template #header>
        <h2 class="font-semibold text-highlighted">
          Tests
        </h2>
      </template>
      <ul class="divide-y divide-default">
        <li v-for="t in data.tests" :key="t.key" class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div class="min-w-0 flex-1">
            <p class="flex items-center gap-2 font-medium text-highlighted">
              {{ t.label }}
              <UBadge v-if="t.loud" color="warning" variant="subtle" size="sm" label="Loud" />
              <UBadge v-if="t.outside" color="warning" variant="subtle" size="sm" label="Outside" />
            </p>
            <p class="text-sm text-muted">
              {{ t.help }}
            </p>
            <ul v-if="t.outputs" class="mt-1 text-xs text-muted">
              <li v-for="o in t.outputs" :key="o.number">
                {{ o.number }}: {{ o.function || 'not known' }}
              </li>
            </ul>
            <p v-if="!t.methods.includes('panel')" class="mt-1 text-xs text-muted">
              Runs through the keypad's menu.
            </p>
          </div>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-play"
            label="Start"
            :disabled="!enabled || !!running"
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
          <p v-if="!soak.zones?.length">
            No zone has the On test attribute.
          </p>
          <ul v-else class="space-y-1">
            <li v-for="z in soak.zones" :key="z.number" class="flex items-center gap-2">
              <span class="w-8 text-muted tabular-nums">{{ z.number }}</span>
              <span class="text-highlighted">{{ z.name || `Zone ${z.number}` }}</span>
              <UBadge v-if="z.failed" color="error" variant="subtle" size="sm" label="Failed" />
            </li>
          </ul>
          <ul v-if="soakAreas.length" class="space-y-1">
            <li v-for="a in soakAreas" :key="a.area">
              Area {{ a.area }}: {{ a.test_fail ? 'a zone has failed its soak test' : 'zones on soak test' }}
            </li>
          </ul>
          <div v-if="soak.events?.length">
            <p class="font-medium text-highlighted">
              Recent soak and walk tests
            </p>
            <ul class="mt-1 space-y-0.5 text-muted">
              <li v-for="e in soak.events" :key="e.id ?? `${e.panel_time}-${e.code}`">
                {{ e.panel_time }} · {{ e.name }}{{ e.code === 71 ? ` · zone ${e.parameter}` : '' }}
              </li>
            </ul>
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
      <ul class="divide-y divide-default">
        <li v-for="(r, i) in data.runs" :key="i" class="py-2 first:pt-0 last:pb-0">
          <details>
            <summary class="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
              <span class="font-medium text-highlighted">{{ r.label }}</span>
              <UBadge :color="resultOf(r).color" variant="subtle" size="sm" :label="resultOf(r).label" />
              <span class="text-muted">{{ when(r.started) }}<template v-if="detail(r)"> · {{ detail(r) }}</template><template v-if="duration(r)"> · {{ duration(r) }}</template><template v-if="r.user"> · {{ r.user }}</template></span>
            </summary>
            <p v-if="r.message" class="mt-1 text-sm text-warning">
              {{ r.message }}
            </p>
            <ol v-if="r.screens.length" class="mt-2 space-y-1 font-mono text-xs">
              <li v-for="(s, j) in r.screens" :key="j" class="flex gap-3">
                <span class="w-20 shrink-0 text-muted">{{ s.step }}</span>
                <span class="whitespace-pre">{{ s.lines[0] }} / {{ s.lines[1] }}</span>
              </li>
            </ol>
          </details>
        </li>
      </ul>
    </UCard>

    <UModal
      :open="choosing !== null"
      :title="choosing ? `Start the ${choosing.label.toLowerCase()}` : ''"
      description="Enter a user's code with System Tests, as at a keypad."
      @update:open="v => { if (!v) choosing = null }"
    >
      <template #body>
        <form v-if="choosing" class="space-y-3" @submit.prevent="startTest">
          <UAlert
            v-if="choosing.outside || choosing.outputs"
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
          <UFormField v-if="choosing.volume" :label="`Volume: ${volume}`" :hint="choosing.default_volume ? `The panel's advisory volume is ${choosing.default_volume}` : undefined">
            <USlider v-model="volume" :min="1" :max="8" :step="1" />
          </UFormField>
          <UFormField label="Run for">
            <USelect v-model="seconds" :items="durations(choosing)" class="w-full" />
          </UFormField>
          <CodeInput v-model="code" autofocus />
          <UCheckbox v-if="outsideNow" v-model="here" label="I know this is heard outside, by the neighbours too." />
          <UAlert
            v-if="startError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="startError"
          />
          <ol v-if="failedRun?.screens.length" class="space-y-1 font-mono text-xs">
            <li v-for="(s, j) in failedRun.screens" :key="j" class="flex gap-3">
              <span class="w-20 shrink-0 text-muted">{{ s.step }}</span>
              <span class="whitespace-pre">{{ s.lines[0] }} / {{ s.lines[1] }}</span>
            </li>
          </ol>
          <p v-if="choosing.volume" class="text-xs text-muted">
            The panel's advisory tones go back to their own volume when the test stops.
          </p>
          <p class="text-xs text-muted">
            The alarm service checks the code against the panel's users and never sends it anywhere else. Three wrong codes lock this out for a while.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="choosing = null" />
          <UButton
            color="primary"
            icon="i-lucide-play"
            label="Start"
            :loading="busy"
            :disabled="code.length < 4 || lockout.left.value > 0 || (outsideNow && !here) || (!!choosing?.outputs && !outputs.length)"
            @click="startTest"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
