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
const times = computed(() => timeMarks(props.from, props.to, Math.max(2, Math.floor(inner.value / 60))))
const x = (t: number) => LEFT + (t - props.from) / (props.to - props.from) * inner.value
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
const KEY = {
  1: 'bg-chart-1',
  2: 'bg-chart-2',
  3: 'bg-chart-3',
  4: 'bg-chart-4',
}

const point = (p: TrendPoint, v = p.v) => `${x(p.t).toFixed(1)},${y(v).toFixed(1)}`
const drawn = computed(() => !inner.value
  ? []
  : props.series.map((s) => {
      const parts = runs(s.points, props.gap)
      return {
        ...s,
        lines: parts.filter(r => r.length > 1).map(r => `M${r.map(p => point(p)).join('L')}`),
        bands: parts.filter(r => r.length > 1 && r.some(p => p.low !== undefined))
          .map(r => `M${r.map(p => point(p, p.high ?? p.v)).join('L')}L${[...r].reverse().map(p => point(p, p.low ?? p.v)).join('L')}Z`),
        alone: parts.filter(r => r.length === 1).map(r => r[0]!),
      }
    }))

// Every time with a reading, for the pointer and the arrow keys to step through.
const stops = computed(() => [
  ...new Set(props.series.flatMap(s => s.points.map(p => p.t))),
].sort((a, b) => a - b))
const picked = ref<number | null>(null)
function follow(e: PointerEvent) {
  const box = plot.value!.getBoundingClientRect()
  const t = props.from + (e.clientX - box.left - LEFT) / Math.max(1, inner.value) * (props.to - props.from)
  picked.value = nearest(stops.value.map(s => ({ t: s, v: 0 })), t)?.t ?? null
}
function step(by: number) {
  const at = picked.value === null
    ? stops.value.length
    : stops.value.indexOf(picked.value)
  picked.value = stops.value[Math.max(0, Math.min(stops.value.length - 1, at + by))] ?? null
}
watch(() => [props.from, props.to], () => {
  picked.value = null
})

const readings = computed(() => props.series.map(s => ({
  ...s,
  point: picked.value === null
    ? s.points.at(-1) ?? null
    : nearest(s.points, picked.value, props.gap / 2),
})))
const when = computed(() => {
  const t = picked.value ?? stops.value.at(-1)
  return t === undefined
    ? ''
    : `${picked.value === null
      ? 'Latest, '
      : ''}${formatTime(new Date(t))}`
})
const say = (v: number) => `${v.toFixed(props.digits)} ${props.unit}`
</script>

<template>
  <figure class="min-w-0 space-y-2">
    <figcaption class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm" :aria-live="picked === null ? 'off' : 'polite'">
      <ul class="flex flex-wrap gap-x-4 gap-y-1">
        <li v-for="r in readings" :key="r.key" class="flex items-baseline gap-1.5">
          <span class="h-0.5 w-4 shrink-0 self-center rounded-full" :class="KEY[r.tone]" aria-hidden="true" />
          <span class="text-muted">{{ r.label }}</span>
          <span class="font-medium text-highlighted tabular-nums">{{ r.point ? say(r.point.v) : 'No reading' }}</span>
          <span v-if="r.point?.low !== undefined && r.point.high !== undefined && r.point.high.toFixed(digits) !== r.point.low.toFixed(digits)" class="text-xs text-muted tabular-nums">
            {{ r.point.low.toFixed(digits) }}–{{ r.point.high.toFixed(digits) }}
          </span>
        </li>
      </ul>
      <span class="text-xs text-muted tabular-nums">{{ when }}</span>
    </figcaption>
    <div
      ref="plot" tabindex="0" role="group" :aria-label="`${label}. Use the left and right arrow keys to read it.`"
      class="relative touch-pan-y rounded-sm focus-visible:outline-2 focus-visible:outline-primary" :style="{ height: `${height}px` }"
      @pointermove="follow" @pointerdown="follow" @pointerleave="e => { if (e.pointerType === 'mouse') picked = null }"
      @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)" @keydown.esc="picked = null" @blur="picked = null"
    >
      <svg v-if="inner" class="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        <g v-for="m in marks" :key="m">
          <line :x1="LEFT" :x2="width - RIGHT" :y1="y(m)" :y2="y(m)" class="stroke-(--ui-border)" />
          <text :x="LEFT - 6" :y="y(m)" dominant-baseline="central" text-anchor="end" class="fill-(--ui-text-muted) text-xs tabular-nums">{{ m.toFixed(decimals) }}</text>
        </g>
        <text
          v-for="t in times" :key="t.at" :x="x(t.at)" :y="height - 4" text-anchor="middle"
          class="fill-(--ui-text-muted) text-xs tabular-nums"
        >{{ x(t.at) < LEFT + 12 || x(t.at) > width - 16 ? '' : t.label }}</text>
        <g v-if="level">
          <line :x1="LEFT" :x2="width - RIGHT" :y1="y(level.value)" :y2="y(level.value)" class="stroke-warning" stroke-dasharray="4 4" />
          <text :x="LEFT + 4" :y="y(level.value) + 13" class="fill-warning text-xs">{{ level.label }}</text>
        </g>
        <g v-for="s in drawn" :key="s.key">
          <path v-for="(d, i) in s.bands" :key="`b${i}`" :d="d" :class="BAND[s.tone]" />
          <path v-for="(d, i) in s.lines" :key="i" :d="d" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" :class="LINE[s.tone]" />
          <circle v-for="p in s.alone" :key="p.t" :cx="x(p.t)" :cy="y(p.v)" r="2.5" :class="DOT[s.tone]" />
        </g>
        <g v-if="picked !== null">
          <line :x1="x(picked)" :x2="x(picked)" :y1="TOP" :y2="height - BOTTOM" class="stroke-(--ui-text-muted)" />
          <template v-for="r in readings" :key="r.key">
            <circle v-if="r.point" :cx="x(r.point.t)" :cy="y(r.point.v)" r="4.5" class="stroke-(--ui-bg)" stroke-width="2" :class="DOT[r.tone]" />
          </template>
        </g>
      </svg>
    </div>
  </figure>
</template>
