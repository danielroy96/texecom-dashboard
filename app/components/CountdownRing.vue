<script setup lang="ts">
// A countdown to read across the room: the seconds in a ring that empties. Without a time (the
// app opened partway through) the ring stays full and says so in words.

const props = defineProps<{
  /** Seconds left; null when the app can't know. */
  left: number | null
  total: number | null
  tone: 'warning' | 'error'
  title: string
  text?: string
}>()

const RADIUS = 54
const LENGTH = 2 * Math.PI * RADIUS
const share = computed(() => props.left === null || !props.total
  ? 1
  : Math.max(0, Math.min(1, props.left / props.total)))
const stroke = computed(() => props.tone === 'error'
  ? 'stroke-error'
  : 'stroke-warning')
</script>

<template>
  <div class="grid w-full grid-cols-[auto_minmax(0,16rem)] items-center justify-center gap-x-3 py-2 @xs/areas:gap-x-5">
    <div class="relative size-26 shrink-0 @xs/areas:size-32 @min-[36rem]/areas:size-40" role="timer" :aria-label="left === null ? title : `${title} · ${left} ${left === 1 ? 'second' : 'seconds'}`">
      <svg viewBox="0 0 120 120" class="size-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" :r="RADIUS" fill="none" stroke-width="9" class="stroke-(--ui-border-accented)" />
        <circle
          v-if="share" cx="60" cy="60" :r="RADIUS" fill="none" stroke-width="9" stroke-linecap="round"
          class="transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
          :class="[stroke, { 'opacity-50': left === null }]"
          :stroke-dasharray="LENGTH" :stroke-dashoffset="LENGTH * (1 - share)"
        />
      </svg>
      <div class="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span v-if="left !== null" class="text-4xl font-semibold text-highlighted tabular-nums @xs/areas:text-5xl @min-[36rem]/areas:text-6xl">{{ left }}</span>
        <UIcon v-else name="i-lucide-timer" class="size-10 text-muted" />
        <span v-if="left !== null" class="text-xs text-muted">{{ left === 1 ? 'second' : 'seconds' }}</span>
      </div>
    </div>
    <div class="min-w-0 space-y-1" aria-live="polite">
      <p class="font-semibold text-highlighted @xs/areas:text-lg">
        {{ title }}
      </p>
      <p v-if="text" class="text-sm wrap-anywhere text-muted">
        {{ text }}
      </p>
    </div>
  </div>
</template>
