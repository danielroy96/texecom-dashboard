<script setup lang="ts">
import type { MapNode } from '~/utils/outputMap'
import type { Outputs } from '~/utils/types'
import { useElementSize } from '@vueuse/core'
import { ULink } from '#components'

// What makes each output switch: a line from each trigger to every output it drives, brighter
// while the output is on. Pointing at either end picks out its lines.

const props = defineProps<{
  outputs: Pick<Outputs['outputs'][number], 'number' | 'name' | 'function' | 'group' | 'on'>[]
  timers: Outputs['control_timers']
}>()

const settings = useConfigItems('outputs')
const map = computed(() => outputMap(props.outputs, props.timers, settings.items.value))

const ROW = 42
const rows = computed(() => Math.max(map.value.triggers.length, map.value.targets.length))
const height = computed(() => rows.value * ROW)
/** The middle of the nth of `count` nodes, spread down the whole height. */
const y = (n: number, count: number) => height.value / count * (n + 0.5)

const middle = useTemplateRef('middle')
const { width } = useElementSize(middle)

const hovered = ref<string | null>(null)
const focused = ref<string | null>(null)
const active = computed(() => {
  const key = hovered.value ?? focused.value
  return [
    ...map.value.triggers,
    ...map.value.targets,
  ].some(n => n.key === key)
    ? key
    : null
})
const lines = computed(() => map.value.links.map((l) => {
  const from = y(map.value.triggers.findIndex(n => n.key === l.from), map.value.triggers.length)
  const to = y(map.value.targets.findIndex(n => n.key === l.to), map.value.targets.length)
  const half = width.value / 2
  return {
    ...l,
    key: `${l.from}>${l.to}`,
    path: `M0,${from}C${half},${from} ${half},${to} ${width.value},${to}`,
    picked: active.value === l.from || active.value === l.to,
  }
}).sort((a, b) => Number(a.on) - Number(b.on) || Number(a.picked) - Number(b.picked)))
const near = computed(() => new Set(lines.value.filter(l => l.picked).flatMap(l => [l.from, l.to])))
const dim = (n: MapNode) => active.value !== null && active.value !== n.key && !near.value.has(n.key)
function others(n: MapNode, of: 'from' | 'to') {
  return map.value.links.filter(l => l[of] === n.key)
    .map(l => (of === 'from'
      ? map.value.targets
      : map.value.triggers).find(m => m.key === (of === 'from'
      ? l.to
      : l.from))?.label)
    .join(', ')
}
function state(n: MapNode) {
  return n.on === null
    ? ''
    : n.on ? ', on now' : ', off now'
}
</script>

<template>
  <figure v-if="map.links.length" class="space-y-2">
    <div class="grid grid-cols-[minmax(0,1fr)_minmax(2.5rem,0.7fr)_minmax(0,1fr)]" :style="{ height: `${height}px` }">
      <ul class="relative" aria-label="Triggers">
        <li v-for="(n, i) in map.triggers" :key="n.key" class="absolute inset-x-0 -translate-y-1/2 transition-opacity motion-reduce:transition-none" :class="{ 'opacity-30': dim(n) }" :style="{ top: `${y(i, map.triggers.length)}px` }">
          <div
            tabindex="0" class="rounded-md bg-default px-2 py-1 ring ring-inset focus-visible:outline-2 focus-visible:outline-primary"
            :class="n.on ? 'ring-primary' : 'ring-default'"
            :aria-label="`${n.label}, ${n.detail}, drives ${others(n, 'from')}`"
            @pointerenter="hovered = n.key" @pointerleave="hovered = null" @focus="focused = n.key" @blur="focused = null"
          >
            <span class="block truncate text-sm/4 font-medium text-highlighted" :title="n.label">{{ n.label }}</span>
            <span class="block truncate text-xs/4 text-muted">{{ n.detail }}</span>
          </div>
        </li>
      </ul>
      <div ref="middle" class="relative">
        <svg class="absolute inset-0 size-full overflow-visible" aria-hidden="true">
          <path
            v-for="l in lines" :key="l.key" :d="l.path" fill="none" class="transition-opacity motion-reduce:transition-none"
            :class="[l.on || l.picked ? 'stroke-primary' : 'stroke-(--ui-border-accented)', { 'opacity-20': active && !l.picked }]"
            :stroke-width="l.on || l.picked ? 2.5 : 1.5"
          />
        </svg>
      </div>
      <ul class="relative" aria-label="Outputs">
        <li v-for="(n, i) in map.targets" :key="n.key" class="absolute inset-x-0 -translate-y-1/2 transition-opacity motion-reduce:transition-none" :class="{ 'opacity-30': dim(n) }" :style="{ top: `${y(i, map.targets.length)}px` }">
          <component
            :is="n.output ? ULink : 'div'" :to="n.output ? { path: '/settings/outputs', query: { item: String(n.output) } } : undefined"
            :tabindex="n.output ? undefined : 0"
            class="flex min-h-8 items-center gap-2 rounded-md bg-default px-2 py-1 ring ring-inset focus-visible:outline-2 focus-visible:outline-primary"
            :class="n.on ? 'ring-primary' : 'ring-default'"
            :aria-label="`${n.label}, driven by ${others(n, 'to')}${state(n)}`"
            @pointerenter="hovered = n.key" @pointerleave="hovered = null" @focus="focused = n.key" @blur="focused = null"
          >
            <span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted" :title="n.label">{{ n.label }}</span>
            <UBadge v-if="n.on" color="primary" variant="subtle" size="sm" label="On" />
          </component>
        </li>
      </ul>
    </div>
    <figcaption class="text-xs text-muted">
      Blue lines are on now. Select an output for its settings.
    </figcaption>
  </figure>
</template>
