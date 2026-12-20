<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { DateRange } from 'reka-ui'
import type { Item, LogEntry, LogPage } from '~/utils/types'
import { getLocalTimeZone, parseDate, today } from '@internationalized/date'

// The panel's own stored logs (system, mandatory, alarm), newest first, searchable.

const { log, state, schema, info } = usePanel()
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
let epoch = 0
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

function recentDays(days: number) {
  const end = today(info.value?.time_zone || getLocalTimeZone())
  range.value = {
    start: end.subtract({ days: days - 1 }),
    end,
  }
}

const panelBusy = usePanelBusy(() => load())

function take(page: LogPage) {
  archive.value = page.archive
  readAt.value = page.read_at ?? null
  next.value = page.next ?? ''
  total.value = page.total ?? null
  entries.value = page.ordered
    ? page.entries
    : [...page.entries].sort((a, b) => b.panel_time.localeCompare(a.panel_time))
}

async function load(fresh = false) {
  const request = ++epoch
  loadingOlder.value = false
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
    if (request !== epoch)
      return
    take(page)
    // Names from the panel's user table: the live state only knows users seen since startup.
    userNames.value = Object.fromEntries(users.items.filter(u => u.values.name).map(u => [
      u.number,
      String(u.values.name),
    ]))
    error.value = null
    panelBusy.clear()
  }
  catch (err) {
    if (request !== epoch)
      return
    if (panelBusy.handle(err))
      error.value = null
    else
      error.value = (err as Error).message
  }
  finally {
    if (request === epoch)
      loading.value = false
  }
}

async function loadOlder() {
  if (!next.value || loadingOlder.value || loading.value)
    return
  const request = epoch
  loadingOlder.value = true
  const older: LogEntry[] = []
  let cursor = next.value
  try {
    do {
      const page = await log(current.value, {
        from: from.value,
        to: to.value,
        cursor,
        limit: search.value ? 5000 : PAGE,
      })
      if (request !== epoch)
        return
      older.push(...page.entries)
      cursor = page.next ?? ''
    } while (search.value && cursor)
    entries.value = [
      ...entries.value,
      ...older,
    ]
    next.value = cursor
    error.value = null
  }
  catch (err) {
    if (request === epoch)
      error.value = (err as Error).message
  }
  finally {
    if (request === epoch)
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
  return !q || `${r.event} ${r.detail} ${r.panel_time} ${formatTime(r.panel_time, { seconds: true })}`.toLowerCase().includes(q)
}
const filtered = computed(() => rows.value.filter(matches))

const columns: TableColumn<(typeof rows.value)[number]>[] = [
  {
    accessorKey: 'panel_time',
    header: 'When',
    meta: {
      class: { td: 'tabular-nums text-muted' },
    },
  },
  { accessorKey: 'event', header: 'Event' },
  { accessorKey: 'detail', header: 'Who or where' },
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
  const request = epoch
  const query = search.value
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
        if (request !== epoch || query !== search.value)
          throw new Error('The filters changed. Export again.')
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
      <UInput v-model="search" icon="i-lucide-search" placeholder="Search the log" class="min-w-0 flex-[1_1_9rem] @min-[48rem]/panel:max-w-56" aria-label="Search the log" />
      <UFieldGroup v-if="archive" class="order-last w-full @min-[48rem]/panel:order-none @min-[48rem]/panel:w-72">
        <UPopover>
          <UButton icon="i-lucide-calendar" color="neutral" variant="outline" aria-label="Choose panel dates" />
          <template #content>
            <div class="p-3">
              <div class="flex gap-2">
                <UButton label="Today" variant="soft" @click="recentDays(1)" />
                <UButton label="Last 7 days" variant="soft" @click="recentDays(7)" />
              </div>
              <UCalendar v-model="range" range />
            </div>
          </template>
        </UPopover>
        <UInputDate
          v-model="range" range locale="en-GB" aria-label="Dates"
          class="min-w-0 flex-1 justify-center gap-0.25 px-1 text-sm tabular-nums"
          :ui="{ segment: 'whitespace-nowrap data-[segment=day]:w-[2.5ch] data-[segment=month]:w-[3ch] data-[segment=year]:w-[4.5ch]' }"
        />
        <UButton v-if="from || to" color="neutral" variant="outline" icon="i-lucide-x" aria-label="Clear date range" title="Clear date range" @click="from = ''; to = ''" />
      </UFieldGroup>
    </template>
    <template #actions>
      <UButton color="neutral" variant="outline" icon="i-lucide-download" label="Export" aria-label="Export" :ui="{ label: 'hidden @md/panel:inline' }" :loading="exporting" :disabled="loading || (!next && !filtered.length)" @click="exportCsv" />
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" aria-label="Read again" :ui="{ label: 'hidden @md/panel:inline' }" :loading="loading" @click="load(true)" />
    </template>

    <UTabs
      v-model="current"
      :ui="{ trigger: 'max-sm:px-2 max-sm:text-xs' }"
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
        :ui="{ th: 'px-2 sm:px-4', td: 'px-2 sm:px-4 whitespace-normal' }"
        sticky
      >
        <template #panel_time-cell="{ row: { original: entry } }">
          {{ formatTime(entry.panel_time, { seconds: true }) }}
          <span v-if="entry.on_panel === false" class="block text-xs text-muted">Archived</span>
        </template>
        <template #empty>
          <UEmpty
            :icon="error ? 'i-lucide-circle-x' : 'i-lucide-scroll-text'"
            :title="loading ? 'Reading the panel…' : panelBusy.busy.value ? 'Waiting for the panel…' : error ? 'Nothing to show until the panel can be read' : search ? next ? `No matches in ${entries.length} loaded events` : `No events match “${search}”` : 'No events'"
            variant="naked"
          />
        </template>
      </UTable>
      <div v-if="next" class="flex flex-wrap items-center justify-center gap-3 border-t border-default p-3">
        <span v-if="search" class="text-xs text-muted">Showing matches in {{ entries.length }} loaded events. Export covers all matching dates.</span>
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevrons-down" :label="search ? 'Search older events' : 'Load older'" :disabled="loading" :loading="loadingOlder" @click="loadOlder" />
      </div>
    </UCard>
  </PagePanel>
</template>
