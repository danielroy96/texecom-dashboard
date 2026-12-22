<script setup lang="ts">
const props = defineProps<{ label: string }>()
const display = computed(() => reportLabel(props.label))
</script>

<template>
  <span v-if="display.code" class="inline-flex min-w-0 items-baseline gap-1.5 text-start whitespace-normal">
    <UBadge size="sm" color="neutral" variant="subtle" :label="display.code" class="shrink-0 font-mono" />
    <span class="min-w-0 wrap-anywhere">{{ display.name }}</span>
  </span>
  <span v-else class="whitespace-normal text-muted">{{ display.name }}</span>
</template>
