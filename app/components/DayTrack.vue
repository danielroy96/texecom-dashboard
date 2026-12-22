<script setup lang="ts">
import type { ChartTick } from '~/utils/chartLabels'

defineProps<{
  label: string
  summary: string
  ticks: ChartTick[]
  /** The selected time and end of the readings, as fractions of the day. */
  cursor: number | null
  end: number
}>()
const left = (x: number) => `calc((100% - 1px) * ${x})`
</script>

<template>
  <div class="grid items-center gap-x-4 gap-y-1 @min-[32rem]/day:grid-cols-[10rem_minmax(0,1fr)]">
    <div class="flex flex-wrap items-baseline justify-between gap-x-2 text-sm wrap-anywhere @min-[32rem]/day:block">
      <span class="font-medium text-highlighted">{{ label }}</span>
      <span class="block text-xs text-muted tabular-nums">{{ summary }}</span>
    </div>
    <div class="relative isolate h-8 cursor-crosshair rounded-sm bg-muted" data-track>
      <div class="pointer-events-none absolute inset-0" aria-hidden="true">
        <span v-if="end < 1" class="absolute inset-y-0 end-0 border-s border-primary bg-default" :style="{ left: left(end) }" />
        <span v-for="m in ticks" :key="m.x" class="absolute inset-y-0 w-px bg-(--ui-border)" :style="{ left: left(m.x) }" />
      </div>
      <slot />
      <span v-if="cursor !== null" class="pointer-events-none absolute inset-y-0 z-10 w-px bg-inverted ring-1 ring-bg/60" :style="{ left: left(cursor) }" aria-hidden="true" />
    </div>
  </div>
</template>
