<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { Bounds } from '~/utils/dayTimeline'
import type { LogEntry } from '~/utils/types'
import { getLocalTimeZone, parseDate, today } from '@internationalized/date'
import { useElementSize } from '@vueuse/core'

// A day at a glance: when each area was armed, over when each zone was active, with alarms and
// faults marked. Arming and alarms come from the panel's log, which the alarm service keeps; the
// zones come from Home Assistant, because the panel doesn't log them.

const { state, info } = usePanel()
const route = useRoute()
const router = useRouter()
const now = useNow()

const zone = computed(() => info.value?.time_zone || getLocalTimeZone())
const minute = computed(() => Math.floor(now.value / 60_000) * 60_000) // often enough to draw by
const todayIs = computed(() => {
  void minute.value
  return today(zone.value).toString()
})
const day = computed(() => {
  const asked = String(route.query.day ?? '')
  try {
    return parseDate(asked).toString() > todayIs.value
      ? todayIs.value
      : parseDate(asked).toString()
  }
  catch {
    return todayIs.value
  }
})
const isToday = computed(() => day.value === todayIs.value)
function go(to: string) {
  void router.replace({
    query: to === todayIs.value
      ? {}
      : { day: to },
  })
}
const move = (days: number) => go(parseDate(day.value).add({ days }).toString())
const picked = computed({
  get: () => parseDate(day.value) as DateValue,
  set: (d: DateValue | undefined) => d && go(d.toString()),
})
function dayTitle(length: 'long' | 'short') {
  const date = new Intl.DateTimeFormat('en-GB', {
    weekday: isToday.value && length === 'short'
      ? undefined
      : length,
    day: 'numeric',
    month: length,
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parseDate(day.value).toDate('UTC'))
  return isToday.value
    ? `Today · ${date}`
    : date
}
const title = computed(() => dayTitle('long'))
const shortTitle = computed(() => dayTitle('short'))

const bounds = computed(() => dayBounds(day.value, zone.value))
const marks = computed(() => hourMarks(day.value, zone.value))
const { loading, logError, zoneError, zoneNote, panel, recorder, areas, events, rows, until, refresh } = useDayTimeline(day, zone, bounds)
const showZones = computed(() => rows.value.some(r => r.known))
const panelEnd = computed(() => Math.min(panel.value?.read ?? until.value, until.value))
const zoneEnd = computed(() => showZones.value && recorder.value
  ? recorder.value.end
  : panelEnd.value)
const last = computed(() => lastReading(panelEnd.value, zoneEnd.value))

// Don't keep polling a tab in the background. Catch up as soon as it becomes visible again.
function catchUp() {
  if (isToday.value && !document.hidden && !loading.value)
    refresh()
}
watch(() => Math.floor(now.value / 300_000), catchUp)
onMounted(() => document.addEventListener('visibilitychange', catchUp))
onUnmounted(() => document.removeEventListener('visibilitychange', catchUp))

const ARMED = {
  armed: { label: 'Armed', icon: AREA_STATES.armed_away!.icon, class: 'bg-secondary text-inverted' },
  part: { label: 'Part armed', icon: AREA_STATES.armed_home!.icon, class: 'bg-secondary/25 text-secondary ring ring-inset ring-secondary/50' },
  unknown: { label: 'Not known', icon: AREA_STATES.unknown!.icon, class: 'bg-elevated text-muted ring ring-inset ring-accented' },
} as const

const track = useTemplateRef('track')
const { width } = useElementSize(track)
const duration = computed(() => bounds.value.to - bounds.value.from)
const share = (at: number) => (at - bounds.value.from) / duration.value
const ticks = computed(() => marks.value.filter((_, i) => width.value >= 480 || i % 2 === 0).map(m => ({
  label: m.label,
  x: share(m.at),
})))
const pixels = (s: Bounds) => width.value * (s.to - s.from) / duration.value
function place(s: Bounds, min = 2) {
  return {
    left: `min(${share(s.from) * 100}%, 100% - ${min}px)`,
    width: `max(${(s.to - s.from) / duration.value * 100}%, ${min}px)`,
  }
}
const formats = computed(() => {
  const time = { hour: '2-digit', minute: '2-digit', timeZone: zone.value } as const
  return {
    clock: new Intl.DateTimeFormat('en-GB', time),
    exact: new Intl.DateTimeFormat('en-GB', {
      ...time,
      second: '2-digit',
      ...(duration.value > 24 * 3_600_000
        ? { timeZoneName: 'short' }
        : {}),
    }),
  }
})
function clock(at: number, exact = false) {
  if (at >= bounds.value.to)
    return '24:00'
  return (exact ? formats.value.exact : formats.value.clock).format(at)
}
const readTo = computed(() => {
  if (!isToday.value)
    return ''
  if (panel.value && Math.abs(panelEnd.value - zoneEnd.value) >= 1000)
    return ` · Panel log to ${clock(panelEnd.value, true)} · Zones to ${clock(zoneEnd.value, true)}`
  return ` · Read to ${clock(last.value)}`
})
function times(s: Bounds) {
  return `${clock(s.from, true)}–${clock(s.to, true)}`
}
function zoneLabel(row: (typeof rows.value)[number]) {
  return row.name === `Zone ${row.n}`
    ? row.name
    : `${row.name} · Zone ${row.n}`
}

// Hover to inspect. Tap, select a record, or use the keyboard to keep a time
// selected while reading other rows. Never turn vertical scrolling into a tap.
const hover = ref<number | null>(null)
const pin = ref<number | null>(null)
const at = computed(() => pin.value ?? hover.value)
const trackProps = computed(() => ({
  ticks: ticks.value,
  cursor: at.value === null
    ? null
    : share(at.value),
}))
function position(e: MouseEvent) {
  const box = track.value?.getBoundingClientRect()
  if (!box?.width || !(e.target instanceof Element) || !e.target.closest('[data-track]'))
    return null
  const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
  return bounds.value.from + x * duration.value
}
function selectTime(time: number | null) {
  hover.value = null
  pin.value = time
}
function selectTrack(e: MouseEvent) {
  const t = position(e)
  if (t === null)
    return
  const exact = e.target instanceof Element
    ? e.target.closest<HTMLElement>('[data-at]')?.dataset.at
    : undefined
  selectTime(exact
    ? Number(exact)
    : t)
}
function step(minutes: number) {
  const start = Math.min(at.value ?? last.value, last.value)
  selectTime(Math.max(bounds.value.from, Math.min(last.value, start + minutes * 60_000)))
}
watch(day, () => selectTime(null))

const inspecting = computed(() => at.value !== null)
const later = computed(() => at.value !== null && at.value > until.value)
const panelTime = computed(() => at.value !== null && panel.value
  ? inspectionTime(at.value, bounds.value, panel.value.read)
  : null)
const recordedTime = computed(() => at.value !== null && recorder.value
  ? inspectionTime(at.value, bounds.value, recorder.value.end)
  : null)

function areaReading(a: (typeof areas.value)[number]) {
  if (!inspecting.value) {
    const periods = a.spans.filter(s => s.state !== 'unknown')
    return periods.length
      ? `${periods.length}× · last ${clock(periods.at(-1)!.from)}`
      : a.spans.length ? 'Not known' : 'Disarmed'
  }
  const t = panelTime.value
  if (t === null)
    return later.value ? 'Later' : 'Not known'
  const span = a.spans.find(s => containsTime(s, t))
  return span ? ARMED[span.state].label : 'Disarmed'
}
function zoneReading(row: (typeof rows.value)[number]) {
  if (!row.known)
    return 'No history'
  if (!inspecting.value) {
    return row.on.length
      ? `${row.on.length}× · last ${clock(row.on.at(-1)!.from)}`
      : row.unknown.length ? 'Gaps in history' : 'Quiet'
  }
  const t = recordedTime.value
  if (later.value)
    return 'Later'
  if (t === null || row.unknown.some(s => containsTime(s, t)))
    return 'Not known'
  return row.on.some(s => containsTime(s, t))
    ? 'Active'
    : 'Secure'
}

// Keep separate clock times for adjacent activations even when they are less
// than two pixels apart on the display.
const displayed = computed(() => rows.value.map(r => ({
  ...r,
  drawn: mergeSpans(r.on, Math.min(4 * 60_000, 2 * duration.value / Math.max(1, width.value))),
})))
const groups = computed(() => clusters(events.value.map((e, id) => ({ ...e, id })), bounds.value.from, bounds.value.to, 46 / Math.max(1, width.value)))
const nearby = computed(() => {
  const time = at.value
  if (time === null || later.value)
    return []
  return groups.value.filter(g => g.items.some(e => Math.abs(e.at - time) <= 60_000)).flatMap(g => g.items)
})
const jumps = computed(() => [
  ...events.value.map((e, i) => ({
    value: `event-${i}`,
    at: e.at,
    label: `${clock(e.at, true)} · ${eventText(e.entry)}`,
    description: e.kind === 'alarm'
      ? 'Alarm or tamper'
      : 'Fault',
  })),
  ...areas.value.flatMap(a => a.spans.filter(s => s.state !== 'unknown').map(s => ({
    value: `area-${a.n}-${s.from}`,
    at: s.from,
    label: `${times(s)} · ${a.name}`,
    description: ARMED[s.state].label,
  }))),
  ...rows.value.flatMap(r => r.on.map(s => ({
    value: `zone-${r.n}-${s.from}`,
    at: s.from,
    label: times(s),
    description: `${zoneLabel(r)} · Active`,
  }))),
].sort((a, b) => a.at - b.at))
const eventSearch = { 'aria-label': 'Search the day', 'placeholder': 'Time, zone, area or event' }
function jump(id: string) {
  const match = jumps.value.find(j => j.value === id)
  if (match)
    selectTime(match.at)
}
const spoken = computed(() => {
  if (at.value === null || later.value)
    return ''
  return [
    ...areas.value.map(a => `${a.name} ${areaReading(a)}`),
    ...nearby.value.map(e => eventText(e.entry)),
    ...rows.value.filter(r => zoneReading(r) === 'Active').map(r => `${r.name} active`),
  ].join(', ')
})
function eventText(e: LogEntry) {
  const name = state.value?.zones[e.parameter]?.name
  return [
    e.name,
    e.group_word && !e.name.includes(e.group_word)
      ? e.group_word.toLowerCase()
      : '',
    name && e.code >= 1 && e.code <= 21
      ? `(${name})`
      : '',
  ].filter(Boolean).join(' ')
}
</script>

<template>
  <PagePanel
    id="timeline" title="Day timeline" icon="i-lucide-chart-gantt" requires="state"
    description="When each area was armed and each zone was active, with alarms and faults marked."
  >
    <template #filters>
      <UFieldGroup>
        <UButton icon="i-lucide-chevron-left" color="neutral" variant="outline" aria-label="Day before" title="Day before" @click="move(-1)" />
        <CalendarPopover label="Choose a day">
          <template #shortcuts="{ close }">
            <UButton label="Today" variant="soft" class="flex-1 justify-center" @click="go(todayIs); close()" />
            <UButton label="Yesterday" variant="soft" class="flex-1 justify-center" @click="go(parseDate(todayIs).subtract({ days: 1 }).toString()); close()" />
          </template>
          <template #default="{ close }">
            <UCalendar v-model="picked" :week-starts-on="1" locale="en-GB" weekday-format="short" :max-value="parseDate(todayIs)" @update:model-value="close()" />
          </template>
        </CalendarPopover>
        <UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" aria-label="Day after" title="Day after" :disabled="isToday" @click="move(1)" />
      </UFieldGroup>
      <h2 class="min-w-0 flex-1 text-sm font-semibold text-highlighted @max-[22rem]/panel:text-xs" :aria-label="title">
        <time :datetime="day">
          <span class="hidden @xl/panel:inline">{{ title }}</span>
          <span class="@xl/panel:hidden">{{ shortTitle }}</span>
        </time>
      </h2>
    </template>
    <template #actions>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Read the day again" :loading="loading" @click="refresh(true)" />
    </template>

    <UAlert
      v-if="logError" color="error" variant="subtle" icon="i-lucide-circle-x"
      :title="panel ? 'Showing the last panel log' : 'Couldn’t read the panel log'" :description="logError"
    />
    <UAlert
      v-else-if="panel?.partial" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
      title="Partial panel history" :description="panel.archive
        ? 'Only the latest 2,000 log entries were read. Earlier events may be missing.'
        : 'Only the entries still in the panel’s system log are available. Older events may have been overwritten.'"
    />
    <p v-if="panel?.through !== undefined && panel.through < until" class="text-sm text-muted">
      The panel is offline. Area status after the last recorded event or log read is unknown.
    </p>
    <UAlert
      v-if="zoneError" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
      :title="recorder ? 'Showing the last zone history' : 'Zone activity unavailable'" :description="zoneError"
    />
    <p v-else-if="zoneNote" class="flex items-center gap-2 text-sm text-muted">
      <UIcon name="i-lucide-info" class="size-4 shrink-0" /> {{ zoneNote }}
    </p>

    <USkeleton v-if="!panel && !recorder && loading" class="h-56" />
    <UCard v-if="panel || showZones" class="@container/day" :ui="{ body: 'space-y-4' }">
      <div class="flex flex-wrap items-center gap-2">
        <USelectMenu
          v-if="jumps.length" :items="jumps" value-key="value" :model-value="jumps.find(j => j.at === pin)?.value"
          aria-label="Go to event" :search-input="eventSearch" :filter-fields="['label', 'description']"
          class="max-w-64 min-w-0 flex-1 basis-28" :virtualize="jumps.length > 100"
          :ui="{ content: 'w-[min(21rem,calc(100vw-2rem))]', itemLabel: 'whitespace-normal wrap-anywhere', itemDescription: 'whitespace-normal wrap-anywhere' }"
          @update:model-value="id => id && jump(id)"
        >
          Go to event
          <template #empty>
            No matching events
          </template>
        </USelectMenu>
        <div class="flex min-h-8 items-center gap-1.5 text-sm tabular-nums" role="status">
          <span v-if="at !== null" class="font-semibold text-highlighted">{{ clock(at, true) }}</span>
          <span v-if="later" class="sr-only">After last read</span>
          <span v-if="pin !== null" class="sr-only">{{ spoken }}</span>
          <UButton v-if="pin !== null" icon="i-lucide-x" size="sm" color="neutral" variant="ghost" aria-label="Clear selected time" @click="selectTime(null)" />
        </div>
      </div>
      <p class="text-xs text-muted">
        Select a time or marker, or use the arrow keys. {{ zone }}{{ readTo }}
      </p>
      <div
        tabindex="0" role="group" aria-label="Day timeline. Left or right moves five minutes. Hold Shift for one minute. Home and End jump to the first and last readings. Escape clears the selection."
        class="touch-pan-y space-y-3 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
        @pointermove="e => { if (e.pointerType === 'mouse' && pin === null) hover = position(e) }"
        @pointerleave="hover = null" @click="selectTrack"
        @keydown.left.prevent="step($event.shiftKey ? -1 : -5)" @keydown.right.prevent="step($event.shiftKey ? 1 : 5)"
        @keydown.home.prevent="selectTime(bounds.from)" @keydown.end.prevent="selectTime(last)" @keydown.esc="selectTime(null)"
      >
        <div ref="track" class="cursor-crosshair @min-[32rem]/day:ms-44" data-track>
          <ChartTimeAxis :marks="ticks" />
        </div>
        <DayTrack v-for="a in areas" :key="a.n" v-bind="trackProps" :end="share(panelEnd)" :label="a.name" :summary="areaReading(a)">
          <div
            v-for="s in a.spans" :key="s.from" class="absolute inset-y-0 flex items-center justify-center gap-1 rounded-sm text-xs font-medium"
            :class="ARMED[s.state].class" :style="place(s)" :data-at="pixels(s) < 15 ? s.from : undefined"
          >
            <UIcon v-if="pixels(s) >= 20" :name="ARMED[s.state].icon" class="size-3.5 shrink-0" />
            <span v-if="pixels(s) >= 28 + 7 * ARMED[s.state].label.length" aria-hidden="true">{{ ARMED[s.state].label }}</span>
            <span class="sr-only">{{ ARMED[s.state].label }} {{ times(s) }}</span>
          </div>
        </DayTrack>
        <DayTrack v-if="panel" v-bind="trackProps" :end="share(panelEnd)" label="Alarms and faults" :summary="events.length ? String(events.length) : 'None recorded'">
          <button
            v-for="g in groups" :key="g.items[0]!.id" type="button"
            class="absolute top-1/2 z-20 grid size-7 -translate-1/2 cursor-pointer place-items-center rounded-full bg-default text-xs font-semibold ring ring-accented hover:ring-primary focus-visible:outline-2 focus-visible:outline-primary"
            :class="g.items.some(e => e.kind === 'alarm') ? 'text-error' : 'text-warning'"
            :aria-label="`${g.items.length} ${g.items.length === 1 ? 'event' : 'events'} at ${clock(g.items[0]!.at, true)}`"
            :title="`${clock(g.items[0]!.at, true)} · ${eventText(g.items[0]!.entry)}`"
            :style="{ left: `clamp(14px, ${g.x * 100}%, 100% - 14px)` }"
            @click.stop="selectTime(g.items[0]!.at)"
          >
            <span v-if="g.items.length > 1">{{ g.items.length > 99 ? '99+' : g.items.length }}</span>
            <UIcon v-else :name="g.items[0]!.kind === 'alarm' ? 'i-lucide-siren' : 'i-lucide-triangle-alert'" class="size-4" />
          </button>
        </DayTrack>
        <ul v-if="pin !== null && nearby.length" class="max-h-44 space-y-1 overflow-auto rounded-md bg-muted p-2 text-sm" aria-label="Events at this marker">
          <li v-for="e in nearby" :key="e.id">
            <UButton variant="ghost" color="neutral" size="sm" class="w-full text-start" :icon="e.kind === 'alarm' ? 'i-lucide-siren' : 'i-lucide-triangle-alert'" :aria-pressed="pin === e.at" @click="selectTime(e.at)">
              <span class="font-normal whitespace-normal tabular-nums">{{ clock(e.at, true) }} · {{ eventText(e.entry) }}</span>
            </UButton>
          </li>
        </ul>
        <template v-if="showZones">
          <USeparator v-if="panel" />
          <DayTrack v-for="r in displayed" :key="`zone-${r.n}`" v-bind="trackProps" :end="share(zoneEnd)" :label="zoneLabel(r)" :summary="zoneReading(r)">
            <span v-for="(s, i) in r.armed" :key="`a${i}`" class="absolute inset-y-0 bg-secondary/10" :style="place(s)" />
            <span v-for="s in r.unknown" :key="`u${s.from}`" class="absolute inset-y-3 rounded-sm bg-(--ui-text-muted)/55" :style="place(s)" />
            <span v-for="s in r.drawn" :key="s.from" class="absolute inset-y-1 rounded-xs bg-chart-1" :style="place(s, 4)" :data-at="pixels(s) < 14 ? s.from : undefined" />
          </DayTrack>
        </template>
      </div>
      <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <template v-if="panel">
          <li class="flex items-center gap-1.5">
            <span class="size-3 rounded-xs bg-secondary" />Armed
          </li>
          <li class="flex items-center gap-1.5">
            <span class="size-3 rounded-xs bg-secondary/25 ring ring-secondary/50 ring-inset" />Part armed
          </li>
        </template>
        <li v-if="showZones" class="flex items-center gap-1.5">
          <span class="size-3 rounded-xs bg-chart-1" />Zone active
        </li>
        <li class="flex items-center gap-1.5">
          <span class="h-2 w-3 rounded-xs bg-(--ui-text-muted)/55" />Not known
        </li>
      </ul>
    </UCard>
    <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
      <p>Arming, alarms and faults come from the panel log. Zone activity depends on the history kept by Home Assistant.</p>
      <UButton to="/log" label="Event logs" variant="link" size="sm" trailing-icon="i-lucide-arrow-right" class="px-0" />
    </div>
  </PagePanel>
</template>
