<script setup lang="ts">
import type { TrendPoint, TrendSeries } from '~/utils/trend'
import { useElementSize } from '@vueuse/core'

// Readings over time as lines, with the lowest and highest around each average shaded. The key
// above doubles as the reading: the latest, or whatever the pointer (or the arrow keys) is on.

const props = withDefaults(defineProps<{
  series: TrendSeries[]
  from: number
  to: number
  /** What it shows, for a screen reader. */
  label: string
  unit: string
  digits?: number
  height?: number
  /** The longest time between two readings that's still one line (ms). */
  gap: number
  /** The least the axis covers, so a steady reading looks steady. */
  least?: number
  /** The axis's lowest and highest, for charts to be compared with each other. */
  range?: [number, number]
  /** A level that matters, drawn across. */
  level?: { value: number, label: string }
}>(), {
  digits: 0,
  height: 160,
  least: 1,
  level: undefined,
})

const LEFT = 40
const RIGHT = 8
const TOP = 8
const BOTTOM = 22

const plot = useTemplateRef('plot')
const { width } = useElementSize(plot)
const inner = computed(() => Math.max(0, width.value - LEFT - RIGHT))
const marks = computed(() => valueMarks(...(props.range ?? valueRange(props.series, props.least, props.level
  ? [props.level.value]
  : [])), props.height < 130
  ? 2
  : 4))
const share = (t: number) => (t - props.from) / (props.to - props.from)
const times = computed(() => trendMarks(props.from, props.to, inner.value)
  .map(m => ({
    label: m.label,
    x: share(m.at),
  })))
const x = (t: number) => LEFT + share(t) * inner.value
function y(v: number) {
  const low = marks.value[0]!
  const high = marks.value.at(-1)!
  return TOP + (1 - (v - low) / (high - low)) * (props.height - TOP - BOTTOM)
}
const decimals = computed(() => Math.max(...marks.value.map(m => (String(m).split('.')[1] ?? '').length)))

const LINE = {
  1: 'stroke-chart-1',
  2: 'stroke-chart-2',
  3: 'stroke-chart-3',
  4: 'stroke-chart-4',
}
const BAND = {
  1: 'fill-chart-1/20',
  2: 'fill-chart-2/20',
  3: 'fill-chart-3/20',
  4: 'fill-chart-4/20',
}
const DOT = {
  1: 'fill-chart-1',
  2: 'fill-chart-2',
  3: 'fill-chart-3',
  4: 'fill-chart-4',
}
function dash(s: TrendSeries) {
  return props.series.length > 1 && s.tone === 2
    ? '6 3'
    : undefined
}
const point = (p: TrendPoint, v = p.v) => `${x(p.t).toFixed(1)},${y(v).toFixed(1)}`
const drawn = computed(() => !inner.value
  ? []
  : props.series.map((s) => {
      const parts = runs(s.points, props.gap)
      const spans = parts.filter(r => r.length > 1)
      const single = parts.filter(r => r.length === 1).map(r => r[0]!)
      return {
        ...s,
        lines: spans.map(r => `M${r.map(p => point(p)).join('L')}`).join(''),
        bands: spans.filter(r => r.some(p => p.low !== undefined || p.high !== undefined))
          .map(r => `M${r.map(p => point(p, p.high)).join('L')}L${[...r].reverse().map(p => point(p, p.low)).join('L')}Z`)
          .join(''),
        // A single interval has no neighbour to shade against. Give it a vertical range and a dot.
        ranges: single.map(p => `M${point(p, p.low)}L${point(p, p.high)}`).join(''),
        dots: single.map(p => `M${point(p)}h0`).join(''),
      }
    }))

// Read only matching intervals. A stale battery value must never take the
// timestamp of a newer panel supply reading.
const stops = computed(() => [
  ...new Map(props.series.flatMap(s => s.points.map(p => [p.t, p] as const))).values(),
]
  .sort((a, b) => a.t - b.t))
const hover = ref<number | null>(null)
const pin = ref<number | null>(null)
const at = computed(() => pin.value ?? hover.value)
const selected = computed(() => at.value ?? stops.value.at(-1)?.t)
function position(e: MouseEvent) {
  const left = plot.value!.getBoundingClientRect().left + LEFT
  const fraction = Math.min(1, Math.max(0, (e.clientX - left) / Math.max(1, inner.value)))
  const time = props.from + fraction * (props.to - props.from)
  // Don't jump across a long stretch of missing history.
  const item = nearest(stops.value, time)
  if (!item)
    return time
  const distance = Math.max(0, (item.start ?? item.t) - time, time - (item.end ?? item.t))
  const pixel = (props.to - props.from) / Math.max(1, inner.value)
  return distance <= Math.max(2 * pixel, props.gap / 2)
    ? item.t
    : time
}
function select(t: number | null) {
  hover.value = null
  pin.value = t
}
function escape(e: KeyboardEvent) {
  if (at.value !== null) {
    e.stopPropagation()
    e.preventDefault()
    select(null)
  }
}
function step(by: -1 | 1) {
  const time = selected.value
  if (time === undefined)
    return
  const items = stops.value
  const next = by === 1
    ? items.find(p => p.t > time) ?? items.at(-1)
    : items.findLast(p => p.t < time) ?? items[0]
  select(next?.t ?? null)
}
watch(() => [props.from, props.to, props.label] as const, () => select(null))

const readings = computed(() => props.series.map(s => ({
  ...s,
  point: selected.value === undefined
    ? null
    : nearest(s.points, selected.value, 0),
})))
const interval = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
const when = computed(() => {
  const t = selected.value
  if (t === undefined)
    return ''
  const p = readings.value.find(r => r.point)?.point
  const prefix = at.value === null
    ? 'Latest · '
    : ''
  if (p?.start !== undefined && p.end !== undefined)
    return prefix + interval.formatRange(p.start, p.end)
  return prefix + formatTime(new Date(t))
})
function say(v: number) {
  return `${v.toFixed(props.digits)}${props.unit === '%'
    ? ''
    : ' '}${props.unit}`
}
const caption = useId()
</script>

<template>
  <figure class="@container/trend min-w-0 space-y-1.5">
    <figcaption :id="caption" class="space-y-1" :aria-live="pin === null ? 'off' : 'polite'">
      <!-- Stack a pair at a fixed breakpoint. A missing range must not lift
           the plot out from under the pointer as the reading changes. -->
      <ul
        class="grid gap-y-1 text-xs @min-[18rem]/trend:text-sm"
        :class="series.length > 1 && 'grid-cols-[auto_auto_1fr] gap-x-1.5 @min-[37rem]/trend:max-w-xl @min-[37rem]/trend:grid-cols-2 @min-[37rem]/trend:gap-x-5'"
      >
        <li
          v-for="r in readings" :key="r.key" class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
          :class="series.length > 1 && '@max-[37rem]/trend:col-span-3 @max-[37rem]/trend:grid @max-[37rem]/trend:grid-cols-subgrid'"
        >
          <span class="inline-flex items-center gap-1.5 text-muted">
            <svg v-if="series.length > 1" width="18" height="4" aria-hidden="true">
              <path d="M0,2h18" stroke-width="2.5" :stroke-dasharray="dash(r)" :class="LINE[r.tone]" />
            </svg>
            {{ r.label }}{{ series.length === 1 && r.point?.start !== undefined ? ' (avg)' : '' }}
          </span>
          <span class="text-end font-medium whitespace-nowrap text-highlighted tabular-nums">
            <span v-if="series.length > 1 && r.point?.start !== undefined" class="sr-only">Average </span>
            {{ r.point ? say(r.point.v) : 'No reading' }}
          </span>
          <span v-if="r.point?.low !== undefined && r.point.high !== undefined && r.point.high.toFixed(digits) !== r.point.low.toFixed(digits)" class="text-xs whitespace-nowrap text-muted tabular-nums">
            <span class="sr-only">Range </span>{{ r.point.low.toFixed(digits) }}–{{ r.point.high.toFixed(digits) }}
          </span>
          <UBadge v-if="level && r.point && r.point.v < level.value" :label="level.label" color="warning" variant="subtle" size="sm" />
        </li>
      </ul>
      <div class="flex min-h-6 items-center justify-between gap-1 text-xs text-muted tabular-nums">
        <span>{{ when }}</span>
        <UButton
          v-if="pin !== null" icon="i-lucide-x" size="xs" color="neutral" variant="ghost" aria-label="Show latest reading" title="Show latest reading"
          @click="select(null); plot?.focus({ preventScroll: true })"
        />
      </div>
    </figcaption>
    <div
      ref="plot" tabindex="0" role="group" :aria-describedby="caption"
      :aria-label="`${label}. Left and right move between readings. Home and End select the first and last readings. Escape returns to the latest.`"
      class="relative cursor-crosshair touch-pan-y rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" :style="{ height: `${height}px` }"
      @pointermove="e => { if (e.pointerType === 'mouse' && pin === null) hover = position(e) }" @pointerleave="hover = null"
      @click="select(position($event))" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)" @keydown.esc="escape"
      @keydown.home.prevent="select(stops[0]?.t ?? null)" @keydown.end.prevent="select(stops.at(-1)?.t ?? null)"
    >
      <svg v-if="inner" class="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true">
        <g v-for="m in marks" :key="m">
          <line :x1="LEFT" :x2="width - RIGHT" :y1="y(m)" :y2="y(m)" class="stroke-(--ui-border)" />
          <text :x="LEFT - 6" :y="y(m)" dominant-baseline="central" text-anchor="end" class="fill-(--ui-text-muted) text-xs tabular-nums">{{ m.toFixed(decimals) }}</text>
        </g>
        <line v-if="level" :x1="LEFT" :x2="width - RIGHT" :y1="y(level.value)" :y2="y(level.value)" class="stroke-warning" stroke-dasharray="4 4" />
        <g v-for="s in drawn" :key="s.key">
          <path v-if="s.bands" :d="s.bands" :class="BAND[s.tone]" />
          <path v-if="s.lines" :d="s.lines" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" :stroke-dasharray="dash(s)" :class="LINE[s.tone]" />
          <path v-if="s.ranges" :d="s.ranges" stroke-width="3" opacity="0.45" :class="LINE[s.tone]" />
          <path v-if="s.dots" :d="s.dots" stroke-width="5" stroke-linecap="round" :class="LINE[s.tone]" />
        </g>
        <g v-if="at !== null">
          <line :x1="x(at)" :x2="x(at)" :y1="TOP" :y2="height - BOTTOM" class="stroke-(--ui-text-muted)" />
          <template v-for="r in readings" :key="r.key">
            <circle v-if="r.point" :cx="x(r.point.t)" :cy="y(r.point.v)" r="4.5" class="stroke-(--ui-bg)" stroke-width="2" :class="DOT[r.tone]" />
          </template>
        </g>
      </svg>
      <div class="pointer-events-none absolute bottom-0" :style="{ left: `${LEFT}px`, right: `${RIGHT}px` }">
        <ChartTimeAxis :marks="times" />
      </div>
    </div>
  </figure>
</template>
