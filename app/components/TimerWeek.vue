<script setup lang="ts">
import type { OnSpan, TimerDay } from '~/utils/timerWeek'
import type { Item } from '~/utils/types'

// Assignments come from diagnostics. Only the programmed times preview local edits.
const props = defineProps<{ items: Item[], assignment: (n: number) => string | undefined }>()
const emit = defineEmits<{ select: [number: number] }>()
const { effective, find } = useChanges()
const timers = computed(() => props.items
  .map(i => ({
    ...i,
    values: effective('control_timers', i),
  }))
  .filter(i => timerRuns(i.values)))
const week = computed(() => timerWeek(timers.value))
const staged = computed(() => props.items.some(t => find('control_timers', t.number)))
const hours = [0, 6, 12, 18, 24].map(h => ({
  x: h / 24,
  label: minuteClock(h * 60),
}))
const BAR = [
  'bg-chart-1',
  'bg-chart-2',
  'bg-chart-3',
  'bg-chart-4',
]
const share = (minutes: number) => `${minutes / 1440 * 100}%`
function times(s: OnSpan) {
  return s.to - s.from === 1440
    ? 'All day'
    : `${minuteClock(s.from)}–${minuteClock(s.to)}`
}
function periods(t: TimerDay['timers'][number]) {
  return t.spans.map(times).join(', ') || 'Off'
}
function switches(t: TimerDay['timers'][number]) {
  return t.switches.map(e => `${e.on ? 'On' : 'Off'} ${minuteClock(e.at)}`).join(' · ')
}
function details(label: string) {
  return {
    'aria-label': `${label} timer details`,
    'align': 'start' as const,
    'collisionPadding': 12,
  }
}
</script>

<template>
  <UCard v-if="timers.length" class="shrink-0" :ui="{ body: 'space-y-3' }">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold text-highlighted">
        Weekly schedule
      </h2>
      <UBadge v-if="staged" color="warning" variant="subtle" label="Includes unsent times" />
    </div>
    <ul class="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      <li v-for="t in timers" :key="t.number" class="flex min-w-0 items-center gap-2">
        <UButton :label="`Control timer ${t.number}`" variant="link" color="neutral" class="shrink-0 px-0 py-1 text-highlighted" @click="emit('select', t.number)">
          <template #leading>
            <span class="size-3 rounded-xs" :class="BAR[t.number - 1]" aria-hidden="true" />
          </template>
        </UButton>
        <span class="text-xs wrap-anywhere text-muted">{{ assignment(t.number) }}</span>
      </li>
    </ul>
    <p class="text-xs text-muted">
      Bars show when each timer is on. Select a day for exact times.
    </p>
    <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-sm">
      <UPopover v-for="d in week" :key="d.key" :content="details(d.label)">
        <button
          type="button" class="group col-span-full grid min-h-10 cursor-pointer grid-cols-subgrid border-t border-default hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary data-[state=open]:bg-muted"
          :class="{ 'mt-2': d.key === 8 }" :aria-label="`${d.label} timer details`"
        >
          <span class="flex items-center gap-1 text-toned">
            <UIcon name="i-lucide-chevron-right" class="size-3.5 text-muted group-data-[state=open]:rotate-90" />
            {{ d.label }}
          </span>
          <span class="relative flex flex-col justify-center gap-0.5 py-1.5">
            <span v-for="h in hours" :key="h.x" class="absolute inset-y-0 w-px bg-(--ui-border)" :style="{ left: `calc((100% - 1px) * ${h.x})` }" aria-hidden="true" />
            <span v-for="t in d.timers" :key="t.number" class="relative block h-2.5" aria-hidden="true">
              <span
                v-for="s in t.spans" :key="s.from" class="absolute inset-y-0 min-w-0.5 rounded-xs"
                :class="BAR[t.number - 1]" :style="{ left: `min(${share(s.from)}, 100% - 2px)`, width: share(s.to - s.from) }"
              />
            </span>
          </span>
        </button>
        <template #content="{ close }">
          <div class="max-h-(--reka-popover-content-available-height) w-[min(20rem,calc(100vw-2rem))] overflow-y-auto p-2">
            <h3 class="px-2 py-1 text-sm font-medium text-highlighted">
              {{ d.label }} · Control timers
            </h3>
            <UButton
              v-for="t in d.timers" :key="t.number" color="neutral" variant="ghost" block
              trailing-icon="i-lucide-chevron-right" class="items-center justify-start gap-2 text-start" :ui="{ trailingIcon: 'ms-0' }"
              @click="close(); emit('select', t.number)"
            >
              <span class="size-3 shrink-0 rounded-xs" :class="BAR[t.number - 1]" aria-hidden="true" />
              <span class="shrink-0">Timer {{ t.number }}</span>
              <span class="ms-auto text-end text-sm font-normal whitespace-normal text-toned tabular-nums">
                {{ d.key === 8 ? switches(t) || 'No switches' : periods(t) }}
                <span v-if="d.key !== 8 && !t.spans.length && t.switches.length" class="block text-xs text-muted">{{ switches(t) }}</span>
              </span>
            </UButton>
          </div>
        </template>
      </UPopover>
      <ChartTimeAxis :marks="hours" class="col-start-2 mt-1" />
    </div>
    <p v-if="week.length > 7" class="text-xs text-muted">
      The holiday row assumes each timer starts off. Its actual state at midnight depends on the previous day.
    </p>
  </UCard>
</template>
