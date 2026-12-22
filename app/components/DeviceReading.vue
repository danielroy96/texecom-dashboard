<script setup lang="ts">
defineProps<{ reading: ReturnType<typeof deviceReading>, inline?: boolean }>()
</script>

<template>
  <span :class="inline ? 'contents' : 'inline-flex max-w-full flex-wrap items-center gap-1.5 whitespace-normal'">
    <span v-if="reading.name && !inline" class="font-medium wrap-anywhere text-highlighted">{{ reading.name }}</span>
    <UBadge v-for="badge in reading.badges" :key="badge.label" v-bind="badge" variant="subtle" size="sm" />
  </span>
</template>
