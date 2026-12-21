<script setup lang="ts">
// A device's route to the receiver, a step for each device its last message went through, with
// the signal of each hop.
const props = defineProps<{
  from: string
  /** The device's own, from deviceIcon. */
  icon: string
  /** Each hop, from signalPath. */
  path: ReturnType<typeof signalPath>
}>()

const items = computed(() => [
  { title: props.from, icon: props.icon },
  ...props.path.map(hop => ({ title: hop.to, icon: hop.icon })),
].map((stop, i) => ({ ...stop, value: i, level: props.path[i]?.level })))
</script>

<template>
  <UTimeline v-if="path.length" :items="items" size="sm" color="neutral" :ui="{ wrapper: 'min-w-0', title: 'wrap-anywhere' }">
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
