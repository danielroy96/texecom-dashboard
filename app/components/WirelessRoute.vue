<script setup lang="ts">
// A device's route to the receiver, a step for each device its last message went through, with
// the signal of each hop.
const props = defineProps<{
  from: string
  /** Each hop, from signalPath. */
  path: ReturnType<typeof signalPath>
}>()

const items = computed(() => [
  props.from,
  ...props.path.map(hop => hop.to),
].map((title, i) => ({
  value: i,
  title,
  level: props.path[i]?.level,
  icon: i === 0
    ? 'i-lucide-radio'
    : i === props.path.length
      ? 'i-lucide-radio-tower'
      : 'i-lucide-repeat-2',
})))
</script>

<template>
  <UTimeline v-if="path.length" :items="items" size="xs" color="neutral" :ui="{ wrapper: 'min-w-0', title: 'wrap-anywhere' }">
    <template #description="{ item }">
      <div v-if="item.level !== undefined" class="flex items-center gap-3 pt-1 pb-3">
        <UProgress
          :model-value="item.level" size="sm" :color="item.level < WEAK_SIGNAL ? 'warning' : 'success'"
          :aria-label="`Signal from ${item.title}`"
        />
        <span class="shrink-0 tabular-nums" :class="{ 'text-warning': item.level < WEAK_SIGNAL }">{{ item.level }}%{{ item.level < WEAK_SIGNAL ? ' · Weak' : '' }}</span>
      </div>
    </template>
  </UTimeline>
  <p v-else class="text-sm text-muted">
    No route reported yet.
  </p>
</template>
