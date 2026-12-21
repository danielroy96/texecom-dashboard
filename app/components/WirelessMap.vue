<script setup lang="ts">
import type { WirelessRow } from '~/composables/useWireless'

// How each device's messages reach the receiver. Lines are the first hop of each route, thicker
// for a better signal. Pointing at a device (or tabbing to it) shows its whole route, and dashed
// lines to the devices that could relay for it. The table has the same readings as text.

const props = defineProps<{ devices: WirelessRow[] }>()
const emit = defineEmits<{ select: [zone: number] }>()

const { state } = usePanel()
// Too many names run into each other: then it's zone numbers, and the name of the one pointed at.
const crowded = computed(() => props.devices.length > CROWDED)
const points = computed(() => wirelessMap(props.devices.map(d => ({ zone: d.zone, via: d.radio?.via?.[0] ?? null }))))
function at(zone: number | null) {
  return (zone === null
    ? undefined
    : points.value.get(zone)) ?? { x: 50, y: 50 }
}
const icon = (d: WirelessRow) => deviceIcon(d.radio, !!state.value?.zones[String(d.zone)]?.active)
const name = (zone: number) => props.devices.find(d => d.zone === zone)?.name || `Zone ${zone}`

function hops(d: WirelessRow) {
  const levels = d.radio?.signal ?? []
  const stops = [
    d.zone,
    ...levels.slice(0, -1).map((_, i) => d.radio?.via?.[i] ?? null),
    null,
  ]
  return levels.map((level, i) => {
    const from = at(stops[i]!)
    const to = at(stops[i + 1]!)
    return {
      key: `${stops[i]}-${stops[i + 1]}`,
      from,
      to,
      level,
      x: (from.x + to.x) / 2,
      y: (from.y + to.y) / 2,
    }
  })
}

const pointed = ref<number | null>(null)
const active = computed(() => props.devices.find(d => d.zone === pointed.value) ?? null)
const route = computed(() => active.value
  ? hops(active.value)
  : [])
const backups = computed(() => (backupRoutes(active.value?.radio ?? null) ?? []).filter(zone => points.value.has(zone)))
const lines = computed(() => props.devices.flatMap(d => hops(d).slice(0, 1).map(hop => ({ ...hop, key: `${d.zone}` }))))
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
  const path = signalPath(d.radio, name)
  if (!path.length)
    return `${title(d)}: no route reported yet.`
  const spare = backupRoutes(d.radio)
  return [
    `${title(d)} → ${path.map(hop => `${hop.to.replace(/^The/, 'the')} ${hop.level}%`).join(' → ')}.`,
    spare && (spare.length
      ? `Backup routes: ${spare.map(name).join(', ')}.`
      : 'No backup routes.'),
  ].filter(Boolean).join(' ')
})
</script>

<template>
  <figure class="min-w-0">
    <div class="relative" :class="crowded ? 'h-120' : 'h-96'">
      <svg class="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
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

      <div class="absolute top-1/2 left-1/2 flex size-12 -translate-1/2 items-center justify-center rounded-full bg-inverted text-inverted ring-4 ring-bg">
        <UIcon name="i-lucide-radio-tower" class="size-6" />
        <span class="sr-only">Receiver</span>
      </div>

      <div
        v-for="d in devices" :key="d.zone"
        class="absolute flex size-0 items-center justify-center transition-opacity motion-reduce:transition-none"
        :class="{ 'opacity-30': active && !onRoute.has(d.zone), 'z-10': pointed === d.zone }"
        :style="{ left: `${at(d.zone).x}%`, top: `${at(d.zone).y}%` }"
      >
        <UChip :show="d.warnings.needsAttention" color="warning" size="xl" inset>
          <UButton
            color="neutral" variant="outline" class="size-9 justify-center rounded-full p-0"
            :icon="icon(d)"
            :aria-label="label(d)"
            @pointerenter="pointed = d.zone" @pointerleave="pointed = null"
            @focus="pointed = d.zone" @blur="pointed = null" @click="emit('select', d.zone)"
          />
        </UChip>
        <span
          aria-hidden="true"
          class="pointer-events-none absolute top-5 w-28 text-center text-xs/4 text-balance wrap-anywhere text-muted tabular-nums"
        >
          <span class="rounded-sm bg-default/80 px-1 box-decoration-clone text-default">{{ crowded ? d.zone : name(d.zone) }}</span>
        </span>
      </div>

      <span
        v-for="hop in route" :key="hop.key" aria-hidden="true"
        class="pointer-events-none absolute z-10 -translate-1/2 rounded-sm bg-default px-1 text-xs font-medium text-highlighted tabular-nums ring ring-default"
        :style="{ left: `${hop.x}%`, top: `${hop.y}%` }"
      >{{ hop.level }}%</span>
    </div>
    <!-- Clear of the lowest name, which hangs below the map. -->
    <figcaption class="mt-8 min-h-10 space-y-1 text-xs text-muted">
      <p v-if="caption">
        {{ caption }}
      </p>
      <p v-else>
        Point at a device to see its whole route and which others could relay for it, or select it for its details.
      </p>
      <ul v-if="!caption" class="flex flex-wrap gap-x-4 gap-y-1">
        <li class="flex items-center gap-1.5">
          <span class="h-1 w-5 rounded-full bg-success" />Strong (75% or more)
        </li>
        <li class="flex items-center gap-1.5">
          <span class="h-0.5 w-5 rounded-full bg-success" />Good
        </li>
        <li class="flex items-center gap-1.5">
          <span class="h-0.5 w-5 rounded-full bg-warning" />Weak (below {{ WEAK_SIGNAL }}%)
        </li>
        <li class="flex items-center gap-1.5">
          <UChip standalone inset color="warning" size="xl" />Needs attention
        </li>
      </ul>
    </figcaption>
  </figure>
</template>
