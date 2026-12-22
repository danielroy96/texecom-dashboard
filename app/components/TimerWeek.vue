<script setup lang="ts">
import type { Item } from '~/utils/types'

// The control timers over a week, a day to a row and a colour to a timer. It follows staged
// changes, so a new time or day moves its block before anything is sent.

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
const staged = computed(() => timers.value.some(t => find('control_timers', t.number)))
const HOURS = [0, 6, 12, 18, 24]
const BAR = [
  'bg-chart-1',
  'bg-chart-2',
  'bg-chart-3',
  'bg-chart-4',
]
const share = (minutes: number) => `${minutes / 1440 * 100}%`
function times(s: { from: number, to: number }) {
  return s.to - s.from === 1440
    ? 'all day'
    : `${minuteClock(s.from)}–${minuteClock(s.to)}`
}
</script>

<template>
  <UCard v-if="timers.length" class="shrink-0" :ui="{ body: 'space-y-3' }">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold text-highlighted">
        When they’re on
      </h2>
      <UBadge v-if="staged" color="warning" variant="subtle" label="Shows changes not sent yet" />
    </div>
    <ul class="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      <li v-for="t in timers" :key="t.number" class="flex items-baseline gap-2">
        <span class="size-3 shrink-0 self-center rounded-xs" :class="BAR[t.number - 1]" aria-hidden="true" />
        <UButton :label="`Control timer ${t.number}`" variant="link" color="neutral" class="p-0 font-medium text-highlighted" @click="emit('select', t.number)" />
        <span class="text-muted">{{ assignment(t.number) }}</span>
      </li>
    </ul>
    <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-sm">
      <template v-for="d in week" :key="d.key">
        <div class="flex items-center border-t border-default py-1.5 text-muted" :class="{ 'mt-2': d.key === 8 }">
          {{ d.label }}
        </div>
        <div class="relative flex flex-col justify-center gap-0.5 border-t border-default py-1.5" :class="{ 'mt-2': d.key === 8 }">
          <span v-for="h in HOURS" :key="h" class="absolute inset-y-0 w-px bg-(--ui-border)" :style="{ left: share(h * 60) }" aria-hidden="true" />
          <div v-for="t in d.timers" :key="t.number" class="relative h-2.5">
            <UTooltip v-for="s in t.spans" :key="s.from" :text="`Control timer ${t.number}: ${d.label} ${times(s)}`">
              <span class="absolute inset-y-0 min-w-0.5 rounded-xs" :class="BAR[t.number - 1]" :style="{ left: share(s.from), width: share(s.to - s.from) }" />
            </UTooltip>
            <span class="sr-only">Control timer {{ t.number }}: {{ t.spans.length ? `on ${t.spans.map(times).join(', ')}` : 'off' }}</span>
          </div>
        </div>
      </template>
      <div class="relative col-start-2 h-5 text-xs text-muted tabular-nums" aria-hidden="true">
        <span
          v-for="(h, i) in HOURS" :key="h" class="absolute pt-1" :class="i === 0 ? '' : i === HOURS.length - 1 ? '-translate-x-full' : '-translate-x-1/2'"
          :style="{ left: share(h * 60) }"
        >{{ minuteClock(h * 60) }}</span>
      </div>
    </div>
    <p class="text-xs text-muted">
      Times without a day never run. On a holiday date, only times with Holidays selected run.
    </p>
  </UCard>
</template>
