<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Item, LogEntry } from '~/utils/types'

// The panel's own stored event log (the last 500 events), newest first, searchable.

const { log, state } = usePanel()
const { api } = useApi()
const entries = ref<LogEntry[]>([])
const userNames = ref<Record<number, string>>({})
const loading = ref(false)
const error = ref<string | null>(null)
const search = ref('')

async function load(fresh = false) {
  loading.value = true
  try {
    const [log_, users] = await Promise.all([
      log(fresh),
      api<{ items: Item[] }>('config/users'),
    ])
    entries.value = log_
    // Names from the panel's user table: the live state only knows users seen since startup.
    userNames.value = Object.fromEntries(users.items.filter(u => u.values.name).map(u => [
      u.number,
      String(u.values.name),
    ]))
    error.value = null
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}
onMounted(() => load())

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
  a.download = 'alarm-log.csv'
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
          Event log
        </h1>
        <p class="mt-1 text-sm text-muted">
          The panel's own record of the last 500 events, in panel time.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <UInput v-model="search" icon="i-lucide-search" placeholder="Front door" class="w-48" />
        <UButton color="neutral" variant="outline" icon="i-lucide-download" label="Export" :disabled="!filtered.length" @click="exportCsv" />
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="load(true)" />
      </div>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the log" :description="error" />
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <UTable :data="filtered" :columns="columns" :loading="loading && !entries.length" :empty="loading ? 'Reading the panel…' : 'No events.'" />
    </UCard>
  </div>
</template>
