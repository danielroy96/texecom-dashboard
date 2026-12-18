<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { DateRange } from 'reka-ui'
import type { Item, LogEntry, LogPage } from '~/utils/types'
import { parseDate } from '@internationalized/date'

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
const next = ref('') // cursor for older entries (archive only)
const total = ref<number | null>(null)
const archive = ref(false)
const readAt = ref<string | null>(null)
const userNames = ref<Record<number, string>>({})
const loading = ref(false)
const loadingOlder = ref(false)
const error = ref<string | null>(null)
const search = ref('')
// Panel dates (YYYY-MM-DD), inclusive. Only the archive can filter by date.
const from = ref('')
const to = ref('')
const PAGE = 200

// The date range as the date picker takes it; from and to stay plain YYYY-MM-DD for the service.
const range = computed<DateRange>({
  get: () => ({
    start: from.value
      ? parseDate(from.value)
      : undefined,
    end: to.value
      ? parseDate(to.value)
      : undefined,
  }),
  set: (r) => {
    from.value = r?.start?.toString() ?? ''
    to.value = r?.end?.toString() ?? ''
  },
})

const panelBusy = usePanelBusy(() => load())

function take(page: LogPage, append: boolean) {
  archive.value = page.archive
  readAt.value = page.read_at ?? null
  next.value = page.next ?? ''
  total.value = page.total ?? null
  const got = page.ordered
    ? page.entries
    : [...page.entries].sort((a, b) => b.panel_time.localeCompare(a.panel_time))
  entries.value = append
    ? [
        ...entries.value,
        ...got,
      ]
    : got
}

async function load(fresh = false) {
  loading.value = true
  try {
    const [page, users] = await Promise.all([
      log(current.value, {
        fresh,
        from: from.value,
        to: to.value,
        limit: PAGE,
      }),
      api<{ items: Item[] }>('config/users'),
    ])
    take(page, false)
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

async function loadOlder() {
  if (!next.value)
    return
  loadingOlder.value = true
  try {
    take(await log(current.value, {
      from: from.value,
      to: to.value,
      cursor: next.value,
      limit: PAGE,
    }), true)
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    loadingOlder.value = false
  }
}

onMounted(() => load())
watch(current, () => {
  entries.value = []
  void load()
})
watch([from, to], () => {
  if (archive.value)
    void load()
})

function panelDetail(e: LogEntry) {
  if (ZONE_EVENTS.has(e.code))
    return state.value?.zones[e.parameter]?.name ?? `Zone ${e.parameter}`
  if (USER_EVENTS.has(e.code) && e.parameter)
    return userNames.value[e.parameter] ?? state.value?.users[e.parameter] ?? `User ${e.parameter}`
  return logParameter(e.code, e.parameter)
}

/** Who or where: the zone or user the panel logged, or this app when the service sent the command. */
function detail(e: LogEntry) {
  const d = panelDetail(e)
  if (d || !e.from_app)
    return d
  return e.app_user
    ? `This app · ${e.app_user}`
    : 'This app'
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

/**
 * The event as the keypad words it: its name, then its group's word ("Remote Open/Close · Armed"),
 * unless the name already says it ("Exit Started", not "Exit Started · Started").
 */
function eventText(e: LogEntry) {
  if (!e.group_word)
    return e.name
  const inName = new Set(words(e.name))
  return words(e.group_word).some(w => inName.has(w))
    ? e.name
    : `${e.name} · ${e.group_word}`
}

const rows = computed(() => entries.value.map(e => ({
  ...e,
  event: eventText(e),
  detail: detail(e),
})))
function matches(r: { event: string, detail: string, panel_time: string }) {
  const q = search.value.trim().toLowerCase()
  return !q || `${r.event} ${r.detail} ${r.panel_time}`.toLowerCase().includes(q)
}
const filtered = computed(() => rows.value.filter(matches))

const columns: TableColumn<(typeof rows.value)[number]>[] = [
  {
    accessorKey: 'panel_time',
    header: 'When',
    cell: ({ row }) => formatTime(row.original.panel_time, { seconds: true }),
    meta: {
      class: { td: 'whitespace-nowrap tabular-nums text-muted' },
    },
  },
  { accessorKey: 'event', header: 'Event' },
  { accessorKey: 'detail', header: 'Who or where' },
  {
    id: 'kept',
    header: '',
    // The panel has overwritten it; the alarm service kept it.
    cell: ({ row }) => row.original.on_panel === false
      ? 'Archived'
      : '',
    meta: {
      class: { td: 'whitespace-nowrap text-xs text-muted' },
    },
  },
]

const exporting = ref(false)

/** The "From this app" column: blank when an older service doesn't say. */
function fromAppText(e: LogEntry) {
  if (!e.from_app) {
    return e.from_app === false
      ? 'no'
      : ''
  }
  return e.app_user
    ? `yes (${e.app_user})`
    : 'yes'
}

/** Everything in the date range (every page, with the archive) that matches the search. */
async function exportCsv() {
  exporting.value = true
  try {
    let all = entries.value
    if (archive.value && next.value) {
      all = []
      let cursor = ''
      do {
        const page = await log(current.value, {
          from: from.value,
          to: to.value,
          cursor,
          limit: 5000,
        })
        all.push(...page.entries)
        cursor = page.next ?? ''
      } while (cursor)
    }
    const lines = [
      [
        'When',
        'Event',
        'Who or where',
        'Code',
        'Group',
        'Parameter',
        'Still on the panel',
        'From this app',
      ].join(','),
    ]
    for (const r of all.map(e => ({
      ...e,
      event: eventText(e),
      detail: detail(e),
    })).filter(matches)) {
      lines.push([
        r.panel_time,
        r.event,
        r.detail,
        r.code,
        r.group,
        r.parameter,
        r.on_panel === false
          ? 'no'
          : r.on_panel ? 'yes' : '',
        fromAppText(r),
      ].map(csvCell).join(','))
    }
    const range = from.value || to.value
      ? `-${from.value || 'start'}-to-${to.value || 'now'}`
      : ''
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([`${lines.join('\n')}\n`], { type: 'text/csv' }))
    a.download = `alarm-${current.value}-log${range}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  catch (err) {
    error.value = `Couldn't export: ${(err as Error).message}`
  }
  finally {
    exporting.value = false
  }
}

const readAtText = computed(() => readAt.value
  ? formatTime(readAt.value)
  : null)
</script>

<template>
  <PagePanel id="log" title="Event logs" icon="i-lucide-scroll-text">
    <template #description>
      The panel's own records, in panel time<span v-if="archive">, kept by the alarm service after the panel overwrites them</span>.
    </template>
    <template #filters>
      <UInput v-model="search" icon="i-lucide-search" placeholder="Search the log" class="w-56" aria-label="Search the log" />
      <template v-if="archive">
        <UInputDate v-model="range" range locale="en-GB" class="w-64" aria-label="Dates" />
        <UButton v-if="from || to" color="neutral" variant="ghost" size="sm" icon="i-lucide-x" label="All dates" @click="from = ''; to = ''" />
      </template>
    </template>
    <template #actions>
      <UButton color="neutral" variant="outline" icon="i-lucide-download" label="Export" :loading="exporting" :disabled="!filtered.length" @click="exportCsv" />
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="load(true)" />
    </template>

    <UTabs
      v-model="current"
      :items="logs.map(l => ({ label: l.label, value: l.key }))"
      :content="false"
      variant="link"
    />
    <p class="text-sm text-muted">
      {{ ABOUT[current] ?? '' }}
      <template v-if="currentLog && archive">
        The panel holds the last {{ currentLog.capacity }}; the service keeps the rest<span v-if="total !== null"> ({{ total }} in all{{ from || to ? ' in these dates' : '' }})</span>.
        <span v-if="readAtText">Last read from the panel {{ readAtText }}.</span>
        <span v-else>Not read from the panel since the service started: new events still arrive as they happen.</span>
      </template>
      <span v-else-if="currentLog">It holds the last {{ currentLog.capacity }}.</span>
    </p>
    <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the log" :description="error" />
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <UTable
        :data="filtered"
        :columns="columns"
        :loading="loading && !entries.length"
        sticky
      >
        <template #empty>
          <UEmpty
            :icon="error ? 'i-lucide-circle-x' : 'i-lucide-scroll-text'"
            :title="loading ? 'Reading the panel…' : panelBusy.busy.value ? 'Waiting for the panel…' : error ? 'Nothing to show until the panel can be read' : search ? `No events match “${search}”` : 'No events'"
            variant="naked"
          />
        </template>
      </UTable>
      <div v-if="next" class="flex items-center justify-center gap-3 border-t border-default p-3">
        <span v-if="search" class="text-xs text-muted">The search covers the {{ entries.length }} loaded so far.</span>
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevrons-down" label="Load older" :loading="loadingOlder" @click="loadOlder" />
      </div>
    </UCard>
  </PagePanel>
</template>
