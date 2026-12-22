<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { Armed, Bounds } from '~/utils/dayTimeline'
import type { LogEntry } from '~/utils/types'
import { getLocalTimeZone, parseDate, today } from '@internationalized/date'
import { useQuery } from '@pinia/colada'

// A day at a glance: when each area was armed, over when each zone was active, with alarms and
// faults marked. Arming and alarms come from the panel's log, which the alarm service keeps; the
// zones come from Home Assistant, because the panel doesn't log them.

const { state, info, log } = usePanel()
const live = useLivePanel()
const areaName = useAreaName()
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
const title = computed(() => new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
  .format(parseDate(day.value).toDate('UTC')))

const bounds = computed(() => dayBounds(day.value, zone.value))
const marks = computed(() => hourMarks(day.value, zone.value))
const until = computed(() => Math.min(bounds.value.to, minute.value))

// ------------------------------------------------------------------ the panel's log

const PAGES = 10
const logQuery = useQuery(() => {
  const chosen = day.value
  return {
    key: [CONFIG_KEY, 'timeline', 'log', chosen],
    query: async () => {
      const dates = {
        from: parseDate(chosen).subtract({ days: LOOK_BACK_DAYS }).toString(),
        to: chosen,
      }
      const entries: LogEntry[] = []
      let cursor = ''
      for (let i = 0; i < PAGES; i++) {
        const page = await log('system', {
          ...dates,
          limit: 200,
          ...(cursor && { cursor }),
        })
        entries.push(...page.entries)
        cursor = page.archive
          ? page.next ?? ''
          : ''
        if (!cursor)
          break
      }
      return entries.filter(e => e.panel_time.slice(0, 10) <= chosen)
    },
    staleTime: 0,
    enabled: !!info.value,
  }
})
const entries = computed(() => logQuery.data.value ?? [])

const CURRENT: Record<string, Armed | 'disarmed'> = {
  disarmed: 'disarmed',
  arming: 'disarmed',
  armed_away: 'armed',
  armed_home: 'part',
}
const areas = computed(() => areasInUse(state.value).map(a => ({
  n: a.n,
  name: areaName(a.n),
  spans: logQuery.data.value
    ? armedSpans(entries.value, a.n, zone.value, bounds.value, until.value, isToday.value && live.value
        ? CURRENT[a.state ?? '']
        : undefined)
    : [],
})))
const events = computed(() => dayMarks(entries.value, zone.value, bounds.value))

// ------------------------------------------------------------------ the zones, from Home Assistant

const { history } = useHomeAssistant()
const entities = useAlarmEntities()
const zones = computed(() => Object.entries(state.value?.zones ?? {}).map(([n, z]) => ({
  n: Number(n),
  name: z.name || `Zone ${n}`,
  areas: z.areas,
  entity: entities.data.value?.[zoneEntity(Number(n))],
})))
const historyQuery = useQuery(() => {
  const ids = zones.value.flatMap(z => z.entity ?? [])
  const { from, to } = bounds.value
  return {
    key: [
      CONFIG_KEY,
      'ha',
      'day',
      day.value,
      ids.join(),
    ],
    query: () => history(ids, from, Math.min(to, Date.now())),
    staleTime: 60_000,
    enabled: ids.length > 0,
  }
})
const zoneError = computed(() => (entities.error.value ?? historyQuery.error.value)?.message ?? null)
/** Spans closer than this draw as one: about two pixels on a wide screen. */
const JOIN = 4 * 60_000
const rows = computed(() => zones.value.map((z) => {
  const states = historyQuery.data.value && z.entity
    ? historyQuery.data.value[z.entity] ?? []
    : null
  const { on, unknown } = states
    ? activeSpans(states, bounds.value, until.value)
    : { on: [], unknown: [] }
  return {
    ...z,
    on,
    unknown,
    drawn: mergeSpans(on, JOIN),
    known: !!states?.some(s => s.s === 'on' || s.s === 'off'),
    armed: areas.value.filter(a => z.areas & (1 << (a.n - 1))).flatMap(a => a.spans.filter(s => s.state !== 'unknown')),
  }
}))

function readAgain() {
  void logQuery.refetch()
  void (entities.error.value
    ? entities.refetch()
    : historyQuery.refetch())
}
const loading = computed(() => logQuery.isLoading.value || entities.isLoading.value || historyQuery.isLoading.value)
// Today carries on while the page is open.
watch(() => Math.floor(now.value / 300_000), () => {
  if (isToday.value && !document.hidden)
    readAgain()
})

// ------------------------------------------------------------------ drawing

const ARMED = {
  armed: { label: 'Armed', icon: AREA_STATES.armed_away!.icon, class: 'bg-secondary text-inverted' },
  part: { label: 'Part armed', icon: AREA_STATES.armed_home!.icon, class: 'bg-secondary/25 text-secondary ring ring-inset ring-secondary/50' },
  unknown: { label: 'Not known', icon: AREA_STATES.unknown!.icon, class: 'bg-elevated text-muted ring ring-inset ring-default' },
} as const

const share = (at: number) => (at - bounds.value.from) / (bounds.value.to - bounds.value.from) * 100
const place = (s: Bounds) => ({ left: `${share(s.from)}%`, width: `${share(s.to) - share(s.from)}%` })
const formats = computed(() => ({
  clock: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone.value }),
}))
function clock(at: number) {
  return at >= bounds.value.to
    ? '24:00'
    : formats.value.clock.format(at)
}
function times(s: Bounds) {
  return clock(s.from) === clock(s.to)
    ? clock(s.from)
    : `${clock(s.from)}–${clock(s.to)}`
}
function summary(row: (typeof rows.value)[number]) {
  return row.on.length
    ? `${row.on.length}× · last ${clock(row.on.at(-1)!.from)}`
    : row.known ? 'Quiet' : 'No history'
}

// The pointer, or the arrow keys, pick a moment; the line above the drawing says what was going on.
const track = useTemplateRef('track')
const at = ref<number | null>(null)
function follow(e: PointerEvent) {
  const box = track.value!.getBoundingClientRect()
  const x = (e.clientX - box.left) / box.width
  at.value = x < 0 || x > 1
    ? null
    : bounds.value.from + x * (bounds.value.to - bounds.value.from)
}
function step(minutes: number) {
  const from = at.value ?? until.value
  at.value = Math.max(bounds.value.from, Math.min(until.value, from + minutes * 60_000))
}
watch(day, () => {
  at.value = null
})

const NEAR = 3 * 60_000
const reading = computed(() => {
  const t = at.value
  if (t === null)
    return null
  if (t > until.value) {
    return {
      time: clock(t),
      areas: [],
      zones: [],
      events: [],
      later: true,
    }
  }
  const near = (s: Bounds) => t >= s.from - NEAR && t <= s.to + NEAR
  return {
    time: clock(t),
    later: false,
    areas: areas.value.map((a) => {
      const span = a.spans.find(s => t >= s.from && t < s.to)
      return `${a.name}: ${(span
        ? ARMED[span.state].label
        : 'Disarmed').toLowerCase()}`
    }),
    events: events.value.filter(m => Math.abs(m.at - t) <= 2 * NEAR).map(m => ({
      key: `${m.at}-${m.entry.code}-${m.entry.parameter}`,
      kind: m.kind,
      text: `${clock(m.at)} ${eventText(m.entry)}`,
    })),
    zones: rows.value.flatMap((r) => {
      const spans = r.on.filter(near)
      return spans.length
        ? `${r.name} ${times({ from: spans[0]!.from, to: spans.at(-1)!.to })}`
        : []
    }),
  }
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
            <UCalendar v-model="picked" locale="en-GB" weekday-format="short" :max-value="parseDate(todayIs)" @update:model-value="close()" />
          </template>
        </CalendarPopover>
        <UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" aria-label="Day after" title="Day after" :disabled="isToday" @click="move(1)" />
      </UFieldGroup>
      <h2 class="text-sm font-semibold text-highlighted">
        {{ isToday ? 'Today · ' : '' }}{{ title }}
      </h2>
    </template>
    <template #actions>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Read the day again" :loading="loading" @click="readAgain" />
    </template>

    <UAlert
      v-if="logQuery.error.value" color="error" variant="subtle" icon="i-lucide-circle-x"
      title="Couldn’t read the panel’s log" :description="logQuery.error.value.message"
    />
    <UAlert
      v-if="zoneError" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
      title="Zone activity is unavailable" :description="zoneError"
    />

    <UCard>
      <div class="space-y-4">
        <div class="flex min-h-12 flex-wrap items-start gap-x-4 gap-y-1 text-sm" aria-live="polite">
          <template v-if="reading">
            <span class="text-base font-semibold text-highlighted tabular-nums">{{ reading.time }}</span>
            <span v-if="reading.later" class="pt-0.5 text-muted">Still to come</span>
            <span v-for="a in reading.areas" :key="a" class="pt-0.5">{{ a }}</span>
            <span v-for="e in reading.events" :key="e.key" class="pt-0.5 font-medium" :class="e.kind === 'alarm' ? 'text-error' : 'text-warning'">{{ e.text }}</span>
            <span v-for="z in reading.zones" :key="z" class="pt-0.5 text-muted tabular-nums">{{ z }}</span>
          </template>
          <p v-else class="text-muted">
            Point at any time to see what was going on.
          </p>
        </div>

        <div
          class="grid touch-pan-y grid-cols-[minmax(5rem,9rem)_minmax(0,1fr)] gap-x-3 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary @min-[44rem]/panel:grid-cols-[minmax(5rem,11rem)_minmax(0,1fr)_8rem]"
          tabindex="0" role="group" aria-label="The day’s timeline. Use the left and right arrow keys to move through it."
          @pointermove="follow" @pointerdown="follow" @pointerleave="e => { if (e.pointerType === 'mouse') at = null }"
          @keydown.left.prevent="step(-10)" @keydown.right.prevent="step(10)" @keydown.esc="at = null" @blur="at = null"
        >
          <!-- The hours, the time picked and now, drawn once behind every row. -->
          <div ref="track" class="pointer-events-none relative col-start-2 row-start-1 h-5" :style="{ gridRow: '1' }">
            <span
              v-for="(m, i) in marks" :key="m.at" class="absolute text-xs text-muted tabular-nums"
              :class="[i === 0 ? '' : i === marks.length - 1 ? '-translate-x-full' : '-translate-x-1/2', { 'hidden @min-[60rem]/panel:block': i % 2 }]"
              :style="{ left: `${share(m.at)}%` }"
            >{{ m.label }}</span>
          </div>
          <div class="pointer-events-none relative col-start-2" :style="{ gridRow: `2 / span ${areas.length + rows.length + 3}` }" aria-hidden="true">
            <span v-for="m in marks" :key="m.at" class="absolute inset-y-0 w-px bg-(--ui-border)" :style="{ left: `${share(m.at)}%` }" />
          </div>
          <div class="pointer-events-none relative z-10 col-start-2" :style="{ gridRow: `2 / span ${areas.length + rows.length + 3}` }" aria-hidden="true">
            <span v-if="isToday" class="absolute inset-y-0 w-px bg-primary" :style="{ left: `${share(until)}%` }" />
            <span v-if="at !== null" class="absolute inset-y-0 w-px bg-inverted" :style="{ left: `${share(at)}%` }" />
          </div>

          <template v-for="(a, i) in areas" :key="`a${a.n}`">
            <div class="flex items-center py-1.5 text-sm font-medium wrap-anywhere text-highlighted" :style="{ gridColumn: 1, gridRow: 2 + i }">
              {{ a.name }}
            </div>
            <div class="relative my-1 min-h-7" :style="{ gridColumn: 2, gridRow: 2 + i }">
              <div
                v-for="s in a.spans" :key="s.from" class="absolute inset-y-0 flex min-w-0.5 items-center gap-1 overflow-hidden rounded-sm text-xs font-medium"
                :class="[ARMED[s.state].class, { 'px-1.5': share(s.to) - share(s.from) > 6 }]" :style="place(s)"
              >
                <template v-if="share(s.to) - share(s.from) > 6">
                  <UIcon :name="ARMED[s.state].icon" class="size-3.5 shrink-0" />
                  <span class="truncate">{{ ARMED[s.state].label }}</span>
                </template>
                <span class="sr-only">{{ ARMED[s.state].label }} {{ times(s) }}</span>
              </div>
            </div>
          </template>

          <div class="flex items-center py-1.5 text-sm font-medium text-highlighted" :style="{ gridColumn: 1, gridRow: 2 + areas.length }">
            Alarms and faults
          </div>
          <div class="relative my-1 min-h-7" :style="{ gridColumn: 2, gridRow: 2 + areas.length }">
            <span
              v-for="(m, i) in events" :key="i" class="absolute top-1/2 flex size-5 -translate-1/2 items-center justify-center rounded-full bg-default ring-2 ring-bg"
              :class="m.kind === 'alarm' ? 'text-error' : 'text-warning'" :style="{ left: `${share(m.at)}%` }"
            >
              <UIcon :name="m.kind === 'alarm' ? 'i-lucide-siren' : 'i-lucide-triangle-alert'" class="size-4" />
              <span class="sr-only">{{ clock(m.at) }} {{ eventText(m.entry) }}</span>
            </span>
          </div>
          <div class="hidden items-center text-xs text-muted tabular-nums @min-[44rem]/panel:flex" :style="{ gridColumn: 3, gridRow: 2 + areas.length }">
            {{ events.length || 'None' }}
          </div>

          <div class="my-2 border-t border-default" :style="{ gridColumn: '1 / -1', gridRow: 3 + areas.length }" />

          <template v-for="(r, i) in rows" :key="`z${r.n}`">
            <div class="flex items-center py-1 text-sm wrap-anywhere" :style="{ gridColumn: 1, gridRow: 4 + areas.length + i }">
              {{ r.name }}
            </div>
            <div class="relative my-1 min-h-5" :style="{ gridColumn: 2, gridRow: 4 + areas.length + i }">
              <span v-for="s in r.armed" :key="`a${s.from}`" class="absolute -inset-y-1 bg-secondary/10" :style="place(s)" />
              <span v-for="s in r.unknown" :key="`u${s.from}`" class="absolute inset-y-1.5 rounded-sm bg-accented" :style="place(s)" />
              <span v-for="s in r.drawn" :key="s.from" class="absolute inset-y-0 min-w-1 rounded-xs bg-chart-1" :style="place(s)" />
              <span class="sr-only">{{ summary(r) }}</span>
            </div>
            <div class="hidden items-center text-xs text-muted tabular-nums @min-[44rem]/panel:flex" :style="{ gridColumn: 3, gridRow: 4 + areas.length + i }" aria-hidden="true">
              {{ historyQuery.isLoading.value && !r.known ? '…' : summary(r) }}
            </div>
          </template>
        </div>

        <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <li class="flex items-center gap-1.5">
            <span class="size-3 rounded-xs bg-secondary" />Armed
          </li>
          <li class="flex items-center gap-1.5">
            <span class="size-3 rounded-xs bg-secondary/25 ring ring-secondary/50 ring-inset" />Part armed
          </li>
          <li class="flex items-center gap-1.5">
            <span class="size-3 rounded-xs bg-chart-1" />Zone active
          </li>
          <li class="flex items-center gap-1.5">
            <span class="h-2 w-3 rounded-xs bg-accented" />Not known
          </li>
        </ul>
      </div>
    </UCard>
    <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
      <p>Arming, alarms and faults are from the panel’s log. Zone activity is from Home Assistant, which usually keeps about 10 days.</p>
      <UButton to="/log" label="Event logs" variant="link" size="sm" trailing-icon="i-lucide-arrow-right" class="px-0" />
    </div>
  </PagePanel>
</template>
