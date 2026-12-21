<script setup lang="ts">
import type { WirelessRow } from '~/composables/useWireless'
import { useResizeObserver } from '@vueuse/core'

// How each device's messages reach the receiver. Lines are the first hop of each route, thicker
// for a better signal. Pointing at a device (or tabbing to it) shows its whole route, and dashed
// lines to the devices that could relay for it. The table has the same readings as text.

const props = defineProps<{ devices: WirelessRow[] }>()
const emit = defineEmits<{ select: [zone: number] }>()

const { state } = usePanel()
const figure = useTemplateRef('figure')
// The plot also changes the figure's height. Apply width changes on the next
// frame so a resize cannot trigger a second layout in the same observer pass.
const available = ref(320)
let frame = 0
useResizeObserver(figure, ([entry]) => {
  const width = Math.floor(entry?.contentRect.width ?? 0)
  cancelAnimationFrame(frame)
  if (width && available.value !== width)
    frame = requestAnimationFrame(() => { available.value = width })
})
onBeforeUnmount(() => cancelAnimationFrame(frame))
const plot = computed(() => wirelessPlot(
  props.devices.map(d => ({ zone: d.zone, via: d.radio?.via?.[0] ?? null })),
  available.value,
))
const at = (zone: number | null) => plot.value.points.get(zone)!
const position = ({ x, y }: { x: number, y: number }) => ({ left: `${x}px`, top: `${y}px` })
const icon = (d: WirelessRow) => deviceIcon(d.radio, !!state.value?.zones[String(d.zone)]?.active)
const name = (zone: number) => props.devices.find(d => d.zone === zone)?.name || `Zone ${zone}`

function hops(d: WirelessRow) {
  return plottedHops(plot.value.points, d.zone, d.radio)
}

// A selected route stays highlighted on a touch screen. Pointer and keyboard
// previews are temporary and reveal the selection again when they leave.
const selected = ref(0)
const hovered = ref<number | null>(null)
const focused = ref<number | null>(null)
const routeItems = computed(() => [
  { value: 0, label: 'All routes', icon: 'i-lucide-waypoints' },
  ...props.devices.map(d => ({
    value: d.zone,
    label: title(d),
    icon: icon(d),
  })),
])
const routeLabel = computed(() => routeItems.value.find(i => i.value === selected.value)?.label ?? 'All routes')
watch(routeItems, (items) => {
  if (!items.some(i => i.value === selected.value))
    selected.value = 0
})
const active = computed(() => props.devices.find(d => d.zone === (hovered.value ?? focused.value ?? selected.value)) ?? null)
const route = computed(() => active.value
  ? hops(active.value)
  : [])
// Never cover another button or its caption. The full route is also written below.
const labels = computed(() => route.value.filter((hop, i, all) => {
  const clear = Array.from(plot.value.points.values()).every(point =>
    Math.abs(hop.x - point.x) > Math.max(47, plot.value.labelWidth / 2 + 22)
    || hop.y < point.y - 38 || hop.y > point.y + 48)
  return clear && all.slice(0, i).every(other => Math.abs(hop.x - other.x) > 48 || Math.abs(hop.y - other.y) > 22)
}))
const backups = computed(() => (backupRoutes(active.value?.radio ?? null) ?? []).filter(zone => plot.value.points.has(zone)))
const lines = computed(() => props.devices.flatMap(d => hops(d).filter(hop => hop.first)))
const onRoute = computed(() => new Set([
  active.value?.zone,
  ...(active.value?.radio?.via ?? []),
  ...backups.value,
]))

function width(level: number) {
  return level < WEAK_SIGNAL
    ? 1.5
    : level < 75
      ? 2.5
      : 4
}
function colour(level: number) {
  return level < WEAK_SIGNAL
    ? 'stroke-warning'
    : 'stroke-success'
}

function title(d: WirelessRow) {
  return d.name
    ? `${d.name} (zone ${d.zone})`
    : `Zone ${d.zone}`
}
function label(d: WirelessRow) {
  const live = state.value?.zones[String(d.zone)]
  return [
    title(d),
    d.radio?.type_name,
    live && zoneLiveBadge(live).label,
    d.signal === null
      ? 'no signal reading'
      : `signal ${d.signal}%`,
    d.warnings.needsAttention && 'needs attention',
  ].filter(Boolean).join(', ')
}
const caption = computed(() => {
  const d = active.value
  if (!d)
    return ''
  const relay = (zone: number) => {
    const device = props.devices.find(item => item.zone === zone)
    return device && plot.value.numbered
      ? title(device)
      : name(zone)
  }
  const path = signalPath(d.radio, relay)
  if (!path.length)
    return `No route reported for ${title(d)} yet.`
  const spare = backupRoutes(d.radio)
  return [
    `${title(d)} → ${path.map(hop => `${hop.to.replace(/^The/, 'the')} ${hop.level}%`).join(' → ')}.`,
    spare && (spare.length
      ? `Backup routes via ${spare.map(relay).join(', ')}.`
      : 'No backup routes.'),
  ].filter(Boolean).join(' ')
})
</script>

<template>
  <figure ref="figure" class="min-w-0">
    <div v-if="devices.length > 1" class="mx-auto mb-2 flex max-w-80 items-center gap-1">
      <USelectMenu
        v-model="selected" :items="routeItems" value-key="value" :aria-label="`Show route, ${routeLabel}`"
        class="min-w-0 flex-1" :search-input="{ placeholder: 'Find a name or zone' }"
        :ui="{ itemLabel: 'whitespace-normal wrap-anywhere' }"
      />
      <UTooltip v-if="selected" text="Show all routes">
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" aria-label="Show all routes" @click="selected = 0" />
      </UTooltip>
    </div>
    <div class="relative" :style="{ height: `${plot.height}px` }">
      <svg class="absolute inset-0 size-full" aria-hidden="true">
        <g class="transition-opacity motion-reduce:transition-none" :class="{ 'opacity-20': active }">
          <line
            v-for="l in lines" :key="l.key" :x1="l.from.x" :y1="l.from.y" :x2="l.to.x" :y2="l.to.y"
            :class="colour(l.level)" :stroke-width="width(l.level)" stroke-linecap="round" vector-effect="non-scaling-stroke"
          />
        </g>
        <template v-if="active">
          <line
            v-for="zone in backups" :key="`b${zone}`" :x1="at(active.zone).x" :y1="at(active.zone).y" :x2="at(zone).x" :y2="at(zone).y"
            class="stroke-inverted/60" stroke-width="1.5" stroke-dasharray="4 5" vector-effect="non-scaling-stroke"
          />
          <line
            v-for="hop in route" :key="hop.key" :x1="hop.from.x" :y1="hop.from.y" :x2="hop.to.x" :y2="hop.to.y"
            :class="colour(hop.level)" :stroke-width="width(hop.level)" stroke-linecap="round" vector-effect="non-scaling-stroke"
          />
        </template>
      </svg>

      <div :style="position(at(null))" class="absolute flex size-12 -translate-1/2 items-center justify-center rounded-full bg-inverted text-inverted ring-4 ring-bg">
        <UIcon name="i-lucide-radio-tower" class="size-6" />
        <span class="sr-only">Receiver</span>
      </div>

      <div
        v-for="d in devices" :key="d.zone"
        class="absolute flex size-0 items-center justify-center transition-opacity motion-reduce:transition-none"
        :class="{ 'opacity-30': active && !onRoute.has(d.zone), 'z-10': active?.zone === d.zone }"
        :style="position(at(d.zone))"
      >
        <UChip :show="d.warnings.needsAttention" color="warning" size="xl" inset>
          <UButton
            color="neutral" variant="outline" class="size-9 justify-center rounded-full p-0"
            :icon="icon(d)"
            :aria-label="label(d)"
            :class="{ 'ring-2 ring-primary': active?.zone === d.zone }"
            @pointerenter="hovered = d.zone" @pointerleave="hovered = null"
            @focus="focused = d.zone" @blur="focused = null" @click="emit('select', d.zone)"
          />
        </UChip>
        <span
          aria-hidden="true"
          class="pointer-events-none absolute top-5 flex justify-center text-xs/4 tabular-nums"
          :style="{ width: `${plot.labelWidth}px` }"
        >
          <span class="truncate rounded-sm bg-default/90 px-1 text-default">{{ plot.numbered ? d.zone : name(d.zone) }}</span>
        </span>
      </div>

      <span
        v-for="hop in labels" :key="hop.key" aria-hidden="true"
        class="pointer-events-none absolute z-10 -translate-1/2 rounded-sm bg-default px-1 text-xs font-medium text-highlighted tabular-nums ring ring-default"
        :style="position(hop)"
      >{{ hop.level }}%</span>
    </div>
    <figcaption class="mt-3 space-y-2 text-xs wrap-anywhere text-muted">
      <p aria-live="polite" aria-atomic="true">
        {{ caption || `${plot.numbered ? 'Numbers identify zones. ' : ''}Select a device for its readings and route to the receiver.` }}
      </p>
      <ul class="flex flex-wrap gap-x-4 gap-y-1">
        <li class="flex items-center gap-1.5">
          <span class="h-1 w-5 rounded-full bg-success" />Strong (75% or more)
        </li>
        <li class="flex items-center gap-1.5">
          <span class="h-0.5 w-5 rounded-full bg-success" />Good
        </li>
        <li class="flex items-center gap-1.5">
          <span class="h-0.5 w-5 rounded-full bg-warning" />Weak (below {{ WEAK_SIGNAL }}%)
        </li>
        <li v-if="backups.length" class="flex items-center gap-1.5">
          <span class="w-5 border-t-2 border-dashed border-inverted/60" />Backup route
        </li>
        <li class="flex items-center gap-1.5">
          <UChip standalone inset color="warning" size="xl" />Needs attention
        </li>
      </ul>
    </figcaption>
  </figure>
</template>
