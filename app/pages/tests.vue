<script setup lang="ts">
import type { SystemTest, TestRun, Tests } from '~/utils/types'
import { ApiError } from '~/composables/useApi'

// The panel's own tests (alarm roadmap 16): bell, strobe, speaker and the panel's walk test,
// run by the alarm service from the user menu at the panel's virtual keypad with a user's code
// (one with System Tests). The keypad's screen is shown live as it goes. A test stops when you
// stop it, when its time is up, or if an area is set. Soak test is shown read-only: which zones
// go on test, for how long, and any failures; it's started at a keypad (Engineer Utils).

const { api } = useApi()
const { info } = usePanel()
const { screen, connected } = useDisplay(ref('app'))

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
const here = ref(false)
const busy = ref(false)
const startError = ref<string | null>(null)
const failedRun = ref<TestRun | null>(null)
const lockedUntil = ref(0)
const now = ref(Date.now())
const clock = setInterval(() => (now.value = Date.now()), 1000)
onBeforeUnmount(() => clearInterval(clock))
const lockedLeft = computed(() => Math.max(0, Math.ceil((lockedUntil.value - now.value) / 1000)))

function choose(t: SystemTest) {
  choosing.value = t
  code.value = ''
  seconds.value = t.default_seconds
  here.value = false
  startError.value = null
  failedRun.value = null
}

function pad(n?: number) {
  return String(n ?? 0).padStart(2, '0')
}

function explain(err: unknown): string {
  const e = err instanceof ApiError
    ? err
    : null
  switch (e?.data.code) {
    case 'wrong_code': return 'That code can\'t run tests (the user needs System Tests in their config).'
    case 'locked_out':
      lockedUntil.value = Date.now() + 1000 * Number(e.data.retry_after ?? 90)
      return 'Too many wrong codes. Wait, then try again, or use a keypad.'
    case 'quiet_hours': return `Not between ${pad(data.value?.quiet_hours.from)}:00 and ${pad(data.value?.quiet_hours.to)}:00: it's loud.`
    case 'running': return 'A test is already running. Stop it first.'
    case 'not_unset': return 'Tests only run while every area is unset.'
    case 'not_started':
      failedRun.value = (e.data.run as TestRun) ?? null
      return 'The keypad didn\'t show what was expected, so the test wasn\'t started and the keypad was taken back to its idle screen. Its screens are below.'
    case 'udl_busy': return 'The panel isn\'t letting us read its settings just now (someone used a keypad). Try again in a minute.'
  }
  return (err as Error).message
}

async function startTest() {
  const t = choosing.value
  if (!t || !/^\d{4,6}$/.test(code.value))
    return
  busy.value = true
  startError.value = null
  failedRun.value = null
  try {
    await api(`tests/${t.key}/start`, {
      method: 'POST',
      body: { code: code.value, seconds: seconds.value },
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
        title: 'Check the keypad',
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
  if (r.user)
    parts.push(`with ${r.user}'s code`)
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
  stop_failed: { label: 'Check the keypad', color: 'error' },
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
    <p class="text-sm text-muted">
      The panel's own tests, as in the keypad's user menu (System Tests and Walk Test). The alarm service types a user's code on the panel's keypad and steps through the menu, checking the screen before each key. Each test stops when you stop it, when its time is up, or if an area is set.
    </p>

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't load the tests" :description="error" />
    <UAlert
      v-else-if="data && !enabled"
      color="neutral"
      variant="subtle"
      icon="i-lucide-lock"
      title="Tests from the app are turned off"
      description="Turn on gateway.tests in the lab repo's stacks/texecom/config.yml to run them from here. Until then, use a keypad: code, Menu, Yes, then 4 (System Tests) or 5 (Walk Test)."
    />

    <UCard>
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-semibold text-highlighted">
            Keypad
          </h2>
          <span class="text-xs text-muted">{{ connected ? 'Live' : 'Connecting…' }}</span>
        </div>
      </template>
      <div class="mx-auto max-w-sm">
        <KeypadLcd :raw="screen?.raw" :lines="screen?.lines" :dim="!connected" />
      </div>
    </UCard>

    <UCard v-if="running" :ui="{ root: 'ring-2 ring-warning' }">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold text-highlighted">
              {{ running.label }} running
            </h2>
            <p class="text-sm text-muted">
              {{ startedText }} Stops by itself in {{ remaining }}.
            </p>
          </div>
          <UButton color="error" size="lg" icon="i-lucide-square" label="Stop" :loading="stopping" @click="stopTest" />
        </div>
      </template>
      <ol class="space-y-1 font-mono text-xs">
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
          </div>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-play"
            label="Start"
            :disabled="!enabled || !!running || (t.loud && data.quiet_now)"
            @click="choose(t)"
          />
        </li>
      </ul>
      <p v-if="data.quiet_now" class="mt-3 text-xs text-muted">
        Loud tests are off between {{ pad(data.quiet_hours.from) }}:00 and {{ pad(data.quiet_hours.to) }}:00.
      </p>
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
              <span class="text-muted">{{ when(r.started) }}<template v-if="duration(r)"> · {{ duration(r) }}</template><template v-if="r.user"> · {{ r.user }}</template></span>
            </summary>
            <p v-if="r.message" class="mt-1 text-sm text-warning">
              {{ r.message }}
            </p>
            <ol class="mt-2 space-y-1 font-mono text-xs">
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
            v-if="choosing.outside"
            color="warning"
            variant="subtle"
            icon="i-lucide-megaphone"
            :description="choosing.help"
          />
          <UFormField label="Run for">
            <USelect v-model="seconds" :items="durations(choosing)" class="w-full" />
          </UFormField>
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
          <UCheckbox v-if="choosing.outside" v-model="here" label="I'm at home, and it's a sensible time to make this noise." />
          <UAlert
            v-if="startError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="lockedLeft > 0 ? `${startError} (${lockedLeft} s)` : startError"
          />
          <ol v-if="failedRun?.screens.length" class="space-y-1 font-mono text-xs">
            <li v-for="(s, j) in failedRun.screens" :key="j" class="flex gap-3">
              <span class="w-20 shrink-0 text-muted">{{ s.step }}</span>
              <span class="whitespace-pre">{{ s.lines[0] }} / {{ s.lines[1] }}</span>
            </li>
          </ol>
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
            :disabled="code.length < 4 || lockedLeft > 0 || (choosing?.outside && !here)"
            @click="startTest"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
