<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { DateRange } from 'reka-ui'
import type { LogEntry, LogPage } from '~/utils/types'
import { getLocalTimeZone, parseDate, today } from '@internationalized/date'

// The panel's own stored logs (system, mandatory, alarm), newest first, searchable.

const { log, state, schema, info } = usePanel()
const route = useRoute()
const router = useRouter()

const ABOUT: Record<string, string> = {
  system: 'Everything that happens: codes entered, arming, alarms, faults and setting changes.',
  mandatory: 'The events EN 50131 says must be kept: arming and disarming, alarms, tampers, mains failures, code and setting changes. Kept apart, so busy days don\'t push them out.',
  alarm: 'Alarm and tamper events only. The panel doesn\'t keep their order, so they\'re sorted by time. Events from before the clock was set after a power cut can show an earlier date.',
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
const config = useConfig()
// Rows, counts and the cursor belong to a single log and date range. The
// archive capability stays visible so a failed date filter can still be cleared.
const result = shallowRef<LogPage | null>(null)
const entries = computed(() => result.value?.entries ?? [])
const next = computed(() => result.value?.next ?? '')
const archive = ref(false)
const namesUnavailable = ref(false)
const actionError = ref<{ title: string, description: string } | null>(null)
const userNames = ref<Record<number, string>>({})
const loading = ref(false)
const loadingOlder = ref(false)
const error = ref<string | null>(null)
const search = ref('')
const searchTerm = computed(() => search.value.trim().toLowerCase())
const table = useTemplateRef('table')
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

async function readPage(options: { fresh?: boolean, cursor?: string, limit: number }) {
  const key = current.value
  const dates = { from: from.value, to: to.value }
  const page = await log(key, {
    ...dates,
    ...options,
  })
  return checkedLogPage(page, key, dates, options.cursor !== undefined)
}

async function load(fresh = false) {
  const request = ++epoch
  loadingOlder.value = false
  loading.value = true
  actionError.value = null
  error.value = null
  panelBusy.clear()

  // The archive can be available even while a keypad session prevents a UDL
  // read of the user list. Names enrich the log, but never gate access to it.
  void config.items('users').then((users) => {
    if (request !== epoch)
      return
    userNames.value = Object.fromEntries(users.filter(u => u.values.name).map(u => [
      u.number,
      String(u.values.name),
    ]))
    namesUnavailable.value = false
  }).catch(() => {
    if (request !== epoch)
      return
    namesUnavailable.value = true
    userNames.value = {}
  })
  try {
    const page = await readPage({ fresh, limit: PAGE })
    if (request !== epoch)
      return
    result.value = page
    archive.value = page.archive
  }
  catch (err) {
    if (request === epoch && !panelBusy.handle(err))
      error.value = (err as Error).message
  }
  finally {
    if (request === epoch)
      loading.value = false
  }
}

async function loadOlder() {
  const previous = result.value
  if (!previous || !next.value || loadingOlder.value || loading.value)
    return
  actionError.value = null
  const request = epoch
  loadingOlder.value = true
  const older: LogEntry[] = []
  let cursor = next.value
  try {
    do {
      const page = await readPage({
        cursor,
        limit: searchTerm.value ? 5000 : PAGE,
      })
      if (request !== epoch)
        return
      older.push(...page.entries)
      cursor = page.next ?? ''
    } while (searchTerm.value && cursor)
    result.value = {
      ...previous,
      entries: [
        ...previous.entries,
        ...older,
      ],
      next: cursor,
    }
  }
  catch (err) {
    if (request === epoch)
      actionError.value = { title: 'Couldn’t load older events', description: (err as Error).message }
  }
  finally {
    if (request === epoch)
      loadingOlder.value = false
  }
}

onMounted(() => load())
watch([current, search, from, to], () => table.value?.$el.scrollTo(0, 0))
watch([current, from, to], () => {
  result.value = null
  void load()
})
onBeforeUnmount(() => {
  epoch++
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
  const q = searchTerm.value
  return !q || `${r.event} ${r.detail} ${r.panel_time} ${formatTime(r.panel_time, { seconds: true })}`.toLowerCase().includes(q)
}
const filtered = computed(() => rows.value.filter(matches))
const emptyTitle = computed(() => {
  if (loading.value)
    return 'Reading the log…'
  if (searchTerm.value)
    return next.value ? 'Older events may still match' : 'No matching events'
  return from.value || to.value
    ? 'No events in this date range'
    : 'No events'
})

const resultCount = computed(() => logResultCount({
  loaded: entries.value.length,
  total: result.value?.total ?? null,
  more: !!next.value,
  matches: searchTerm.value ? filtered.value.length : undefined,
}))

const columns: TableColumn<(typeof rows.value)[number]>[] = [
  {
    accessorKey: 'panel_time',
    header: 'Panel time',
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
  if (!result.value || loading.value || exporting.value)
    return
  const query = search.value
  actionError.value = null
  exporting.value = true
  try {
    let all = entries.value
    if (archive.value && next.value) {
      all = []
      let cursor = ''
      do {
        const page = await readPage({
          cursor,
          limit: 5000,
        })
        if (request !== epoch)
          return
        if (query !== search.value)
          throw new Error('The search changed. Export again.')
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
    if (request === epoch)
      actionError.value = { title: 'Couldn’t export the log', description: (err as Error).message }
  }
  finally {
    exporting.value = false
  }
}

const readAtText = computed(() => result.value?.read_at
  ? formatTime(result.value.read_at)
  : null)
</script>

<template>
  <PagePanel id="log" fit-table title="Event logs" icon="i-lucide-scroll-text">
    <template #filters>
      <FilterInput v-model="search" label="Search the log" class="max-w-none basis-36 @min-[45rem]/panel:max-w-56" />
      <UFieldGroup v-if="archive" class="order-last w-full @min-[45rem]/panel:order-none @min-[45rem]/panel:w-72">
        <CalendarPopover label="Choose panel dates">
          <template #shortcuts="{ close }">
            <UButton label="Today" variant="soft" class="justify-center" @click="recentDays(1); close()" />
            <UButton label="Last 7 days" variant="soft" class="justify-center" @click="recentDays(7); close()" />
          </template>
          <template #default="{ close }">
            <UCalendar v-model="range" locale="en-GB" weekday-format="short" range @update:model-value="r => { if (r?.start && r.end) close() }" />
          </template>
        </CalendarPopover>
        <UInputDate
          v-model="range" range locale="en-GB" aria-label="Dates"
          class="min-w-0 flex-1 justify-center gap-0.25 px-1 text-sm tabular-nums"
          :ui="{ segment: 'whitespace-nowrap data-[segment=day]:w-[2.5ch] data-[segment=month]:w-[3ch] data-[segment=year]:w-[4.5ch]' }"
        />
        <UButton v-if="from || to" color="neutral" variant="outline" icon="i-lucide-x" aria-label="Clear date range" title="Clear date range" @click="from = ''; to = ''" />
      </UFieldGroup>
    </template>
    <template #actions>
      <PanelAction icon="i-lucide-download" label="Export" hint="Download matching events as CSV" :loading="exporting" :disabled="loading || (!next && !filtered.length)" @click="exportCsv" />
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Read the latest events from the panel" :loading="loading" @click="load(true)" />
    </template>

    <UTabs
      v-model="current"
      :ui="{ trigger: 'max-sm:px-2 max-sm:text-xs' }"
      :items="logs.map(l => ({ label: l.label, value: l.key }))"
      :content="false"
      variant="link"
    />
    <div class="flex items-center justify-between gap-2">
      <div class="min-w-0 space-y-0.5">
        <p role="status" class="text-sm font-medium tabular-nums text-highlighted">
          {{ loading ? 'Reading the log…' : result ? resultCount : currentLog?.label }}
        </p>
        <p v-if="result?.archive && !loading" class="text-xs text-muted">
          {{ readAtText ? `Last panel read ${readAtText}` : 'Waiting for the first panel read. New events still arrive.' }}
        </p>
        <p v-if="namesUnavailable && result" class="text-xs text-muted">
          Couldn’t read the user list. Some names may be missing.
        </p>
        <p v-if="current === 'alarm'" class="text-xs text-muted">
          Some dates may be earlier than expected after a power cut.
        </p>
      </div>
      <UPopover v-if="currentLog" :content="{ align: 'end' }">
        <UButton label="Log details" icon="i-lucide-info" size="sm" color="neutral" variant="ghost" class="-me-2 shrink-0 @max-sm/panel:px-1.5" aria-label="Log details" :ui="{ label: 'hidden @sm/panel:inline' }" />
        <template #content>
          <div class="max-w-[min(22rem,calc(100vw-2rem))] space-y-2 p-4 text-sm">
            <h2 class="font-semibold text-highlighted">
              {{ currentLog.label }}
            </h2>
            <p>{{ ABOUT[current] }}</p>
            <p>
              Times are shown as recorded by the panel. The panel holds the last {{ currentLog.capacity }} events.
              <template v-if="archive">
                The alarm service keeps older events, marked Archived.
              </template>
            </p>
          </div>
        </template>
      </UPopover>
    </div>
    <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
    <UAlert
      v-else-if="error" color="error" variant="subtle" icon="i-lucide-circle-x"
      :title="result ? 'Couldn’t refresh the log. Showing the last read.' : 'Couldn’t read the log'"
      :description="error" :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: () => load(true) }]"
    />
    <UAlert v-if="actionError" color="error" variant="subtle" icon="i-lucide-circle-x" v-bind="actionError" close @update:open="actionError = null" />
    <UCard v-if="result || loading" :ui="listTableCardUI">
      <UTable
        ref="table"
        tabindex="0" role="region" aria-label="Log entries"
        class="focus-visible:-outline-offset-2"
        :data="filtered"
        :columns="columns"
        :loading="loading && !entries.length"
        :ui="{
          base: 'w-full table-fixed',
          empty: 'py-3',
          th: 'px-2 sm:px-4 first:w-[36%] @lg/table:first:w-52',
          td: 'px-2 sm:px-4 whitespace-normal wrap-anywhere @max-xs/table:text-xs',
        }"
        sticky
      >
        <template #panel_time-cell="{ row: { original: entry } }">
          {{ formatTime(entry.panel_time, { seconds: true }) }}
          <span v-if="entry.on_panel === false" class="block text-xs text-muted">Archived</span>
        </template>
        <template #empty>
          <UEmpty
            :icon="searchTerm && !loading ? 'i-lucide-search-x' : 'i-lucide-scroll-text'"
            :title="emptyTitle"
            :description="next && searchTerm && !loading ? 'Export includes all matches in the date range.' : undefined"
            variant="naked"
          >
            <template v-if="!loading && (searchTerm || from || to)" #actions>
              <UButton v-if="searchTerm && next" icon="i-lucide-chevrons-down" label="Search older events" color="neutral" variant="outline" :loading="loadingOlder" @click="loadOlder" />
              <UButton v-else-if="searchTerm" size="sm" color="neutral" variant="outline" icon="i-lucide-eye" label="Show all events" @click="search = ''" />
              <UButton v-else size="sm" color="neutral" variant="outline" icon="i-lucide-eye" label="Show all dates" @click="from = ''; to = ''" />
            </template>
          </UEmpty>
        </template>
      </UTable>
    </UCard>
    <div v-if="next && filtered.length" class="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <span v-if="searchTerm" class="text-xs text-muted">Export includes all matches in the date range.</span>
      <UButton color="neutral" variant="outline" icon="i-lucide-chevrons-down" :label="searchTerm ? 'Search older events' : 'Load older'" :disabled="loading" :loading="loadingOlder" @click="loadOlder" />
    </div>
  </PagePanel>
</template>
