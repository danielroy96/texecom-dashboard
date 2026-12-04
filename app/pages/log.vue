<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Item, LogEntry } from '~/utils/types'

// The panel's own stored logs (system, mandatory, alarm), newest first, searchable.

const { log, state, schema } = usePanel()
const route = useRoute()
const router = useRouter()

const ABOUT: Record<string, string> = {
  system: 'Everything that happens: codes entered, arming, alarms, faults and setting changes.',
  mandatory: 'The events EN 50131 says must be kept: arming and disarming, alarms, tampers, mains failures, code and setting changes. Kept apart, so busy days don\'t push them out.',
  alarm: 'Alarm and tamper events only. The panel doesn\'t keep their order, so they\'re sorted by time; events from before the clock was set after a power cut can show an earlier date.',
}
const logs = computed(() => schema.value?.logs ?? [
  { key: 'system', label: 'System log', capacity: 500 },
])
const current = computed({
  get: () => String(route.query.log ?? logs.value[0]?.key ?? 'system'),
  set: (key: string) => void router.replace({
    query: { log: key },
  }),
})
const currentLog = computed(() => logs.value.find(l => l.key === current.value))
const { api } = useApi()
const entries = ref<LogEntry[]>([])
const userNames = ref<Record<number, string>>({})
const loading = ref(false)
const error = ref<string | null>(null)
const search = ref('')

const panelBusy = usePanelBusy(() => load())

async function load(fresh = false) {
  loading.value = true
  try {
    const [log_, users] = await Promise.all([
      log(current.value, fresh),
      api<{ items: Item[] }>('config/users'),
    ])
    entries.value = log_.ordered
      ? log_.entries
      : [...log_.entries].sort((a, b) => b.panel_time.localeCompare(a.panel_time))
    // Names from the panel's user table: the live state only knows users seen since startup.
    userNames.value = Object.fromEntries(users.items.filter(u => u.values.name).map(u => [
      u.number,
      String(u.values.name),
    ]))
    error.value = null
    panelBusy.clear()
  }
  catch (err) {
    if (panelBusy.handle(err))
      error.value = null
    else
      error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}
onMounted(() => load())
watch(current, () => {
  entries.value = []
  void load()
})

// Which log events name a zone or a user in their parameter.
const ZONE_EVENTS = new Set([
  ...Array.from({ length: 21 }, (_, i) => i + 1),
  67,
  68,
  97,
  99,
  104,
  105,
])
const USER_EVENTS = new Set([
  31,
  37,
  38,
  41,
  42,
  77,
  78,
  79,
  80,
  83,
  84,
])

function detail(e: LogEntry) {
  if (ZONE_EVENTS.has(e.code))
    return state.value?.zones[e.parameter]?.name ?? `Zone ${e.parameter}`
  if (USER_EVENTS.has(e.code) && e.parameter)
    return userNames.value[e.parameter] ?? state.value?.users[e.parameter] ?? `User ${e.parameter}`
  return ''
}

const rows = computed(() => entries.value.map(e => ({
  ...e,
  detail: detail(e),
})))
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q
    ? rows.value.filter(r => `${r.name} ${r.detail} ${r.panel_time}`.toLowerCase().includes(q))
    : rows.value
})

const columns: TableColumn<(typeof rows.value)[number]>[] = [
  {
    accessorKey: 'panel_time',
    header: 'When',
    meta: {
      class: { td: 'whitespace-nowrap tabular-nums text-muted' },
    },
  },
  { accessorKey: 'name', header: 'Event' },
  { accessorKey: 'detail', header: 'Who or where' },
]

function exportCsv() {
  const lines = [
    [
      'When',
      'Event',
      'Who or where',
      'Code',
      'Group',
      'Parameter',
    ].join(','),
  ]
  for (const r of filtered.value) {
    lines.push([
      r.panel_time,
      r.name,
      r.detail,
      r.code,
      r.group,
      r.parameter,
    ].map(v => `"${String(v).replaceAll('"', '""')}"`).join(','))
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([`${lines.join('\n')}\n`], { type: 'text/csv' }))
  a.download = `alarm-${current.value}-log.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="flex items-center gap-2 text-xl font-semibold text-highlighted">
          <UIcon name="i-lucide-scroll-text" class="size-5" />
          Event logs
        </h1>
        <p class="mt-1 text-sm text-muted">
          The panel's own records, in panel time.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <UInput v-model="search" icon="i-lucide-search" placeholder="Front door" class="w-48" />
        <UButton color="neutral" variant="outline" icon="i-lucide-download" label="Export" :disabled="!filtered.length" @click="exportCsv" />
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="load(true)" />
      </div>
    </div>
    <UTabs
      v-model="current"
      :items="logs.map(l => ({ label: l.label, value: l.key }))"
      :content="false"
      variant="link"
    />
    <p class="text-sm text-muted">
      {{ ABOUT[current] ?? '' }}
      <span v-if="currentLog">It holds the last {{ currentLog.capacity }}.</span>
    </p>
    <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the log" :description="error" />
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <UTable
        :data="filtered"
        :columns="columns"
        :loading="loading && !entries.length"
        :empty="loading ? 'Reading the panel…' : panelBusy.busy.value ? 'Waiting for the panel…' : error ? 'Nothing to show until the panel can be read.' : 'No events.'"
      />
    </UCard>
  </div>
</template>
