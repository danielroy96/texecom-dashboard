<script setup lang="ts">
import type { MapNode } from '~/utils/outputMap'
import type { Outputs } from '~/utils/types'
import { ULink } from '#components'

const props = defineProps<{
  outputs: Outputs['outputs']
  timers: Outputs['control_timers']
  current: boolean
}>()

const search = ref('')
const areasNeeded = computed(() => props.outputs.some(o => o.group === 2))
const settings = useConfigItems(() => areasNeeded.value ? 'outputs' : undefined)
const unavailable = computed(() => !!settings.error.value || settings.stale.value)
const map = computed(() => outputMap(props.outputs, props.timers, unavailable.value
  ? []
  : settings.items.value))
const branches = computed(() => outputBranches(map.value, search.value))

// The targets in one branch share a row height. An SVG with the same height
// follows wrapped text, zoom and resized panels without measuring the nodes.
function path(i: number, count: number) {
  const y = 100 * (i + 0.5) / count
  return `M0,50 C50,50 50,${y} 100,${y}`
}

function destination(n: MapNode) {
  const resource = n.output
    ? 'outputs'
    : n.timer
      ? 'control_timers'
      : n.area ? 'areas' : 'users'
  return {
    path: `/settings/${resource}`,
    query: {
      item: String(n.output ?? n.timer ?? n.area ?? n.user),
    },
  }
}
function reading(n: MapNode) {
  if (n.on === null)
    return n.detail
  if (!props.current)
    return n.on ? 'Last on' : 'Last off'
  return n.on ? 'On' : 'Off'
}
</script>

<template>
  <figure class="@container/outputs space-y-3" aria-label="Output map">
    <figcaption class="flex flex-wrap items-center justify-between gap-2">
      <FilterInput v-model="search" label="Find a trigger or output" />
      <span class="text-xs text-muted">
        {{ current ? 'Select an output to open its settings.' : 'Showing the last reported states.' }}
      </span>
    </figcaption>
    <UAlert
      v-if="areasNeeded && unavailable && !settings.checking.value"
      color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Area assignments unavailable"
      :actions="[{ label: 'Read again', loading: settings.isLoading.value, color: 'neutral', variant: 'outline', onClick: settings.readAgain }]"
    />
    <UEmpty
      v-if="!branches.length" size="sm" icon="i-lucide-waypoints" variant="naked"
      :title="search ? 'No matching triggers or outputs' : 'No mapped outputs'"
      :description="search ? undefined : 'Turn on Show unmapped to see configured outputs without a status bit.'"
    />
    <template v-else>
      <div class="hidden grid-cols-[1fr_1.2fr] gap-x-[16%] text-xs font-medium text-muted @min-[31rem]/outputs:grid" aria-hidden="true">
        <span>Trigger</span>
        <span>Outputs and actions</span>
      </div>
      <ul class="space-y-3 @min-[31rem]/outputs:space-y-1">
        <li
          v-for="{ trigger, targets } in branches" :key="trigger.key"
          class="group/branch grid grid-cols-1 @min-[31rem]/outputs:grid-cols-[minmax(0,1fr)_16%_minmax(0,1.2fr)]"
        >
          <component
            :is="trigger.timer ? ULink : 'div'" :to="trigger.timer ? destination(trigger) : undefined"
            class="flex min-h-10 flex-wrap items-center justify-between gap-x-2 self-center rounded-md bg-muted px-2.5 py-1 text-sm ring ring-default ring-inset group-focus-within/branch:ring-accented group-hover/branch:ring-accented focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span class="min-w-0 wrap-anywhere">
              <span class="font-medium text-highlighted" :class="{ 'text-primary hover:underline': trigger.timer }">{{ trigger.label }}</span>
              <span v-if="trigger.detail" class="block text-xs text-muted">{{ trigger.detail }}</span>
            </span>
            <UBadge v-if="trigger.timer" :color="trigger.on && current ? 'primary' : 'neutral'" variant="subtle" size="sm" :label="reading(trigger)" />
          </component>
          <div class="relative hidden @min-[31rem]/outputs:block">
            <svg class="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path
                v-for="(node, i) in targets" :key="node.key" :d="path(i, targets.length)" fill="none" vector-effect="non-scaling-stroke"
                :class="node.on && current ? 'stroke-primary' : 'stroke-(--ui-text-dimmed) group-focus-within/branch:stroke-(--ui-text-toned) group-hover/branch:stroke-(--ui-text-toned)'"
                :stroke-dasharray="node.output && node.on === null ? '4 4' : undefined"
                :stroke-width="node.on && current ? 2.5 : 1.5"
              />
            </svg>
          </div>
          <ul class="grid auto-rows-fr @max-[31rem]/outputs:ms-3" :aria-label="`${trigger.label} ${trigger.detail}`">
            <li v-for="node in targets" :key="node.key" class="group/target relative flex min-h-11 py-0.5 @max-[31rem]/outputs:ps-4">
              <span class="absolute inset-y-0 start-0 border-s border-accented group-last/target:bottom-1/2 @min-[31rem]/outputs:hidden" aria-hidden="true" />
              <span class="absolute start-0 top-1/2 w-4 border-t @min-[31rem]/outputs:hidden" :class="[node.on && current ? 'border-primary' : 'border-accented', { 'border-dashed': node.output && node.on === null }]" aria-hidden="true" />
              <ULink
                :to="destination(node)"
                class="flex w-full items-center gap-1.5 rounded-md px-2.5 py-1 text-sm ring ring-inset hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                :class="node.on && current ? 'bg-primary/5 ring-primary' : 'ring-default'"
              >
                <span class="min-w-0 flex-1 font-medium wrap-anywhere text-highlighted">
                  {{ node.label }}
                  <span v-if="node.user" class="block text-xs font-normal text-muted">{{ node.detail }}</span>
                </span>
                <UBadge v-if="node.output" :color="node.on && current ? 'primary' : 'neutral'" variant="subtle" size="sm" :label="reading(node)" />
                <UIcon name="i-lucide-chevron-right" class="size-4 shrink-0 text-muted" />
                <span class="sr-only">Trigger {{ trigger.label }} {{ trigger.detail }}</span>
              </ULink>
            </li>
          </ul>
        </li>
      </ul>
    </template>
  </figure>
</template>
