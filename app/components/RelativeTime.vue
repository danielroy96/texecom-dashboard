<script setup lang="ts">
// Tick just the timestamp. A long table needn't redraw for every second.
const props = defineProps<{ at: string }>()
const now = useNow()
const label = computed(() => ago(props.at, now.value))
</script>

<template>
  <time :datetime="at" :title="formatTime(at, { seconds: true })">{{ label }}</time>
</template>
